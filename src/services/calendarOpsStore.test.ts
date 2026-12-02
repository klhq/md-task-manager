import { describe, expect, it } from 'bun:test';
import type { CalendarOpSession } from '../core/types.js';
import { createInMemoryCalendarOpsStore } from './calendarOpsStore.js';

const addOp: CalendarOpSession = { type: 'add', taskName: 'Standup' };
const removeOp: CalendarOpSession = {
  type: 'remove',
  taskName: 'Gym',
  calendarEventId: 'evt-1',
};

describe('createInMemoryCalendarOpsStore', () => {
  it('returns the operations that were set for a user', async () => {
    const store = createInMemoryCalendarOpsStore();

    await store.set(1, [addOp, removeOp]);

    expect(await store.get(1)).toEqual([addOp, removeOp]);
  });

  it('returns undefined for a user with nothing pending', async () => {
    const store = createInMemoryCalendarOpsStore();

    expect(await store.get(1)).toBeUndefined();
  });

  it('replaces earlier operations when set again', async () => {
    const store = createInMemoryCalendarOpsStore();

    await store.set(1, [addOp]);
    await store.set(1, [removeOp]);

    expect(await store.get(1)).toEqual([removeOp]);
  });

  it('keeps each user separate', async () => {
    const store = createInMemoryCalendarOpsStore();

    await store.set(1, [addOp]);
    await store.set(2, [removeOp]);

    expect(await store.get(1)).toEqual([addOp]);
    expect(await store.get(2)).toEqual([removeOp]);
  });

  it('forgets the operations of a user who clears them, and only that user', async () => {
    const store = createInMemoryCalendarOpsStore();
    await store.set(1, [addOp]);
    await store.set(2, [removeOp]);

    await store.clear(1);

    expect(await store.get(1)).toBeUndefined();
    expect(await store.get(2)).toEqual([removeOp]);
  });

  it('gives every store its own state', async () => {
    const a = createInMemoryCalendarOpsStore();
    const b = createInMemoryCalendarOpsStore();

    await a.set(1, [addOp]);

    expect(await b.get(1)).toBeUndefined();
  });
});
