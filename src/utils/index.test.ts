import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';

import type { Task } from '../core/types.js';
import { getTasksByDay, markTaskCompleted } from './index.js';

// The user's local date differs from the UTC date at both instants, so the
// assertions only pass when the date is converted to the user's time zone.
// 2026-06-16T20:00Z is 2026-06-17 04:00 in Asia/Taipei (UTC+8).
const TAIPEI_NEXT_DAY = new Date('2026-06-16T20:00:00Z');
// 2026-06-17T03:00Z is 2026-06-16 20:00 in America/Los_Angeles (UTC-7).
const LOS_ANGELES_PREVIOUS_DAY = new Date('2026-06-17T03:00:00Z');

afterEach(() => setSystemTime());

describe('getTasksByDay uses the user time zone', () => {
  const tasks: Task[] = [
    { name: 'June 16', completed: false, tags: [], date: '2026-06-16' },
    { name: 'June 17', completed: false, tags: [], date: '2026-06-17' },
  ];

  test('Asia/Taipei is already on the next UTC day', () => {
    setSystemTime(TAIPEI_NEXT_DAY);
    const result = getTasksByDay(tasks, new Date(), 'Asia/Taipei');
    expect(result.map((t) => t.name)).toEqual(['June 17']);
  });

  test('America/Los_Angeles is still on the previous UTC day', () => {
    setSystemTime(LOS_ANGELES_PREVIOUS_DAY);
    const result = getTasksByDay(tasks, new Date(), 'America/Los_Angeles');
    expect(result.map((t) => t.name)).toEqual(['June 16']);
  });
});

describe('markTaskCompleted logs the time in the user time zone', () => {
  test('Asia/Taipei', () => {
    setSystemTime(TAIPEI_NEXT_DAY);
    const task: Task = { name: 'Test', completed: false, tags: [] };
    markTaskCompleted(task, 'Asia/Taipei');
    expect(task.log).toBe('Completed 2026-06-17 04:00:00 (Asia/Taipei)');
  });

  test('America/Los_Angeles', () => {
    setSystemTime(LOS_ANGELES_PREVIOUS_DAY);
    const task: Task = { name: 'Test', completed: false, tags: [] };
    markTaskCompleted(task, 'America/Los_Angeles');
    expect(task.log).toBe(
      'Completed 2026-06-16 20:00:00 (America/Los_Angeles)',
    );
  });

  test('does not throw when the time zone is undefined', () => {
    setSystemTime(TAIPEI_NEXT_DAY);
    const task: Task = { name: 'Test', completed: false, tags: [] };
    markTaskCompleted(task);
    expect(task.completed).toBe(true);
    expect(task.log).toMatch(
      /^Completed \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \(undefined\)$/,
    );
  });
});
