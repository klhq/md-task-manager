import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import type { TaskService } from '../services/taskService.js';
import type { UndoSnapshot, UndoStore } from '../services/undoStore.js';
import {
  createFakeCtx,
  createRecordingTaskService,
  createTask,
  installFakeStorage,
  restoreStorageFactory,
} from '../testUtils/fakes.js';

const storage = await installFakeStorage();
const { createUndoCommand } = await import('./undo.js');
const { createClearCompletedCommand } = await import('./clearCompleted.js');
const { createSingleUserTaskService } = await import(
  '../services/taskService.js'
);
const { createInMemoryUndoStore } = await import('../services/undoStore.js');
const { createUndoTaskService } = await import(
  '../services/undoTaskService.js'
);

const UNDONE = { text: '✅ Last action undone.', options: undefined };
const NOTHING = { text: '🔄 Nothing to undo.', options: undefined };
const FAILED = {
  text: '❌ Failed to undo. Please try again.',
  options: undefined,
};

/** The whole stack: commands, undo decorator, store, single-user service, storage. */
const createStack = () => {
  const undo = createInMemoryUndoStore();
  const tasks = createUndoTaskService(createSingleUserTaskService(), undo);
  return {
    undo,
    clearCompleted: createClearCompletedCommand({ tasks }),
    undoCommand: createUndoCommand({ tasks, undo }),
  };
};

const seedFinishedAndPending = () =>
  storage.seed({
    uncompleted: [createTask({ name: 'Pending' })],
    completed: [createTask({ name: 'Finished', completed: true })],
    metadata: { timezone: 'UTC' },
  });

const snapshotOf = (name: string): UndoSnapshot => ({
  metadata: { timezone: 'UTC' },
  taskData: { uncompleted: [createTask({ name })], completed: [] },
});

const lastSave = () => storage.saves[storage.saves.length - 1];

beforeEach(() => storage.reset());
afterAll(() => restoreStorageFactory());

