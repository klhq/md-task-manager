import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import {
  createTask,
  installFakeStorage,
  restoreStorageFactory,
} from '../testUtils/fakes.js';

const storage = await installFakeStorage();
const { createSingleUserTaskService } = await import('./taskService.js');

beforeEach(() => storage.reset());
afterAll(() => restoreStorageFactory());

describe('createSingleUserTaskService', () => {
  it('returns the stored tasks and metadata', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Pending' })],
      completed: [createTask({ name: 'Finished', completed: true })],
      metadata: { timezone: 'UTC' },
    });
    const tasks = createSingleUserTaskService();

    const result = await tasks.query(1);

    expect(result.taskData.uncompleted.map((t) => t.name)).toEqual(['Pending']);
    expect(result.taskData.completed.map((t) => t.name)).toEqual(['Finished']);
    expect(result.metadata).toEqual({ timezone: 'UTC' });
  });

  it('returns the same data for any userId', async () => {
    storage.seed({ uncompleted: [createTask({ name: 'Shared' })] });
    const tasks = createSingleUserTaskService();

    const forUserOne = await tasks.query(1);
    const forUserTwo = await tasks.query(2);

    expect(forUserTwo).toEqual(forUserOne);
  });

  it('writes tasks and metadata to the storage provider and reports success', async () => {
    const tasks = createSingleUserTaskService();
    const taskData = {
      uncompleted: [createTask({ name: 'New' })],
      completed: [],
    };

    const saved = await tasks.save(7, taskData, { timezone: 'UTC' });

    expect(saved).toBe(true);
    expect(storage.saves).toEqual([
      { taskData, metadata: { timezone: 'UTC' } },
    ]);
  });

  it('stores data written under one userId for readers using another', async () => {
    const tasks = createSingleUserTaskService();

    await tasks.save(
      1,
      { uncompleted: [createTask({ name: 'Written by 1' })], completed: [] },
      {},
    );
    const result = await tasks.query(2);

    expect(result.taskData.uncompleted.map((t) => t.name)).toEqual([
      'Written by 1',
    ]);
  });
});
