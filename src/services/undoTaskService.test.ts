import { describe, expect, it } from 'bun:test';
import type { Metadata, TaskData } from '../core/types.js';
import { createTask } from '../testUtils/fakes.js';
import type { TaskService } from './taskService.js';
import type { UndoSnapshot, UndoStore } from './undoStore.js';
import { createUndoTaskService } from './undoTaskService.js';

const state = (name: string): UndoSnapshot => ({
  metadata: { timezone: 'UTC' },
  taskData: { uncompleted: [createTask({ name })], completed: [] },
});

/**
 * Inner TaskService that returns a fixed state and records every call in
 * order, together with the options a save was given.
 */
const createInner = (
  current: UndoSnapshot | Error | ((userId: number) => UndoSnapshot) = state(
    'Before',
  ),
) => {
  const events: string[] = [];
  const saves: Array<{
    userId: number;
    taskData: TaskData;
    metadata: Metadata;
    options: unknown;
  }> = [];
  let saveResult = true;
  const service: TaskService = {
    query: async (userId) => {
      events.push(`query:${userId}`);
      if (current instanceof Error) throw current;
      if (typeof current === 'function')
        return structuredClone(current(userId));
      return structuredClone(current);
    },
    save: async (userId, taskData, metadata, options) => {
      events.push(`save:${userId}`);
      saves.push({ userId, taskData, metadata, options });
      return saveResult;
    },
  };
  return {
    service,
    events,
    saves,
    rejectSaves: () => {
      saveResult = false;
    },
  };
};

const createRecordingStore = () => {
  const events: string[] = [];
  const data = new Map<number, UndoSnapshot>();
  let failSet = false;
  const store: UndoStore = {
    set: async (userId, snapshot) => {
      events.push(`set:${userId}`);
      if (failSet) throw new Error('store down');
      data.set(userId, snapshot);
    },
    get: async (userId) => data.get(userId),
    clear: async (userId) => {
      events.push(`clear:${userId}`);
      data.delete(userId);
    },
  };
  return {
    store,
    events,
    data,
    failSets: () => {
      failSet = true;
    },
  };
};

const after = state('After');

describe('createUndoTaskService query', () => {
  it('returns what the inner service returns for that user and stores nothing', async () => {
    const inner = createInner(state('Mine'));
    const { store, data } = createRecordingStore();

    const result = await createUndoTaskService(inner.service, store).query(7);

    expect(result).toEqual(state('Mine'));
    expect(inner.events).toEqual(['query:7']);
    expect(data.size).toBe(0);
  });
});

describe('createUndoTaskService save', () => {
  it('keeps the state before the save, for the user who saves', async () => {
    const inner = createInner(state('Before'));
    const { store, data } = createRecordingStore();

    await createUndoTaskService(inner.service, store).save(
      42,
      after.taskData,
      after.metadata,
    );

    expect(data.get(42)).toEqual(state('Before'));
    expect(data.size).toBe(1);
  });

  it('keeps the state of the user who saves, not that of another user', async () => {
    const inner = createInner((userId) => state(`Tasks of ${userId}`));
    const { store, data } = createRecordingStore();

    await createUndoTaskService(inner.service, store).save(
      2,
      after.taskData,
      after.metadata,
    );

    expect(data.get(2)).toEqual(state('Tasks of 2'));
    expect(data.has(1)).toBe(false);
  });

  it('reads and stores the snapshot before the inner save runs', async () => {
    const inner = createInner();
    const { store, events } = createRecordingStore();
    const order: string[] = [];
    const tracedStore: UndoStore = {
      ...store,
      set: async (userId, snapshot) => {
        order.push(`snapshot:${userId}`);
        await store.set(userId, snapshot);
      },
    };
    const traced: TaskService = {
      query: async (userId) => {
        order.push(`query:${userId}`);
        return inner.service.query(userId);
      },
      save: async (userId, taskData, metadata, options) => {
        order.push(`save:${userId}`);
        return inner.service.save(userId, taskData, metadata, options);
      },
    };

    await createUndoTaskService(traced, tracedStore).save(
      1,
      after.taskData,
      after.metadata,
    );

    expect(order).toEqual(['query:1', 'snapshot:1', 'save:1']);
    expect(events).toEqual(['set:1']);
  });

  it('passes the new tasks, the metadata and the user on to the inner save', async () => {
    const inner = createInner();
    const { store } = createRecordingStore();

    await createUndoTaskService(inner.service, store).save(
      42,
      after.taskData,
      after.metadata,
    );

    expect(inner.saves).toHaveLength(1);
    expect(inner.saves[0].userId).toBe(42);
    expect(inner.saves[0].taskData).toEqual(after.taskData);
    expect(inner.saves[0].metadata).toEqual(after.metadata);
  });

  it('returns what the inner save returns', async () => {
    const inner = createInner();
    inner.rejectSaves();
    const { store } = createRecordingStore();

    const ok = await createUndoTaskService(inner.service, store).save(
      1,
      after.taskData,
      after.metadata,
    );

    expect(ok).toBe(false);
  });

  it('stores nothing and reads nothing when the save is an undo itself', async () => {
    const inner = createInner();
    const { store, data, events } = createRecordingStore();

    await createUndoTaskService(inner.service, store).save(
      1,
      after.taskData,
      after.metadata,
      { skipUndo: true },
    );

    expect(data.size).toBe(0);
    expect(events).toEqual([]);
    expect(inner.events).toEqual(['save:1']);
  });

  it('hands the options on to the inner save', async () => {
    const inner = createInner();
    const { store } = createRecordingStore();

    await createUndoTaskService(inner.service, store).save(
      1,
      after.taskData,
      after.metadata,
      { skipUndo: true },
    );

    expect(inner.saves[0].options).toEqual({ skipUndo: true });
  });

  it('still saves, and stores nothing, when the current state cannot be read', async () => {
    const inner = createInner(new Error('read failed'));
    const { store, data } = createRecordingStore();

    const ok = await createUndoTaskService(inner.service, store).save(
      1,
      after.taskData,
      after.metadata,
    );

    expect(ok).toBe(true);
    expect(inner.saves).toHaveLength(1);
    expect(data.size).toBe(0);
  });

  it('still saves when the snapshot cannot be stored', async () => {
    const inner = createInner();
    const recording = createRecordingStore();
    recording.failSets();

    const ok = await createUndoTaskService(inner.service, recording.store).save(
      1,
      after.taskData,
      after.metadata,
    );

    expect(ok).toBe(true);
    expect(inner.saves).toHaveLength(1);
  });

  it('replaces the earlier snapshot of the same user on every save', async () => {
    const first = createInner(state('First'));
    const { store, data } = createRecordingStore();
    const service = createUndoTaskService(first.service, store);
    await service.save(1, after.taskData, after.metadata);

    const second = createInner(state('Second'));
    await createUndoTaskService(second.service, store).save(
      1,
      after.taskData,
      after.metadata,
    );

    expect(data.get(1)).toEqual(state('Second'));
  });
});
