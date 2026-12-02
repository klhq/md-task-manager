import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import {
  createFakeCtx,
  createTask,
  installFakeStorage,
  restoreStorageFactory,
} from './testUtils/fakes.js';

const storage = await installFakeStorage();
const { tasks, undo } = await import('./container.js');
const { createUndoCommand } = await import('./commands/undo.js');

beforeEach(() => storage.reset());
afterAll(() => restoreStorageFactory());

const names = (list: { name: string }[]) => list.map((t) => t.name);

describe('OSS composition root', () => {
  it('keeps the state before a save, so the change can be undone', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Before' })],
      metadata: { timezone: 'UTC' },
    });
    const { taskData, metadata } = await tasks.query(1);
    taskData.uncompleted = [createTask({ name: 'After' })];

    await tasks.save(1, taskData, metadata);

    const snapshot = await undo.get(1);
    expect(names(snapshot!.taskData.uncompleted)).toEqual(['Before']);
    expect(storage.saves).toHaveLength(1);
    expect(names(storage.saves[0].taskData.uncompleted)).toEqual(['After']);
  });

  it('shares the undo store with the /undo command, so a change made through tasks is undone', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Before' })],
      metadata: { timezone: 'UTC' },
    });
    const { taskData, metadata } = await tasks.query(1);
    taskData.uncompleted = [createTask({ name: 'After' })];
    await tasks.save(1, taskData, metadata);

    const { ctx, replies } = createFakeCtx({ text: '/undo' });
    await createUndoCommand({ tasks, undo })(ctx);

    expect(replies).toEqual([
      { text: '✅ Last action undone.', options: undefined },
    ]);
    const restored = storage.saves[storage.saves.length - 1];
    expect(names(restored.taskData.uncompleted)).toEqual(['Before']);
  });
});