describe('/undo', () => {
  it('puts the tasks back as they were before the last change and confirms', async () => {
    seedFinishedAndPending();
    const { clearCompleted, undoCommand } = createStack();
    await clearCompleted(createFakeCtx({ text: '/clearcompleted' }).ctx);
    expect(lastSave().taskData.completed).toEqual([]);

    const { ctx, replies } = createFakeCtx({ text: '/undo' });
    await undoCommand(ctx);

    const restored = lastSave();
    expect(restored.taskData.completed.map((t) => t.name)).toEqual([
      'Finished',
    ]);
    expect(restored.taskData.uncompleted.map((t) => t.name)).toEqual([
      'Pending',
    ]);
    expect(restored.metadata).toEqual({ timezone: 'UTC' });
    expect(replies).toEqual([UNDONE]);
  });

  it('says there is nothing to undo when nothing was changed, and saves nothing', async () => {
    seedFinishedAndPending();
    const { undoCommand } = createStack();
    const { ctx, replies } = createFakeCtx({ text: '/undo' });

    await undoCommand(ctx);

    expect(replies).toEqual([NOTHING]);
    expect(storage.saves).toHaveLength(0);
  });

  it('undoes one step only: a second /undo has nothing to undo', async () => {
    seedFinishedAndPending();
    const { clearCompleted, undoCommand } = createStack();
    await clearCompleted(createFakeCtx({ text: '/clearcompleted' }).ctx);
    await undoCommand(createFakeCtx({ text: '/undo' }).ctx);
    const savesAfterFirstUndo = storage.saves.length;

    const { ctx, replies } = createFakeCtx({ text: '/undo' });
    await undoCommand(ctx);

    expect(replies).toEqual([NOTHING]);
    expect(storage.saves).toHaveLength(savesAfterFirstUndo);
  });

  it('saves the restored tasks without recording a snapshot of its own', async () => {
    const { service, saves } = createRecordingTaskService();
    const undo: UndoStore = createInMemoryUndoStore();
    await undo.set(1, snapshotOf('Before'));
    const { ctx } = createFakeCtx({ text: '/undo' });

    await createUndoCommand({ tasks: service, undo })(ctx);

    expect(saves).toHaveLength(1);
    expect(saves[0].options).toEqual({ skipUndo: true });
  });

  it('restores the snapshot of the sender, for the sender', async () => {
    const { service, saves } = createRecordingTaskService();
    const undo = createInMemoryUndoStore();
    await undo.set(1, snapshotOf('Tasks of 1'));
    await undo.set(2, snapshotOf('Tasks of 2'));
    const { ctx } = createFakeCtx({ text: '/undo', userId: 2 });

    await createUndoCommand({ tasks: service, undo })(ctx);

    expect(saves).toHaveLength(1);
    expect(saves[0].userId).toBe(2);
    expect(saves[0].taskData.uncompleted.map((t) => t.name)).toEqual([
      'Tasks of 2',
    ]);
  });

  it('drops the snapshot of the sender after the restore and keeps the others', async () => {
    const { service } = createRecordingTaskService();
    const undo = createInMemoryUndoStore();
    await undo.set(1, snapshotOf('Tasks of 1'));
    await undo.set(2, snapshotOf('Tasks of 2'));
    const { ctx } = createFakeCtx({ text: '/undo', userId: 2 });

    await createUndoCommand({ tasks: service, undo })(ctx);

    expect(await undo.get(2)).toBeUndefined();
    expect(await undo.get(1)).toEqual(snapshotOf('Tasks of 1'));
  });

  it('leaves the snapshot of another user alone, so that user can still undo', async () => {
    seedFinishedAndPending();
    const { clearCompleted, undoCommand } = createStack();
    await clearCompleted(createFakeCtx({ text: '/clearcompleted' }).ctx);

    const other = createFakeCtx({ text: '/undo', userId: 2 });
    await undoCommand(other.ctx);
    const owner = createFakeCtx({ text: '/undo', userId: 1 });
    await undoCommand(owner.ctx);

    expect(other.replies).toEqual([NOTHING]);
    expect(owner.replies).toEqual([UNDONE]);
  });

  it('keeps the snapshot and tells the user when the restore is not saved', async () => {
    const undo = createInMemoryUndoStore();
    await undo.set(1, snapshotOf('Before'));
    let accept = false;
    const tasks: TaskService = {
      query: async () => snapshotOf('Now'),
      save: async () => accept,
    };
    const undoCommand = createUndoCommand({ tasks, undo });

    const first = createFakeCtx({ text: '/undo' });
    await undoCommand(first.ctx);
    accept = true;
    const retry = createFakeCtx({ text: '/undo' });
    await undoCommand(retry.ctx);

    expect(first.replies).toEqual([FAILED]);
    expect(retry.replies).toEqual([UNDONE]);
  });

  it('replies with the failure message when the store cannot be read', async () => {
    const { service, saves } = createRecordingTaskService();
    const undo: UndoStore = {
      set: async () => undefined,
      get: async () => {
        throw new Error('store down');
      },
      clear: async () => undefined,
    };
    const { ctx, replies } = createFakeCtx({ text: '/undo' });

    await createUndoCommand({ tasks: service, undo })(ctx);

    expect(replies).toEqual([FAILED]);
    expect(saves).toHaveLength(0);
  });

  it('replies with the failure message when saving the restore throws', async () => {
    const undo = createInMemoryUndoStore();
    await undo.set(1, snapshotOf('Before'));
    const tasks: TaskService = {
      query: async () => snapshotOf('Now'),
      save: async () => {
        throw new Error('storage down');
      },
    };
    const { ctx, replies } = createFakeCtx({ text: '/undo' });

    await createUndoCommand({ tasks, undo })(ctx);

    expect(replies).toEqual([FAILED]);
  });
});
