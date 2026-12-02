import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import {
  createFakeCtx,
  createRecordingTaskService,
  createTask,
  installFakeStorage,
  restoreStorageFactory,
} from '../testUtils/fakes.js';

const storage = await installFakeStorage();
const { createClearCompletedCommand } = await import('./clearCompleted.js');
const { createSingleUserTaskService } = await import(
  '../services/taskService.js'
);

// Behavior tests run the whole stack: command, single-user TaskService,
// the real queryTasks and an in-memory storage provider.
const clearCompletedCommand = createClearCompletedCommand({
  tasks: createSingleUserTaskService(),
});

beforeEach(() => storage.reset());
afterAll(() => restoreStorageFactory());

describe('/clearcompleted (characterization)', () => {
  it('removes completed tasks, keeps pending ones, and confirms', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Pending' })],
      completed: [createTask({ name: 'Finished', completed: true })],
      metadata: { timezone: 'UTC' },
    });
    const { ctx, replies } = createFakeCtx({ text: '/clearcompleted' });

    await clearCompletedCommand(ctx);

    expect(storage.saves).toHaveLength(1);
    expect(storage.saves[0].taskData.completed).toEqual([]);
    expect(storage.saves[0].taskData.uncompleted.map((t) => t.name)).toEqual([
      'Pending',
    ]);
    expect(storage.saves[0].metadata).toEqual({ timezone: 'UTC' });
    expect(replies).toEqual([
      { text: 'Cleared all completed tasks!', options: undefined },
    ]);
  });

  it('reports a failure when the save is not successful', async () => {
    const { ctx, replies } = createFakeCtx({ text: '/clearcompleted' });
    const tasks = {
      query: async () => ({
        metadata: {},
        taskData: { uncompleted: [], completed: [] },
      }),
      save: async () => false,
    };

    await createClearCompletedCommand({ tasks })(ctx);

    expect(replies).toEqual([
      { text: '❌ Failed to clear completed tasks.', options: undefined },
    ]);
  });

  it('replies with an error message when storage fails', async () => {
    storage.failWith(new Error('storage down'));
    const { ctx, replies } = createFakeCtx({ text: '/clearcompleted' });

    await clearCompletedCommand(ctx);

    expect(replies).toEqual([
      { text: '❌ Failed to clear completed tasks.', options: undefined },
    ]);
  });
});

describe('createClearCompletedCommand', () => {
  it('queries and saves for the user who sent the message', async () => {
    const { service, queries, saves } = createRecordingTaskService();
    const { ctx } = createFakeCtx({ text: '/clearcompleted', userId: 42 });

    await createClearCompletedCommand({ tasks: service })(ctx);

    expect(queries).toEqual([42]);
    expect(saves.map((save) => save.userId)).toEqual([42]);
  });
});

describe('/clearcompleted when Telegram rejects the answer', () => {
  it('replies with the error message instead of failing silently', async () => {
    storage.seed({
      completed: [createTask({ name: 'Finished', completed: true })],
    });
    const { ctx, replies } = createFakeCtx({
      text: '/clearcompleted',
      failReplyWhen: (text) => text === 'Cleared all completed tasks!',
    });

    await clearCompletedCommand(ctx);

    expect(replies).toEqual([
      { text: '❌ Failed to clear completed tasks.', options: undefined },
    ]);
  });
});
