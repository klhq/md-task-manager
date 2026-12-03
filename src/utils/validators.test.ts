import { describe, expect, test } from 'bun:test';

import { Priority, type Task } from '../core/types.js';
import { validateTask } from './validators.js';

const makeTask = (overrides: Partial<Task> = {}): Task => ({
  name: 'Test task',
  completed: false,
  tags: [],
  ...overrides,
});

describe('validateTask', () => {
  test('valid minimal task', () => {
    const result = validateTask(makeTask());
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  test('valid full task', () => {
    const result = validateTask(
      makeTask({
        date: '2026-01-15',
        time: '10:30',
        duration: '1:30',
        priority: Priority.HIGH,
        tags: ['work', 'meeting'],
        description: 'A meeting',
        link: 'https://example.com',
      }),
    );
    expect(result.valid).toBe(true);
  });

  test('rejects empty name', () => {
    const result = validateTask(makeTask({ name: '' }));
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('name');
  });

  test('rejects invalid date format', () => {
    const result = validateTask(makeTask({ date: '15-01-2026' }));
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('date');
  });

  test('rejects invalid time format', () => {
    const result = validateTask(makeTask({ time: '25:00' }));
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('time');
  });

  test('accepts HH:MM time format', () => {
    const result = validateTask(makeTask({ time: '09:30' }));
    expect(result.valid).toBe(true);
  });

  test('rejects HH:MM:SS time format', () => {
    const result = validateTask(makeTask({ time: '09:30:00' }));
    expect(result.valid).toBe(false);
  });

  test('rejects invalid duration', () => {
    const result = validateTask(makeTask({ duration: 'abc' }));
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('duration');
  });

  test('accepts valid duration', () => {
    expect(validateTask(makeTask({ duration: '1:30' })).valid).toBe(true);
    expect(validateTask(makeTask({ duration: '0:45' })).valid).toBe(true);
    expect(validateTask(makeTask({ duration: '12:00' })).valid).toBe(true);
  });

  test('rejects invalid priority', () => {
    const result = validateTask(
      makeTask({ priority: 'critical' as Task['priority'] }),
    );
    expect(result.valid).toBe(false);
  });

  test('accepts valid priorities', () => {
    for (const p of [
      Priority.LOW,
      Priority.MEDIUM,
      Priority.HIGH,
      Priority.URGENT,
    ]) {
      expect(validateTask(makeTask({ priority: p })).valid).toBe(true);
    }
  });

  test('rejects invalid link', () => {
    const result = validateTask(makeTask({ link: 'not-a-url' }));
    expect(result.valid).toBe(false);
  });

  test('accepts valid link', () => {
    const result = validateTask(makeTask({ link: 'https://example.com' }));
    expect(result.valid).toBe(true);
  });

  test('rejects non-array tags', () => {
    const result = validateTask(
      makeTask({ tags: 'work' as unknown as string[] }),
    );
    expect(result.valid).toBe(false);
  });

  test('allows empty optional fields', () => {
    const result = validateTask(
      makeTask({ date: undefined, time: undefined, description: undefined }),
    );
    expect(result.valid).toBe(true);
  });
});

describe('validateTask messages', () => {
  test('a string value is quoted after a colon', () => {
    const result = validateTask(makeTask({ date: 'not-a-date' }));

    expect(result.errors[0]).toEndWith(': "not-a-date"');
  });

  test('a value that is not a string adds nothing to the message', () => {
    const result = validateTask(makeTask({ tags: 5 as unknown as string[] }));

    expect(result.valid).toBe(false);
    expect(result.errors[0]).not.toContain('5');
  });
});
