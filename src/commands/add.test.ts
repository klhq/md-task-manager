import { afterAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import type { AiGenTask } from '../clients/ai.js';
import { Command } from '../core/config.js';
import {
  createFakeCalendarProviders,
  createFakeCtx,
  createRecordingTaskService,
  createTask,
  installFakeStorage,
  restoreStorageFactory,
} from '../testUtils/fakes.js';
import { getNoTextMessage } from '../views/generalView.js';

const AI_MODULE = '../clients/ai.js';
const realAi = { ...(await import(AI_MODULE)) };

type GenerateAiTask = (
  text: string,
  tags: string[],
  timezone: string,
) => Promise<AiGenTask>;

const aiCalls: Array<Parameters<GenerateAiTask>> = [];
let aiResult: () => Promise<AiGenTask>;

mock.module(AI_MODULE, () => ({
  ...realAi,
  generateAiTask: (...args: Parameters<GenerateAiTask>) => {
    aiCalls.push(args);
    return aiResult();
  },
}));

import { createInMemoryCalendarOpsStore } from '../services/calendarOpsStore.js';

const storage = await installFakeStorage();
const { createAdd } = await import('./add.js');
const { createSingleUserTaskService } = await import(
  '../services/taskService.js'
);

// Behavior tests run the whole stack: command, single-user TaskService,
// the real queryTasks and an in-memory storage provider.
const { addCommand, addSceneComposer } = createAdd({
  tasks: createSingleUserTaskService(),
  calendarOps: createInMemoryCalendarOpsStore(),
  calendarProviders: createFakeCalendarProviders().providers,
});

const runComposer = async (
  composer: typeof addSceneComposer,
  ctx: Parameters<ReturnType<typeof addSceneComposer.middleware>>[0],
) => {
  let nextCalled = false;
  await composer.middleware()(ctx, async () => {
    nextCalled = true;
  });
  return nextCalled;
};

beforeEach(() => {
  storage.reset();
  aiCalls.length = 0;
  aiResult = async () => ({ name: 'Buy milk' });
});
afterAll(() => {
  restoreStorageFactory();
  mock.module(AI_MODULE, () => realAi);
});

describe('/add (characterization)', () => {
  it('asks for a text message when the update has none', async () => {
    const { ctx, replies } = createFakeCtx();

    await addCommand(ctx);

    expect(replies).toEqual([
      { text: getNoTextMessage(Command.ADD), options: undefined },
    ]);
  });

  it('prompts for the task and waits for the next message when /add has no argument', async () => {
    const { ctx, replies, session } = createFakeCtx({ text: '/add' });

    await addCommand(ctx);

    expect(session.awaitingAdd).toBe(true);
    expect(replies).toHaveLength(1);
    expect(replies[0].text).toContain('What task would you like to add?');
    expect(replies[0].options?.reply_markup).toBeDefined();
    expect(aiCalls).toHaveLength(0);
  });

  it('asks the user to set a timezone first when none is stored', async () => {
    storage.seed({ metadata: {} });
    const { ctx, replies } = createFakeCtx({ text: '/add Buy milk' });

    await addCommand(ctx);

    expect(replies).toEqual([
      {
        text: '❌ Timezone not set. Please set your timezone first using /settimezone command.',
        options: undefined,
      },
    ]);
    expect(aiCalls).toHaveLength(0);
  });

  it('sends the text without #tags, the tags and the timezone to the AI', async () => {
    storage.seed({ metadata: { timezone: 'UTC' } });
    const { ctx } = createFakeCtx({
      text: '/add Buy milk tomorrow #shopping',
    });

    await addCommand(ctx);

    expect(aiCalls).toEqual([['Buy milk tomorrow', ['shopping'], 'UTC']]);
  });

  it('saves the new task at the front of the pending list with the parsed tags', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Existing' })],
      metadata: { timezone: 'UTC' },
    });
    const { ctx, replies } = createFakeCtx({
      text: '/add Buy milk #shopping',
    });

    await addCommand(ctx);

    expect(storage.saves).toHaveLength(1);
    expect(storage.saves[0].taskData.uncompleted).toEqual([
      { completed: false, name: 'Buy milk', tags: ['shopping'] },
      createTask({ name: 'Existing' }),
    ]);
    expect(replies).toHaveLength(1);
    expect(replies[0].text).toContain('✅');
    expect(replies[0].text).toContain('Buy milk');
    expect(replies[0].options?.parse_mode).toBe('MarkdownV2');
  });

  it('numbers a new task whose name is already taken', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'Buy milk' }),
        createTask({ name: 'Buy milk (1)' }),
      ],
      metadata: { timezone: 'UTC' },
    });
    const { ctx } = createFakeCtx({ text: '/add Buy milk' });

    await addCommand(ctx);

    expect(storage.saves[0].taskData.uncompleted[0].name).toBe('Buy milk (2)');
  });

  it('offers to add a task with a date and time to Google Calendar', async () => {
    aiResult = async () => ({
      name: 'Dentist',
      date: '2026-06-16',
      time: '10:00',
    });
    storage.seed({ metadata: { timezone: 'UTC' } });
    const { ctx, replies } = createFakeCtx({ text: '/add Dentist tomorrow' });

    await addCommand(ctx);

    expect(replies).toHaveLength(2);
    expect(replies[1].text).toBe('Add this task to Google Calendar?');
    expect(replies[1].options?.reply_markup).toBeDefined();
  });

  it('does not offer a calendar prompt for a task without a time', async () => {
    storage.seed({ metadata: { timezone: 'UTC' } });
    const { ctx, replies } = createFakeCtx({ text: '/add Buy milk' });

    await addCommand(ctx);

    expect(replies).toHaveLength(1);
  });

  it('refuses a task that overlaps an existing one and saves nothing', async () => {
    aiResult = async () => ({
      name: 'Call',
      date: '2026-06-16',
      time: '10:30',
      duration: '00:30',
    });
    storage.seed({
      uncompleted: [
        createTask({
          name: 'Standup',
          date: '2026-06-16',
          time: '10:00',
          duration: '01:00',
        }),
      ],
      metadata: { timezone: 'UTC' },
    });
    const { ctx, replies } = createFakeCtx({ text: '/add Call at 10:30' });

    await addCommand(ctx);

    expect(replies).toHaveLength(1);
    expect(replies[0].text).toContain(
      '❌ Time conflict with existing task: "Standup"',
    );
    expect(storage.saves).toHaveLength(0);
  });

  it('shows the AI error message and saves nothing when the AI fails', async () => {
    aiResult = async () => {
      throw new Error('Recurring tasks are not supported');
    };
    storage.seed({ metadata: { timezone: 'UTC' } });
    const { ctx, replies } = createFakeCtx({ text: '/add Gym every Monday' });

    await addCommand(ctx);

    expect(replies).toEqual([
      { text: '❌ Recurring tasks are not supported', options: undefined },
    ]);
    expect(storage.saves).toHaveLength(0);
  });

  it('replies with an error message when storage fails', async () => {
    storage.failWith(new Error('storage down'));
    const { ctx, replies } = createFakeCtx({ text: '/add Buy milk' });

    await addCommand(ctx);

    expect(replies).toEqual([
      {
        text: '❌ Error adding task. Please try again.',
        options: undefined,
      },
    ]);
  });
});

