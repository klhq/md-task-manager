import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import {
  createFakeCtx,
  createRecordingTaskService,
  createTask,
  installFakeStorage,
  restoreStorageFactory,
} from '../testUtils/fakes.js';

const storage = await installFakeStorage();
const { createSearchCommand } = await import('./search.js');
const { createSingleUserTaskService } = await import(
  '../services/taskService.js'
);

// Behavior tests run the whole stack: command, single-user TaskService,
// the real queryTasks and an in-memory storage provider.
const searchCommand = createSearchCommand({
  tasks: createSingleUserTaskService(),
});

beforeEach(() => storage.reset());
afterAll(() => restoreStorageFactory());

describe('/search (characterization)', () => {
  it('shows usage when no keyword is given', async () => {
    const { ctx, replies } = createFakeCtx({ text: '/search' });

    await searchCommand(ctx);

    expect(replies).toEqual([
      {
        text: '🔍 Usage: /search <keyword>\n\nSearches task names and descriptions.',
        options: undefined,
      },
    ]);
  });

  it('matches the task name case-insensitively', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'Team Meeting' }),
        createTask({ name: 'Groceries' }),
      ],
    });
    const { ctx, replies } = createFakeCtx({ text: '/search meeting' });

    await searchCommand(ctx);

    expect(replies[0].text).toStartWith(
      '🔍 *Search: "meeting"* \\(1 result\\)\n\n',
    );
    expect(replies[0].text).toContain('Team Meeting');
    expect(replies[0].text).not.toContain('Groceries');
    expect(replies[0].options?.parse_mode).toBe('MarkdownV2');
  });

  it('counts several results with the plural', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Milk run' })],
      completed: [createTask({ name: 'Oat milk', completed: true })],
    });
    const { ctx, replies } = createFakeCtx({ text: '/search milk' });

    await searchCommand(ctx);

    expect(replies[0].text).toStartWith(
      '🔍 *Search: "milk"* \\(2 results\\)\n\n',
    );
  });

  it('escapes MarkdownV2 characters in the keyword', async () => {
    storage.seed({ uncompleted: [createTask({ name: 'v1.2 release' })] });
    const { ctx, replies } = createFakeCtx({ text: '/search v1.2' });

    await searchCommand(ctx);

    expect(replies[0].text).toStartWith('🔍 *Search: "v1\\.2"*');
  });

  it('searches the description as well as the name', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'Call', description: 'discuss budget' }),
        createTask({ name: 'Other', description: 'unrelated' }),
      ],
    });
    const { ctx, replies } = createFakeCtx({ text: '/search budget' });

    await searchCommand(ctx);

    expect(replies[0].text).toContain('Call');
    expect(replies[0].text).not.toContain('Other');
  });

  it('does not treat a missing description as the word "undefined"', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Buy milk' })],
    });
    const { ctx, replies } = createFakeCtx({ text: '/search undefined' });

    await searchCommand(ctx);

    expect(replies).toEqual([
      { text: '🔍 No tasks found matching "undefined".', options: undefined },
    ]);
  });

  it('still finds a task without a description by its name', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Buy milk' })],
    });
    const { ctx, replies } = createFakeCtx({ text: '/search milk' });

    await searchCommand(ctx);

    expect(replies[0].text).toContain('Buy milk');
  });

  it('includes completed tasks in the results', async () => {
    storage.seed({
      completed: [createTask({ name: 'Old report', completed: true })],
    });
    const { ctx, replies } = createFakeCtx({ text: '/search report' });

    await searchCommand(ctx);

    expect(replies[0].text).toContain('Old report');
  });

  it('requires every word to match', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'Weekly report' }),
        createTask({ name: 'Weekly sync' }),
      ],
    });
    const { ctx, replies } = createFakeCtx({ text: '/search weekly report' });

    await searchCommand(ctx);

    expect(replies[0].text).toContain('Weekly report');
    expect(replies[0].text).not.toContain('Weekly sync');
  });

  it('says nothing matched when there are no results', async () => {
    storage.seed({ uncompleted: [createTask({ name: 'Groceries' })] });
    const { ctx, replies } = createFakeCtx({ text: '/search meeting' });

    await searchCommand(ctx);

    expect(replies).toEqual([
      { text: '🔍 No tasks found matching "meeting".', options: undefined },
    ]);
  });

  it('replies with an error message when storage fails', async () => {
    storage.failWith(new Error('storage down'));
    const { ctx, replies } = createFakeCtx({ text: '/search meeting' });

    await searchCommand(ctx);

    expect(replies).toEqual([
      { text: '❌ Error searching tasks.', options: undefined },
    ]);
  });
});

describe('createSearchCommand', () => {
  it('queries tasks for the user who sent the message', async () => {
    const { service, queries } = createRecordingTaskService();
    const { ctx } = createFakeCtx({ text: '/search meeting', userId: 42 });

    await createSearchCommand({ tasks: service })(ctx);

    expect(queries).toEqual([42]);
  });
});

describe('/search when Telegram rejects the answer', () => {
  it('replies with the error message instead of failing silently', async () => {
    storage.seed({ uncompleted: [createTask({ name: 'Buy milk' })] });
    const { ctx, replies } = createFakeCtx({
      text: '/search milk',
      failReplyWhen: (_text, options) => options?.parse_mode === 'MarkdownV2',
    });

    await searchCommand(ctx);

    expect(replies).toEqual([
      { text: '❌ Error searching tasks.', options: undefined },
    ]);
  });
});
