import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import {
  createTask,
  installFakeStorage,
  restoreStorageFactory,
} from '../testUtils/fakes.js';
import type { TaskStore } from './storage/types.js';

const storage = await installFakeStorage();
const { createSingleUserTaskService, createStoreTaskService } = await import(
  './taskService.js'
);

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

/** A store that records what it was asked and answers with canned data. */
const recordingStore = (name: string, calls: string[]): TaskStore => ({
  queryTasks: async () => {
    calls.push(`${name}:query`);
    return {
      metadata: { timezone: name },
      taskData: { uncompleted: [createTask({ name })], completed: [] },
    };
  },
  saveTasks: async (_tasks, metadata) => {
    calls.push(`${name}:save:${metadata.timezone}`);
    return name !== 'refusing';
  },
  initTasks: async () => undefined,
});

describe('createStoreTaskService', () => {
  it('asks the resolver for the user and reads from the store it returns', async () => {
    const calls: string[] = [];
    const asked: number[] = [];
    const tasks = createStoreTaskService(async (userId) => {
      asked.push(userId);
      return recordingStore('one', calls);
    });

    const result = await tasks.query(5);

    expect(asked).toEqual([5]);
    expect(calls).toEqual(['one:query']);
    expect(result.taskData.uncompleted.map((t) => t.name)).toEqual(['one']);
    expect(result.metadata).toEqual({ timezone: 'one' });
  });

  it('saves to the store of the user it is given and not to another', async () => {
    const calls: string[] = [];
    const stores = new Map([
      [1, recordingStore('first', calls)],
      [2, recordingStore('second', calls)],
    ]);
    const tasks = createStoreTaskService(async (userId) => {
      const store = stores.get(userId);
      if (!store) throw new Error('no store');
      return store;
    });

    const saved = await tasks.save(
      2,
      { uncompleted: [], completed: [] },
      { timezone: 'UTC' },
    );

    expect(saved).toBe(true);
    expect(calls).toEqual(['second:save:UTC']);
  });

  it('returns false when the store reports that the save failed', async () => {
    const calls: string[] = [];
    const tasks = createStoreTaskService(async () =>
      recordingStore('refusing', calls),
    );

    const saved = await tasks.save(
      1,
      { uncompleted: [], completed: [] },
      { timezone: 'UTC' },
    );

    expect(saved).toBe(false);
  });

  it('fails with the resolver error and calls no store', async () => {
    const calls: string[] = [];
    const tasks = createStoreTaskService(async () => {
      throw new Error('No storage configured');
    });

    await expect(tasks.query(1)).rejects.toThrow('No storage configured');
    await expect(
      tasks.save(1, { uncompleted: [], completed: [] }, {}),
    ).rejects.toThrow('No storage configured');
    expect(calls).toEqual([]);
  });

  it('fails with the error of a store that throws', async () => {
    const broken: TaskStore = {
      queryTasks: async () => {
        throw new Error('read failed');
      },
      saveTasks: async () => {
        throw new Error('write failed');
      },
      initTasks: async () => undefined,
    };
    const tasks = createStoreTaskService(async () => broken);

    await expect(tasks.query(1)).rejects.toThrow('read failed');
    await expect(
      tasks.save(1, { uncompleted: [], completed: [] }, {}),
    ).rejects.toThrow('write failed');
  });
});