describe('add scene follow-up (characterization)', () => {
  it('treats the next text message as the task after a bare /add', async () => {
    storage.seed({ metadata: { timezone: 'UTC' } });
    const { ctx, session } = createFakeCtx({
      text: 'Buy milk #shopping',
      session: { awaitingAdd: true },
    });

    const nextCalled = await runComposer(addSceneComposer, ctx);

    expect(nextCalled).toBe(false);
    expect(session.awaitingAdd).toBeUndefined();
    expect(aiCalls).toEqual([['Buy milk', ['shopping'], 'UTC']]);
    expect(storage.saves[0].taskData.uncompleted[0].name).toBe('Buy milk');
  });

  it('passes the message on when no add is pending', async () => {
    storage.seed({ metadata: { timezone: 'UTC' } });
    const { ctx } = createFakeCtx({ text: 'just chatting' });

    const nextCalled = await runComposer(addSceneComposer, ctx);

    expect(nextCalled).toBe(true);
    expect(aiCalls).toHaveLength(0);
    expect(storage.saves).toHaveLength(0);
  });

  it('cancels a pending add from the cancel button', async () => {
    const { ctx, session, edits, answers } = createFakeCtx({
      callbackData: 'add_cancel',
      session: { awaitingAdd: true },
    });

    await runComposer(addSceneComposer, ctx);

    expect(session.awaitingAdd).toBeUndefined();
    expect(edits).toEqual(['❌ Add cancelled.']);
    expect(answers).toHaveLength(1);
  });
});

