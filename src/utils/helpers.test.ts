import { describe, expect, test } from 'bun:test';

import type { Task } from '../core/types.js';
import {
  addMinutes,
  escapeMarkdownTable,
  escapeMarkdownV2,
  extractArg,
  findTaskIdxByName,
  findTimeConflictingTask,
  formatTaskListStr,
  formatTimeRange,
  getTasksByDay,
  parseDurationInMinutes,
  parseTags,
  parseUserText,
} from './index.js';

// --- extractArg ---

describe('extractArg', () => {
  test('extracts argument after command', () => {
    expect(extractArg('/add Buy milk', 'add')).toBe('Buy milk');
  });

  test('returns empty string when no argument', () => {
    expect(extractArg('/add', 'add')).toBe('');
  });

  test('trims whitespace', () => {
    expect(extractArg('/add   hello   ', 'add')).toBe('hello');
  });
});

// --- parseTags ---

describe('parseTags', () => {
  test('extracts hashtag-prefixed words', () => {
    expect(parseTags('#work #meeting')).toEqual(['work', 'meeting']);
  });

  test('handles mixed text and tags', () => {
    expect(parseTags('hello #work world #fun')).toEqual(['work', 'fun']);
  });

  test('lowercases tags', () => {
    expect(parseTags('#Work #MEETING')).toEqual(['work', 'meeting']);
  });

  test('deduplicates', () => {
    expect(parseTags('#work #work')).toEqual(['work']);
  });

  test('returns empty for no input', () => {
    expect(parseTags(undefined)).toEqual([]);
    expect(parseTags('')).toEqual([]);
  });

  test('handles adjacent tags without spaces', () => {
    expect(parseTags('#tag1#tag2')).toEqual(['tag1', 'tag2']);
  });
});

// --- parseUserText ---

describe('parseUserText', () => {
  test('separates tags from text', () => {
    const result = parseUserText('Buy milk #shopping tomorrow');
    expect(result.text).toBe('Buy milk tomorrow');
    expect(result.tags).toEqual(['shopping']);
  });

  test('handles text without tags', () => {
    const result = parseUserText('Buy milk tomorrow');
    expect(result.text).toBe('Buy milk tomorrow');
    expect(result.tags).toEqual([]);
  });

  test('handles only tags', () => {
    const result = parseUserText('#work #meeting');
    expect(result.text).toBe('');
    expect(result.tags).toEqual(['work', 'meeting']);
  });
});

// --- escapeMarkdownV2 ---

describe('escapeMarkdownV2', () => {
  test('escapes special characters', () => {
    expect(escapeMarkdownV2('hello_world')).toBe('hello\\_world');
    expect(escapeMarkdownV2('price: $10')).toBe('price: $10');
    expect(escapeMarkdownV2('a*b')).toBe('a\\*b');
  });

  test('escapes brackets and parens', () => {
    expect(escapeMarkdownV2('[link](url)')).toBe('\\[link\\]\\(url\\)');
  });
});

// --- escapeMarkdownTable ---

describe('escapeMarkdownTable', () => {
  test('escapes pipes', () => {
    expect(escapeMarkdownTable('a|b')).toBe('a\\|b');
  });

  test('replaces newlines with br', () => {
    expect(escapeMarkdownTable('line1\nline2')).toBe('line1<br>line2');
  });

  test('handles undefined', () => {
    expect(escapeMarkdownTable(undefined)).toBe('');
  });
});

// --- parseDurationInMinutes ---

describe('parseDurationInMinutes', () => {
  test('parses hours and minutes', () => {
    expect(parseDurationInMinutes('1:30')).toBe(90);
    expect(parseDurationInMinutes('2:00')).toBe(120);
    expect(parseDurationInMinutes('0:45')).toBe(45);
  });
});

// --- addMinutes ---

describe('addMinutes', () => {
  test('adds minutes to date', () => {
    const date = new Date('2026-01-01T10:00:00Z');
    const result = addMinutes(date, 90);
    expect(result.toISOString()).toBe('2026-01-01T11:30:00.000Z');
  });
});

// --- formatTimeRange ---

describe('formatTimeRange', () => {
  test('formats time range with duration', () => {
    expect(formatTimeRange('10:00', '1:30')).toBe('10:00 - 11:30');
    expect(formatTimeRange('23:00', '2:00')).toBe('23:00 - 01:00');
  });
});

// --- findTaskIdxByName ---

