import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import { createInMemoryCalendarOpsStore } from '../services/calendarOpsStore.js';
import {
  createFakeCtx,
  createRecordingTaskService,
  createTask,
  installFakeStorage,
  restoreStorageFactory,
} from '../testUtils/fakes.js';
import {
  NO_TASK_MESSAGE,
  TASK_NOT_FOUND_MESSAGE,
} from '../views/generalView.js';

const storage = await installFakeStorage();
const { createRemoveCommand } = await import('./remove.js');
const { createSingleUserTaskService } = await import(
  '../services/taskService.js'
);

// Behavior tests run the whole stack: command, single-user TaskService,
// the real queryTasks and an in-memory storage provider.
const removeCommand = createRemoveCommand({
  tasks: createSingleUserTaskService(),
  calendarOps: createInMemoryCalendarOpsStore(),
});

beforeEach(() => storage.reset());
afterAll(() => restoreStorageFactory());

describe('/remove (characterization)', () => {
  it('asks for a task name when the update has no text', async () => {
    const { ctx, replies } = createFakeCtx();

    await removeCommand(ctx);

    expect(replies).toEqual([
      { text: '❌ Please provide a task name to remove', options: undefined },
    ]);
  });

  it('says there are no tasks when /remove has no argument and the list is empty', async () => {
    const { ctx, replies } = createFakeCtx({ text: '/remove' });

    await removeCommand(ctx);

    expect(replies).toEqual([{ text: NO_TASK_MESSAGE, options: undefined }]);
  });

  it('offers a task picker when /remove has no argument', async () => {
    storage.seed({
      completed: [createTask({ name: 'Done', completed: true })],
    });
    const { ctx, replies } = createFakeCtx({ text: '/remove' });

    await removeCommand(ctx);

    expect(replies).toHaveLength(1);
    expect(replies[0].text).toBe('Select a task to remove:');
    expect(replies[0].options?.reply_markup).toBeDefined();
    expect(storage.saves).toHaveLength(0);
  });

  it('removes a pending task and saves the rest', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'Buy milk' }),
        createTask({ name: 'Walk dog' }),
      ],
    });
    const { ctx, replies } = createFakeCtx({ text: '/remove Buy milk' });

    await removeCommand(ctx);

    expect(storage.saves).toHaveLength(1);
    expect(storage.saves[0].taskData.uncompleted.map((t) => t.name)).toEqual([
      'Walk dog',
    ]);
    expect(replies).toHaveLength(1);
    expect(replies[0].text).toContain('🗑️');
    expect(replies[0].text).toContain('Buy milk');
    expect(replies[0].options?.parse_mode).toBe('MarkdownV2');
  });

  it('removes a completed task when no pending task has that name', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Walk dog' })],
      completed: [createTask({ name: 'Buy milk', completed: true })],
    });
    const { ctx } = createFakeCtx({ text: '/remove Buy milk' });

    await removeCommand(ctx);

    expect(storage.saves[0].taskData.completed).toEqual([]);
    expect(storage.saves[0].taskData.uncompleted.map((t) => t.name)).toEqual([
      'Walk dog',
    ]);
  });

  it('offers to remove the linked calendar event when the task has one', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Standup', calendarEventId: 'evt-1' })],
    });
    const { ctx, replies } = createFakeCtx({ text: '/remove Standup' });

    await removeCommand(ctx);

    expect(replies).toHaveLength(2);
    expect(replies[1].text).toBe('Remove corresponding Google Calendar Event?');
    expect(replies[1].options?.reply_markup).toBeDefined();
  });

  it('keeps the remove operation for the user in the calendar store while it waits for a reply', async () => {
    const { service } = createRecordingTaskService({
      uncompleted: [createTask({ name: 'Standup', calendarEventId: 'evt-1' })],
    });
    const calendarOps = createInMemoryCalendarOpsStore();
    const { ctx } = createFakeCtx({ text: '/remove Standup', userId: 42 });

    await createRemoveCommand({ tasks: service, calendarOps })(ctx);

    expect(await calendarOps.get(42)).toEqual([
      { type: 'remove', taskName: 'Standup', calendarEventId: 'evt-1' },
    ]);
  });

  it('does not offer a calendar prompt when the task has no linked event', async () => {
    storage.seed({ uncompleted: [createTask({ name: 'Buy milk' })] });
    const { ctx, replies } = createFakeCtx({ text: '/remove Buy milk' });

    await removeCommand(ctx);

    expect(replies).toHaveLength(1);
  });

  it('says the task was not found when no task has that name', async () => {
    storage.seed({ uncompleted: [createTask({ name: 'Walk dog' })] });
    const { ctx, replies } = createFakeCtx({ text: '/remove Buy milk' });

    await removeCommand(ctx);

    expect(replies).toEqual([
      { text: TASK_NOT_FOUND_MESSAGE, options: undefined },
    ]);
    expect(storage.saves).toHaveLength(0);
  });

  it('replies with an error message when storage fails', async () => {
    storage.failWith(new Error('storage down'));
    const { ctx, replies } = createFakeCtx({ text: '/remove Buy milk' });

    await removeCommand(ctx);

    expect(replies).toEqual([
      {
        text: '❌ Error removing task. Please try again.',
        options: undefined,
      },
    ]);
  });
});

describe('createRemoveCommand', () => {
  it('queries and saves for the user who sent the message', async () => {
    const { service, queries, saves } = createRecordingTaskService({
      uncompleted: [createTask({ name: 'Buy milk' })],
    });
    const { ctx } = createFakeCtx({ text: '/remove Buy milk', userId: 42 });

    await createRemoveCommand({
      tasks: service,
      calendarOps: createInMemoryCalendarOpsStore(),
    })(ctx);

    expect(queries).toEqual([42]);
    expect(saves.map((save) => save.userId)).toEqual([42]);
  });

  it('queries for the user who sent the message when no argument is given', async () => {
    const { service, queries } = createRecordingTaskService({
      uncompleted: [createTask({ name: 'Buy milk' })],
    });
    const { ctx } = createFakeCtx({ text: '/remove', userId: 42 });

    await createRemoveCommand({
      tasks: service,
      calendarOps: createInMemoryCalendarOpsStore(),
    })(ctx);

    expect(queries).toEqual([42]);
  });
});