describe('createAdd', () => {
  it('queries and saves for the user who sent /add', async () => {
    const { service, queries, saves } = createRecordingTaskService({
      metadata: { timezone: 'UTC' },
    });
    const { ctx } = createFakeCtx({ text: '/add Buy milk', userId: 42 });

    await createAdd({
      tasks: service,
      calendarOps: createInMemoryCalendarOpsStore(),
      calendarProviders: createFakeCalendarProviders().providers,
    }).addCommand(ctx);

    expect(queries).toEqual([42]);
    expect(saves.map((save) => save.userId)).toEqual([42]);
  });

  it('queries and saves for the user who sent the follow-up message', async () => {
    const { service, queries, saves } = createRecordingTaskService({
      metadata: { timezone: 'UTC' },
    });
    const { ctx } = createFakeCtx({
      text: 'Buy milk',
      userId: 42,
      session: { awaitingAdd: true },
    });

    await runComposer(
      createAdd({
        tasks: service,
        calendarOps: createInMemoryCalendarOpsStore(),
        calendarProviders: createFakeCalendarProviders().providers,
      }).addSceneComposer,
      ctx,
    );

    expect(queries).toEqual([42]);
    expect(saves.map((save) => save.userId)).toEqual([42]);
  });

  it('keeps the add operation for the user in the calendar store while it waits for a reply', async () => {
    aiResult = async () => ({
      name: 'Dentist',
      date: '2026-06-16',
      time: '10:00',
    });
    const { service } = createRecordingTaskService({
      metadata: { timezone: 'UTC' },
    });
    const calendarOps = createInMemoryCalendarOpsStore();
    const { ctx } = createFakeCtx({
      text: '/add Dentist tomorrow',
      userId: 42,
    });

    await createAdd({
      tasks: service,
      calendarOps,
      calendarProviders: createFakeCalendarProviders().providers,
    }).addCommand(ctx);

    expect(await calendarOps.get(42)).toEqual([
      { type: 'add', taskName: 'Dentist' },
    ]);
  });
});

describe('/add calendar conflict warning', () => {
  const task = {
    name: 'Dentist',
    date: '2026-06-16',
    time: '10:00',
    duration: '1:00',
  };
  // 10:30-11:30 UTC on the task's day.
  const clash = {
    id: 'evt-1',
    title: 'Team sync',
    start: new Date('2026-06-16T10:30:00Z'),
    end: new Date('2026-06-16T11:30:00Z'),
  };

  const runAdd = async (
    calendar: ReturnType<typeof createFakeCalendarProviders>,
    userId = 1,
  ) => {
    aiResult = async () => task;
    storage.seed({ metadata: { timezone: 'UTC' } });
    const { ctx, replies } = createFakeCtx({ text: '/add Dentist', userId });
    await createAdd({
      tasks: createSingleUserTaskService(),
      calendarOps: createInMemoryCalendarOpsStore(),
      calendarProviders: calendar.providers,
    }).addCommand(ctx);
    return replies;
  };

  it('warns about an overlapping event and asks "anyway"', async () => {
    const replies = await runAdd(
      createFakeCalendarProviders({ events: [clash] }),
    );

    expect(replies[1].text).toBe(
      [
        '⚠️ This overlaps with 1 event on your calendar:',
        '• Team sync (10:30-11:30)',
        '',
        'Add this task to Google Calendar anyway?',
      ].join('\n'),
    );
    expect(replies[1].options?.reply_markup).toBeDefined();
  });

  it('keeps the plain question when nothing overlaps', async () => {
    const calendar = createFakeCalendarProviders({
      events: [
        {
          ...clash,
          start: new Date('2026-06-16T11:00:00Z'),
          end: new Date('2026-06-16T12:00:00Z'),
        },
      ],
    });
    const replies = await runAdd(calendar);

    expect(replies[1].text).toBe('Add this task to Google Calendar?');
    expect(calendar.listCalls).toHaveLength(1);
  });

  it('keeps the plain question when the calendar cannot be read', async () => {
    const replies = await runAdd(
      createFakeCalendarProviders({ error: new Error('token expired') }),
    );

    expect(replies[1].text).toBe('Add this task to Google Calendar?');
  });

  it('keeps the plain question when no calendar is connected', async () => {
    const replies = await runAdd(
      createFakeCalendarProviders({ connected: false }),
    );

    expect(replies[1].text).toBe('Add this task to Google Calendar?');
  });

  it("looks at the sender's calendar", async () => {
    const calendar = createFakeCalendarProviders({
      events: (userId) => (userId === 2 ? [clash] : []),
    });

    const forUser1 = await runAdd(calendar, 1);
    const forUser2 = await runAdd(calendar, 2);

    expect(calendar.listCalls.map((call) => call.userId)).toEqual([1, 2]);
    expect(forUser1[1].text).toBe('Add this task to Google Calendar?');
    expect(forUser2[1].text).toContain('anyway?');
  });

  it('does not look at the calendar for a task without a time', async () => {
    const calendar = createFakeCalendarProviders({ events: [clash] });
    aiResult = async () => ({ name: 'Buy milk' });
    storage.seed({ metadata: { timezone: 'UTC' } });
    const { ctx, replies } = createFakeCtx({ text: '/add Buy milk' });

    await createAdd({
      tasks: createSingleUserTaskService(),
      calendarOps: createInMemoryCalendarOpsStore(),
      calendarProviders: calendar.providers,
    }).addCommand(ctx);

    expect(replies).toHaveLength(1);
    expect(calendar.listCalls).toEqual([]);
  });
});
