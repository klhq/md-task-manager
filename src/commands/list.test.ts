import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import type { TaskService } from '../services/taskService.js';
import {
  createFakeCtx,
  createTask,
  installFakeStorage,
  restoreStorageFactory,
} from '../testUtils/fakes.js';
import { NO_TASK_MESSAGE } from '../views/generalView.js';

const storage = await installFakeStorage();
const { createListCommand } = await import('./list.js');
const { createSingleUserTaskService } = await import(
  '../services/taskService.js'
);

// The behavior tests below run the whole stack: the command, the single-user
// TaskService, the real queryTasks and an in-memory storage provider.
const listCommand = createListCommand({ tasks: createSingleUserTaskService() });

beforeEach(() => storage.reset());
afterAll(() => restoreStorageFactory());

describe('createListCommand', () => {
  it('queries tasks for the user who sent the message', async () => {
    const queriedFor: number[] = [];
    const tasks: TaskService = {
      query: async (userId) => {
        queriedFor.push(userId);
        return {
          metadata: {},
          taskData: {
            uncompleted: [createTask({ name: 'Mine' })],
            completed: [],
          },
        };
      },
      save: async () => true,
    };
    const { ctx, replies } = createFakeCtx({ text: '/list', userId: 42 });

    await createListCommand({ tasks })(ctx);

    expect(queriedFor).toEqual([42]);
    expect(replies[0].text).toContain('Mine');
  });
});

describe('/list (characterization)', () => {
  it('lists pending tasks and leaves completed ones out', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Pending' })],
      completed: [createTask({ name: 'Finished', completed: true })],
    });
    const { ctx, replies } = createFakeCtx({ text: '/list' });

    await listCommand(ctx);

    expect(replies).toHaveLength(1);
    expect(replies[0].text).toContain('📋 *Pending Tasks*');
    expect(replies[0].text).toContain('Pending');
    expect(replies[0].text).not.toContain('Finished');
    expect(replies[0].options?.parse_mode).toBe('MarkdownV2');
  });

  it('lists completed tasks too with /list all', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Pending' })],
      completed: [createTask({ name: 'Finished', completed: true })],
    });
    const { ctx, replies } = createFakeCtx({ text: '/list all' });

    await listCommand(ctx);

    expect(replies[0].text).toContain('📚 *All Tasks*');
    expect(replies[0].text).toContain('Pending');
    expect(replies[0].text).toContain('Finished');
  });

  it('filters pending tasks by tag with /list #tag', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'Report', tags: ['work'] }),
        createTask({ name: 'Groceries', tags: ['home'] }),
      ],
    });
    const { ctx, replies } = createFakeCtx({ text: '/list #work' });

    await listCommand(ctx);

    expect(replies[0].text).toContain('🏷️ *Tasks with #work*');
    expect(replies[0].text).toContain('Report');
    expect(replies[0].text).not.toContain('Groceries');
  });

  it('requires a task to have every tag when several are given', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'Both', tags: ['work', 'urgent'] }),
        createTask({ name: 'OnlyWork', tags: ['work'] }),
      ],
    });
    const { ctx, replies } = createFakeCtx({ text: '/list #work #urgent' });

    await listCommand(ctx);

    expect(replies[0].text).toContain('🏷️ *Tasks with #work #urgent*');
    expect(replies[0].text).toContain('Both');
    expect(replies[0].text).not.toContain('OnlyWork');
  });

  it('rejects a filter that contains no #tag', async () => {
    storage.seed({ uncompleted: [createTask()] });
    const { ctx, replies } = createFakeCtx({ text: '/list work' });

    await listCommand(ctx);

    expect(replies).toEqual([
      {
        text: '❌ Invalid filter. Use /list, /list all, or /list #tag',
        options: undefined,
      },
    ]);
  });

  it('says there are no tasks when nothing matches', async () => {
    const { ctx, replies } = createFakeCtx({ text: '/list' });

    await listCommand(ctx);

    expect(replies).toEqual([{ text: NO_TASK_MESSAGE, options: undefined }]);
  });

  it('replies with an error message when storage fails', async () => {
    storage.failWith(new Error('storage down'));
    const { ctx, replies } = createFakeCtx({ text: '/list' });

    await listCommand(ctx);

    expect(replies).toEqual([
      { text: '❌ Error fetching tasks.', options: undefined },
    ]);
  });
});

describe('/list when the error reply is slow', () => {
  it('has sent the error reply by the time the command returns', async () => {
    storage.failWith(new Error('storage down'));
    const { ctx, replies } = createFakeCtx({ text: '/list', replyDelayMs: 20 });

    await listCommand(ctx);

    expect(replies).toEqual([
      { text: '❌ Error fetching tasks.', options: undefined },
    ]);
  });
});

describe('/list when Telegram rejects the answer', () => {
  it('replies with the error message instead of failing silently', async () => {
    storage.seed({ uncompleted: [createTask({ name: 'Buy milk' })] });
    const { ctx, replies } = createFakeCtx({
      text: '/list',
      failReplyWhen: (_text, options) => options?.parse_mode === 'MarkdownV2',
    });

    await listCommand(ctx);

    expect(replies).toEqual([
      { text: '❌ Error fetching tasks.', options: undefined },
    ]);
  });
});
