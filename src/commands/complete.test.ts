import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  setSystemTime,
} from 'bun:test';
import { Command } from '../core/config.js';
import { createInMemoryCalendarOpsStore } from '../services/calendarOpsStore.js';
import {
  createFakeCtx,
  createRecordingTaskService,
  createTask,
  installFakeStorage,
  restoreStorageFactory,
} from '../testUtils/fakes.js';
import {
  getNoTextMessage,
  NO_TASK_MESSAGE,
  TASK_NOT_FOUND_MESSAGE,
} from '../views/generalView.js';

const storage = await installFakeStorage();
const { createCompleteCommand } = await import('./complete.js');
const { createSingleUserTaskService } = await import(
  '../services/taskService.js'
);

// Behavior tests run the whole stack: command, single-user TaskService,
// the real queryTasks and an in-memory storage provider.
const calendarOps = createInMemoryCalendarOpsStore();
const completeCommand = createCompleteCommand({
  tasks: createSingleUserTaskService(),
  calendarOps,
});

beforeEach(() => {
  storage.reset();
  setSystemTime(new Date('2026-06-15T10:00:00Z'));
});
afterEach(() => setSystemTime());
afterAll(() => restoreStorageFactory());

describe('/complete (characterization)', () => {
  it('asks for a text message when the update has none', async () => {
    const { ctx, replies } = createFakeCtx();

    await completeCommand(ctx);

    expect(replies).toEqual([
      { text: getNoTextMessage(Command.COMPLETE), options: undefined },
    ]);
    expect(storage.saves).toHaveLength(0);
  });

  it('says there are no tasks when /complete has no argument and nothing is pending', async () => {
    const { ctx, replies } = createFakeCtx({ text: '/complete' });

    await completeCommand(ctx);

    expect(replies).toEqual([{ text: NO_TASK_MESSAGE, options: undefined }]);
  });

  it('offers a task picker when /complete has no argument', async () => {
    storage.seed({ uncompleted: [createTask({ name: 'Buy milk' })] });
    const { ctx, replies } = createFakeCtx({ text: '/complete' });

    await completeCommand(ctx);

    expect(replies).toHaveLength(1);
    expect(replies[0].text).toBe('Select a task to complete:');
    expect(replies[0].options?.reply_markup).toBeDefined();
    expect(storage.saves).toHaveLength(0);
  });

  it('marks the named task completed and saves it with a completion log', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Buy milk' })],
      metadata: { timezone: 'UTC' },
    });
    const { ctx, replies } = createFakeCtx({ text: '/complete Buy milk' });

    await completeCommand(ctx);

    expect(replies).toEqual([
      { text: '✅ Completed: Buy milk', options: undefined },
    ]);
    expect(storage.saves).toHaveLength(1);
    const saved = storage.saves[0].taskData.uncompleted[0];
    expect(saved.completed).toBe(true);
    expect(saved.log).toBe('Completed 2026-06-15 10:00:00 (UTC)');
  });

  it('matches the task name exactly, including case', async () => {
    storage.seed({ uncompleted: [createTask({ name: 'Buy milk' })] });
    const { ctx, replies } = createFakeCtx({ text: '/complete buy milk' });

    await completeCommand(ctx);

    expect(replies).toEqual([
      { text: TASK_NOT_FOUND_MESSAGE, options: undefined },
    ]);
    expect(storage.saves).toHaveLength(0);
  });

  it('replies with an error message when storage fails', async () => {
    storage.failWith(new Error('storage down'));
    const { ctx, replies } = createFakeCtx({ text: '/complete Buy milk' });

    await completeCommand(ctx);

    expect(replies).toEqual([
      {
        text: '❌ Error completing task. Please try again.',
        options: undefined,
      },
    ]);
  });
});

describe('createCompleteCommand', () => {
  it('queries and saves for the user who sent the message', async () => {
    const { service, queries, saves } = createRecordingTaskService({
      uncompleted: [createTask({ name: 'Buy milk' })],
    });
    const { ctx } = createFakeCtx({ text: '/complete Buy milk', userId: 42 });

    await createCompleteCommand({ tasks: service, calendarOps })(ctx);

    expect(queries).toEqual([42]);
    expect(saves.map((save) => save.userId)).toEqual([42]);
  });

  it('queries for the user who sent the message when no argument is given', async () => {
    const { service, queries } = createRecordingTaskService({
      uncompleted: [createTask({ name: 'Buy milk' })],
    });
    const { ctx } = createFakeCtx({ text: '/complete', userId: 42 });

    await createCompleteCommand({ tasks: service, calendarOps })(ctx);

    expect(queries).toEqual([42]);
  });
});

describe('/complete when Telegram rejects the answer', () => {
  it('replies with the error message instead of failing silently', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Buy milk' })],
      metadata: { timezone: 'UTC' },
    });
    const { ctx, replies } = createFakeCtx({
      text: '/complete Buy milk',
      failReplyWhen: (text) => text.startsWith('✅ Completed'),
    });

    await completeCommand(ctx);

    expect(replies).toEqual([
      {
        text: '❌ Error completing task. Please try again.',
        options: undefined,
      },
    ]);
  });
});

