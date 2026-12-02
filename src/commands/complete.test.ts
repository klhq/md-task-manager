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
const completeCommand = createCompleteCommand({
  tasks: createSingleUserTaskService(),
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

    await createCompleteCommand({ tasks: service })(ctx);

    expect(queries).toEqual([42]);
    expect(saves.map((save) => save.userId)).toEqual([42]);
  });

  it('queries for the user who sent the message when no argument is given', async () => {
    const { service, queries } = createRecordingTaskService({
      uncompleted: [createTask({ name: 'Buy milk' })],
    });
    const { ctx } = createFakeCtx({ text: '/complete', userId: 42 });

    await createCompleteCommand({ tasks: service })(ctx);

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