describe('findTaskIdxByName', () => {
  const tasks: Task[] = [
    { name: 'Task A', completed: false, tags: [] },
    { name: 'Task B', completed: false, tags: [] },
  ];

  test('finds task by name', () => {
    expect(findTaskIdxByName(tasks, 'Task A')).toBe(0);
    expect(findTaskIdxByName(tasks, 'Task B')).toBe(1);
  });

  test('returns -1 for not found', () => {
    expect(findTaskIdxByName(tasks, 'Task C')).toBe(-1);
  });
});

// --- findTimeConflictingTask ---

describe('findTimeConflictingTask', () => {
  const existingTasks: Task[] = [
    {
      name: 'Meeting',
      completed: false,
      tags: [],
      date: '2026-01-15',
      time: '10:00',
      duration: '1:00',
    },
  ];

  test('detects overlap', () => {
    const newTask: Task = {
      name: 'Call',
      completed: false,
      tags: [],
      date: '2026-01-15',
      time: '10:30',
      duration: '0:30',
    };
    const conflict = findTimeConflictingTask(newTask, existingTasks);
    expect(conflict?.name).toBe('Meeting');
  });

  test('no conflict on different day', () => {
    const newTask: Task = {
      name: 'Call',
      completed: false,
      tags: [],
      date: '2026-01-16',
      time: '10:30',
      duration: '0:30',
    };
    expect(findTimeConflictingTask(newTask, existingTasks)).toBeUndefined();
  });

  test('no conflict when adjacent', () => {
    const newTask: Task = {
      name: 'Call',
      completed: false,
      tags: [],
      date: '2026-01-15',
      time: '11:00',
      duration: '0:30',
    };
    expect(findTimeConflictingTask(newTask, existingTasks)).toBeUndefined();
  });

  test('excludes task by name', () => {
    const newTask: Task = {
      name: 'Meeting',
      completed: false,
      tags: [],
      date: '2026-01-15',
      time: '10:00',
      duration: '1:00',
    };
    expect(
      findTimeConflictingTask(newTask, existingTasks, 'Meeting'),
    ).toBeUndefined();
  });

  test('returns undefined when no date/time/duration', () => {
    const newTask: Task = { name: 'No time', completed: false, tags: [] };
    expect(findTimeConflictingTask(newTask, existingTasks)).toBeUndefined();
  });
});

// --- getTasksByDay ---

describe('getTasksByDay', () => {
  const tasks: Task[] = [
    { name: 'No date', completed: false, tags: [] },
    {
      name: 'Today 10am',
      completed: false,
      tags: [],
      date: '2026-01-15',
      time: '10:00',
    },
    {
      name: 'Today 8am',
      completed: false,
      tags: [],
      date: '2026-01-15',
      time: '08:00',
    },
    { name: 'Today no time', completed: false, tags: [], date: '2026-01-15' },
    {
      name: 'Tomorrow',
      completed: false,
      tags: [],
      date: '2026-01-16',
      time: '09:00',
    },
    {
      name: 'Completed',
      completed: true,
      tags: [],
      date: '2026-01-15',
      time: '09:00',
    },
  ];

  test('returns tasks for today sorted: pending → all-day → by time', () => {
    const now = new Date('2026-01-15T12:00:00Z');
    const result = getTasksByDay(tasks, now, 'UTC');

    expect(result.map((t) => t.name)).toEqual([
      'No date',
      'Today no time',
      'Today 8am',
      'Today 10am',
    ]);
  });

  test('excludes completed tasks', () => {
    const now = new Date('2026-01-15T12:00:00Z');
    const result = getTasksByDay(tasks, now, 'UTC');
    expect(result.find((t) => t.name === 'Completed')).toBeUndefined();
  });

  test('excludes tasks from other days', () => {
    const now = new Date('2026-01-15T12:00:00Z');
    const result = getTasksByDay(tasks, now, 'UTC');
    expect(result.find((t) => t.name === 'Tomorrow')).toBeUndefined();
  });
});

// --- formatTaskListStr ---

describe('formatTaskListStr', () => {
  test('shows 🔁 indicator for recurring tasks', () => {
    const tasks: Task[] = [
      {
        name: 'Gym',
        completed: false,
        date: '2026-04-20',
        tags: [],
        recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
      },
    ];
    const result = formatTaskListStr(tasks);
    expect(result).toContain('🔁');
    expect(result).toContain('Gym');
  });

  test('does not show 🔁 for non-recurring tasks', () => {
    const tasks: Task[] = [
      {
        name: 'Buy milk',
        completed: false,
        tags: [],
      },
    ];
    const result = formatTaskListStr(tasks);
    expect(result).not.toContain('🔁');
    expect(result).toContain('Buy milk');
  });
});
