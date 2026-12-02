import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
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
const { createEditCommand } = await import('./edit.js');
const { createSingleUserTaskService } = await import(
  '../services/taskService.js'
);

// Behavior tests run the whole stack: command, single-user TaskService,
// the real queryTasks and an in-memory storage provider.
const editCommand = createEditCommand({ tasks: createSingleUserTaskService() });

const createEnterSpy = () => {
  const calls: number[] = [];
  const enter = async (_ctx: unknown, taskIdx: number) => {
    calls.push(taskIdx);
  };
  return { calls, enter };
};

beforeEach(() => storage.reset());
afterAll(() => restoreStorageFactory());

describe('/edit (characterization)', () => {
  it('asks for a task name when the update has no text', async () => {
    const { ctx, replies } = createFakeCtx();
    const { enter } = createEnterSpy();

    await editCommand(ctx, enter);

    expect(replies).toEqual([
      { text: '❌ Please provide a task name to edit', options: undefined },
    ]);
  });

  it('says there are no tasks when /edit has no argument and nothing is pending', async () => {
    const { ctx, replies } = createFakeCtx({ text: '/edit' });
    const { enter } = createEnterSpy();

    await editCommand(ctx, enter);

    expect(replies).toEqual([{ text: NO_TASK_MESSAGE, options: undefined }]);
  });

  it('offers a task picker when /edit has no argument', async () => {
    storage.seed({ uncompleted: [createTask({ name: 'Buy milk' })] });
    const { ctx, replies } = createFakeCtx({ text: '/edit' });
    const { calls, enter } = createEnterSpy();

    await editCommand(ctx, enter);

    expect(replies).toHaveLength(1);
    expect(replies[0].text).toBe('Select a task to edit:');
    expect(replies[0].options?.reply_markup).toBeDefined();
    expect(calls).toEqual([]);
  });

  it('enters the edit scene with the index of the named pending task', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'Walk dog' }),
        createTask({ name: 'Buy milk' }),
      ],
    });
    const { ctx, replies } = createFakeCtx({ text: '/edit Buy milk' });
    const { calls, enter } = createEnterSpy();

    await editCommand(ctx, enter);

    expect(calls).toEqual([1]);
    expect(replies).toEqual([]);
  });

  it('tells the user to uncomplete a completed task before editing it', async () => {
    storage.seed({
      completed: [createTask({ name: 'Buy milk', completed: true })],
    });
    const { ctx, replies } = createFakeCtx({ text: '/edit Buy milk' });
    const { calls, enter } = createEnterSpy();

    await editCommand(ctx, enter);

    expect(replies).toEqual([
      {
        text: '⚠️ Task is completed. Please uncomplete it first to edit.',
        options: undefined,
      },
    ]);
    expect(calls).toEqual([]);
  });

  it('says the task was not found when no task has that name', async () => {
    storage.seed({ uncompleted: [createTask({ name: 'Walk dog' })] });
    const { ctx, replies } = createFakeCtx({ text: '/edit Buy milk' });
    const { calls, enter } = createEnterSpy();

    await editCommand(ctx, enter);

    expect(replies).toEqual([
      { text: TASK_NOT_FOUND_MESSAGE, options: undefined },
    ]);
    expect(calls).toEqual([]);
  });

  it('replies with an error message when storage fails for a named task', async () => {
    storage.failWith(new Error('storage down'));
    const { ctx, replies } = createFakeCtx({ text: '/edit Buy milk' });
    const { enter } = createEnterSpy();

    await editCommand(ctx, enter);

    expect(replies).toEqual([
      {
        text: '❌ Error initiating edit. Please try again.',
        options: undefined,
      },
    ]);
  });

  it('replies with an error message when storage fails and no task name is given', async () => {
    storage.failWith(new Error('storage down'));
    const { ctx, replies } = createFakeCtx({ text: '/edit' });
    const { enter, calls } = createEnterSpy();

    await editCommand(ctx, enter);

    expect(replies).toEqual([
      {
        text: '❌ Error initiating edit. Please try again.',
        options: undefined,
      },
    ]);
    expect(calls).toEqual([]);
  });
});

describe('createEditCommand', () => {
  it('queries for the user who sent the message when a name is given', async () => {
    const { service, queries } = createRecordingTaskService({
      uncompleted: [createTask({ name: 'Buy milk' })],
    });
    const { ctx } = createFakeCtx({ text: '/edit Buy milk', userId: 42 });
    const { enter } = createEnterSpy();

    await createEditCommand({ tasks: service })(ctx, enter);

    expect(queries).toEqual([42]);
  });

  it('queries for the user who sent the message when no name is given', async () => {
    const { service, queries } = createRecordingTaskService({
      uncompleted: [createTask({ name: 'Buy milk' })],
    });
    const { ctx } = createFakeCtx({ text: '/edit', userId: 42 });
    const { enter } = createEnterSpy();

    await createEditCommand({ tasks: service })(ctx, enter);

    expect(queries).toEqual([42]);
  });
});
