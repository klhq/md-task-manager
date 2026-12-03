import {
  afterEach,
  describe,
  expect,
  it,
  setSystemTime,
  spyOn,
} from 'bun:test';

import logger from '../../core/logger.js';
import type { Metadata, Task, TaskData } from '../../core/types.js';
import { validateTask } from '../../utils/validators.js';
import { activeTags, assertSavable, stampMetadata } from './saveRules.js';

const task = (overrides: Partial<Task> = {}): Task => ({
  name: 'Write report',
  completed: false,
  tags: [],
  ...overrides,
});

const data = (uncompleted: Task[], completed: Task[] = []): TaskData => ({
  uncompleted,
  completed,
});

afterEach(() => setSystemTime());

describe('activeTags', () => {
  it('returns the distinct tags of the open tasks, sorted', () => {
    const tasks = data([
      task({ tags: ['work', 'home'] }),
      task({ tags: ['home', 'alpha'] }),
    ]);

    expect(activeTags(tasks)).toEqual(['alpha', 'home', 'work']);
  });

  it('ignores the tags of completed tasks', () => {
    const tasks = data(
      [task({ tags: ['open'] })],
      [task({ completed: true, tags: ['done'] })],
    );

    expect(activeTags(tasks)).toEqual(['open']);
  });

  it('skips a task that has no tags', () => {
    const noTags = { name: 'x', completed: false } as Task;

    expect(activeTags(data([noTags, task({ tags: ['a'] })]))).toEqual(['a']);
  });

  it('returns an empty list for an empty task list', () => {
    expect(activeTags(data([]))).toEqual([]);
  });
});

describe('assertSavable', () => {
  const metadata = () => ({ timezone: 'UTC' });

  it('passes valid tasks', () => {
    expect(() =>
      assertSavable(data([task(), task({ name: 'Other' })]), metadata()),
    ).not.toThrow();
  });

  it('refuses one invalid task and says how many', () => {
    const tasks = data([task(), task({ date: 'not-a-date' })]);

    expect(() => assertSavable(tasks, metadata())).toThrow(
      'Cannot save tasks: 1 tasks are invalid. Check logs for details.',
    );
  });

  it('counts every invalid task', () => {
    const tasks = data([
      task({ date: 'bad' }),
      task({ time: 'bad' }),
      task({ duration: 'bad' }),
    ]);

    expect(() => assertSavable(tasks, metadata())).toThrow(
      'Cannot save tasks: 3 tasks are invalid.',
    );
  });

  it('logs each invalid task with its index, its errors, the op and the user', () => {
    const spy = spyOn(logger, 'errorWithContext').mockImplementation(() => {});
    const bad = task({ date: 'not-a-date' });
    const tasks = data([task(), bad]);

    expect(() =>
      assertSavable(tasks, metadata(), { op: 'VALIDATE_TASKS_DB', userId: 42 }),
    ).toThrow();

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith({
      op: 'VALIDATE_TASKS_DB',
      userId: 42,
      message: `Task at index 1 is invalid: ${validateTask(bad).errors.join(', ')}`,
    });
    spy.mockRestore();
  });

  it('logs with no op or user when none is given', () => {
    const spy = spyOn(logger, 'errorWithContext').mockImplementation(() => {});

    expect(() =>
      assertSavable(data([task({ date: 'bad' })]), metadata()),
    ).toThrow();

    expect(spy.mock.calls[0][0]).not.toHaveProperty('userId');
    expect(spy.mock.calls[0][0]).not.toHaveProperty('op');
    spy.mockRestore();
  });

  it('refuses an empty timezone', () => {
    expect(() => assertSavable(data([task()]), {})).toThrow(
      'User timezone is not set in metadata.',
    );
    expect(() => assertSavable(data([task()]), { timezone: '' })).toThrow(
      'User timezone is not set in metadata.',
    );
  });

  it('reports invalid tasks before a missing timezone', () => {
    expect(() => assertSavable(data([task({ date: 'bad' })]), {})).toThrow(
      'Cannot save tasks',
    );
  });

  it('does not check completed tasks', () => {
    const tasks = data([], [task({ completed: true, date: 'bad' })]);

    expect(() => assertSavable(tasks, metadata())).not.toThrow();
  });

  it('leaves the metadata as it was', () => {
    const meta = { timezone: 'UTC', tags: ['keep'] };

    assertSavable(data([task({ tags: ['other'] })]), meta);

    expect(meta).toEqual({ timezone: 'UTC', tags: ['keep'] });
  });
});

describe('stampMetadata', () => {
  it('sets the sorted tags of the open tasks and the given time', () => {
    const meta: Metadata = { timezone: 'UTC' };
    const now = new Date('2026-12-04T10:20:30.000Z');

    stampMetadata(data([task({ tags: ['b', 'a'] })]), meta, now);

    expect(meta).toEqual({
      timezone: 'UTC',
      tags: ['a', 'b'],
      last_synced: '2026-12-04T10:20:30.000Z',
    });
  });

  it('uses the current time when none is given', () => {
    setSystemTime(new Date('2026-06-01T00:00:00.000Z'));
    const meta: { last_synced?: string } = {};

    stampMetadata(data([]), meta);

    expect(meta.last_synced).toBe('2026-06-01T00:00:00.000Z');
  });

  it('replaces the tags it found before', () => {
    const meta = { tags: ['stale'] };

    stampMetadata(data([task({ tags: ['fresh'] })]), meta);

    expect(meta.tags).toEqual(['fresh']);
  });
});
