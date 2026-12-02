import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import {
  createFakeCtx,
  createRecordingTaskService,
  createTask,
  installFakeStorage,
  restoreStorageFactory,
} from '../testUtils/fakes.js';

const storage = await installFakeStorage();
const { createSortCommand } = await import('./sort.js');
const { createSingleUserTaskService } = await import(
  '../services/taskService.js'
);

// Behavior tests run the whole stack: command, single-user TaskService,
// the real queryTasks and an in-memory storage provider.
const sortCommand = createSortCommand({ tasks: createSingleUserTaskService() });

beforeEach(() => storage.reset());
afterAll(() => restoreStorageFactory());

describe('/sort (characterization)', () => {
  it('says there is nothing to sort when no task is pending', async () => {
    storage.seed({
      completed: [createTask({ name: 'Finished', completed: true })],
    });
    const { ctx, replies } = createFakeCtx({ text: '/sort' });

    await sortCommand(ctx);

    expect(replies).toEqual([
      { text: '📭 No tasks to sort.', options: undefined },
    ]);
  });

  it('offers the sort options when tasks are pending', async () => {
    storage.seed({ uncompleted: [createTask()] });
    const { ctx, replies } = createFakeCtx({ text: '/sort' });

    await sortCommand(ctx);

    expect(replies).toHaveLength(1);
    expect(replies[0].text).toContain('🔀 *Sort Tasks*');
    expect(replies[0].options?.parse_mode).toBe('MarkdownV2');
    expect(replies[0].options?.reply_markup).toBeDefined();
  });

  it('replies with an error message when storage fails', async () => {
    storage.failWith(new Error('storage down'));
    const { ctx, replies } = createFakeCtx({ text: '/sort' });

    await sortCommand(ctx);

    expect(replies).toEqual([
      {
        text: '❌ Error loading tasks. Please try again.',
        options: undefined,
      },
    ]);
  });
});

describe('createSortCommand', () => {
  it('queries tasks for the user who sent the message', async () => {
    const { service, queries } = createRecordingTaskService();
    const { ctx } = createFakeCtx({ text: '/sort', userId: 42 });

    await createSortCommand({ tasks: service })(ctx);

    expect(queries).toEqual([42]);
  });
});
