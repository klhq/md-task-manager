import { afterEach, describe, expect, it, setSystemTime } from 'bun:test';
import type { UndoSnapshot } from './undoStore.js';
import { createInMemoryUndoStore } from './undoStore.js';

const snapshot = (name: string): UndoSnapshot => ({
  metadata: { timezone: 'UTC' },
  taskData: {
    uncompleted: [{ name, completed: false, tags: [] }],
    completed: [],
  },
});

const START = new Date('2026-06-16T12:00:00Z');
const after = (seconds: number) => new Date(START.getTime() + seconds * 1000);

afterEach(() => setSystemTime());

describe('createInMemoryUndoStore', () => {
  it('returns the snapshot that was set for a user', async () => {
    const store = createInMemoryUndoStore();

    await store.set(1, snapshot('A'));

    expect(await store.get(1)).toEqual(snapshot('A'));
  });

  it('returns undefined for a user with no snapshot', async () => {
    const store = createInMemoryUndoStore();

    expect(await store.get(1)).toBeUndefined();
  });

  it('replaces the earlier snapshot, so undo stays single level', async () => {
    const store = createInMemoryUndoStore();

    await store.set(1, snapshot('A'));
    await store.set(1, snapshot('B'));

    expect(await store.get(1)).toEqual(snapshot('B'));
  });

  it('keeps each user separate', async () => {
    const store = createInMemoryUndoStore();

    await store.set(1, snapshot('A'));
    await store.set(2, snapshot('B'));

    expect(await store.get(1)).toEqual(snapshot('A'));
    expect(await store.get(2)).toEqual(snapshot('B'));
  });

  it('forgets the snapshot of the user who clears it, and only that user', async () => {
    const store = createInMemoryUndoStore();
    await store.set(1, snapshot('A'));
    await store.set(2, snapshot('B'));

    await store.clear(2);

    expect(await store.get(1)).toEqual(snapshot('A'));
    expect(await store.get(2)).toBeUndefined();
  });

  it('is not changed by later edits to the object that was stored', async () => {
    const store = createInMemoryUndoStore();
    const original = snapshot('A');
    await store.set(1, original);

    original.taskData.uncompleted[0].name = 'Changed';

    expect((await store.get(1))?.taskData.uncompleted[0].name).toBe('A');
  });

  it('does not let a caller change the stored snapshot through what it read', async () => {
    const store = createInMemoryUndoStore();
    await store.set(1, snapshot('A'));

    const read = await store.get(1);
    read!.taskData.uncompleted[0].name = 'Changed';

    expect((await store.get(1))?.taskData.uncompleted[0].name).toBe('A');
  });

  it('keeps a snapshot for 300 seconds', async () => {
    const store = createInMemoryUndoStore();
    setSystemTime(START);
    await store.set(1, snapshot('A'));

    setSystemTime(after(299));

    expect(await store.get(1)).toEqual(snapshot('A'));
  });

  it('drops a snapshot once 300 seconds have passed', async () => {
    const store = createInMemoryUndoStore();
    setSystemTime(START);
    await store.set(1, snapshot('A'));

    setSystemTime(after(300));

    expect(await store.get(1)).toBeUndefined();
  });

  it('starts the 300 seconds again when a new snapshot replaces the old one', async () => {
    const store = createInMemoryUndoStore();
    setSystemTime(START);
    await store.set(1, snapshot('A'));
    setSystemTime(after(200));
    await store.set(1, snapshot('B'));

    setSystemTime(after(450));

    expect(await store.get(1)).toEqual(snapshot('B'));
  });

  it('expires each user on their own clock', async () => {
    const store = createInMemoryUndoStore();
    setSystemTime(START);
    await store.set(1, snapshot('A'));
    setSystemTime(after(200));
    await store.set(2, snapshot('B'));

    setSystemTime(after(350));

    expect(await store.get(1)).toBeUndefined();
    expect(await store.get(2)).toEqual(snapshot('B'));
  });

  it('uses the time to live it is given', async () => {
    const store = createInMemoryUndoStore({ ttlSeconds: 10 });
    setSystemTime(START);
    await store.set(1, snapshot('A'));

    setSystemTime(after(10));

    expect(await store.get(1)).toBeUndefined();
  });
});