describe('/complete on a recurring task', () => {
  const USER = 42;
  const completions: Array<{ userId: number; name: string; rule: string }> = [];
  const command = createCompleteCommand({
    tasks: createSingleUserTaskService(),
    calendarOps,
    recordCompletion: (userId, name, rule) => {
      completions.push({ userId, name, rule });
    },
  });
  const standup = (overrides: Parameters<typeof createTask>[0] = {}) =>
    createTask({
      name: 'Standup',
      recurrenceRule: 'FREQ=DAILY',
      date: '2026-06-16', // a Tuesday
      ...overrides,
    });
  const run = async (name = 'Standup') => {
    const fake = createFakeCtx({ text: `/complete ${name}`, userId: USER });
    await command(fake.ctx);
    return fake;
  };

  beforeEach(async () => {
    completions.length = 0;
    await calendarOps.clear(USER);
    await calendarOps.clear(1);
  });

  it('moves the task to its next date and says which day it is', async () => {
    storage.seed({ uncompleted: [standup()], metadata: { timezone: 'UTC' } });

    const { replies } = await run();

    expect(replies).toEqual([
      {
        text: '🔁 Completed: Standup\nNext: 2026-06-17 (Wednesday)',
        options: undefined,
      },
    ]);
    const saved = storage.saves[0].taskData;
    expect(saved.completed).toEqual([]);
    expect(saved.uncompleted[0]).toMatchObject({
      name: 'Standup',
      date: '2026-06-17',
      completed: false,
      recurrenceRule: 'FREQ=DAILY',
    });
    expect(saved.uncompleted[0].log).toMatch(
      /^Completed \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \(UTC\)$/,
    );
  });

  it('records the completion for the sender through the hook', async () => {
    storage.seed({ uncompleted: [standup()], metadata: { timezone: 'UTC' } });

    await run();

    expect(completions).toEqual([
      { userId: USER, name: 'Standup', rule: 'FREQ=DAILY' },
    ]);
  });

  it("records the task's own recurrence rule", async () => {
    storage.seed({
      uncompleted: [
        standup({
          name: 'Gym',
          date: '2026-06-15', // a Monday
          recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
        }),
      ],
      metadata: { timezone: 'UTC' },
    });

    await run('Gym');

    expect(completions).toEqual([
      { userId: USER, name: 'Gym', rule: 'FREQ=WEEKLY;BYDAY=MO' },
    ]);
  });

  it('works without a hook', async () => {
    storage.seed({ uncompleted: [standup()], metadata: { timezone: 'UTC' } });
    const fake = createFakeCtx({ text: '/complete Standup' });

    await createCompleteCommand({
      tasks: createSingleUserTaskService(),
      calendarOps,
    })(fake.ctx);

    expect(fake.replies[0].text).toStartWith('🔁 Completed: Standup');
  });

  it('records nothing for a task that does not repeat', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Pay rent' })],
      metadata: { timezone: 'UTC' },
    });

    await run('Pay rent');

    expect(completions).toEqual([]);
  });

  it('offers to add the next occurrence to the calendar when it has a time', async () => {
    storage.seed({
      uncompleted: [standup({ time: '10:00' })],
      metadata: { timezone: 'UTC' },
    });

    const { replies } = await run();

    expect(replies).toHaveLength(2);
    expect(replies[1].text).toBe('Add next occurrence to Google Calendar?');
    expect(replies[1].options).toHaveProperty('reply_markup');
    expect(await calendarOps.get(USER)).toEqual([
      { type: 'add', taskName: 'Standup' },
    ]);
    expect(await calendarOps.get(1)).toBeUndefined();
  });

  it('offers to move the calendar event: remove the old one and add the new one', async () => {
    storage.seed({
      uncompleted: [standup({ time: '10:00', calendarEventId: 'evt-1' })],
      metadata: { timezone: 'UTC' },
    });

    const { replies } = await run();

    expect(replies[1].text).toBe('Update Google Calendar for next occurrence?');
    expect(await calendarOps.get(USER)).toEqual([
      { type: 'remove', taskName: 'Standup', calendarEventId: 'evt-1' },
      { type: 'add', taskName: 'Standup' },
    ]);
    expect(
      storage.saves[0].taskData.uncompleted[0].calendarEventId,
    ).toBeUndefined();
  });

  it('only offers to remove the old event when the task has no time', async () => {
    storage.seed({
      uncompleted: [standup({ calendarEventId: 'evt-1' })],
      metadata: { timezone: 'UTC' },
    });

    const { replies } = await run();

    expect(replies[1].text).toBe('Update Google Calendar for next occurrence?');
    expect(await calendarOps.get(USER)).toEqual([
      { type: 'remove', taskName: 'Standup', calendarEventId: 'evt-1' },
    ]);
  });

  it('asks nothing about the calendar when there is no event and no time', async () => {
    storage.seed({ uncompleted: [standup()], metadata: { timezone: 'UTC' } });

    const { replies } = await run();

    expect(replies).toHaveLength(1);
    expect(await calendarOps.get(USER)).toBeUndefined();
  });

  it('completes the task for good when its rule has no next date', async () => {
    storage.seed({
      uncompleted: [standup({ recurrenceRule: 'FREQ=DAILY;COUNT=1' })],
      metadata: { timezone: 'UTC' },
    });

    const { replies } = await run();

    expect(replies).toEqual([
      { text: '✅ Completed: Standup', options: undefined },
    ]);
    expect(storage.saves[0].taskData.uncompleted[0]).toMatchObject({
      date: '2026-06-16',
      completed: true,
    });
    expect(completions).toEqual([]);
  });
});
