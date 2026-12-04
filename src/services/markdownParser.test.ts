import { describe, expect, test } from 'bun:test';

import type { Task } from '../core/types.js';
import {
  deserializeTaskMarkdown,
  parseMarkdown,
  serializeTaskMarkdown,
} from './markdownParser.js';

describe('recurrenceRule round-trip', () => {
  test('parseMarkdown reads recurrenceRule from table row', () => {
    const md = `---
last_synced: 2026-04-22T00:00:00Z
total_tasks: 1
timezone: Asia/Taipei
tags: []
---

# Task Table

| Completed | Task | Date | Time | Duration | Priority | Tags | Description | Link | CalendarEventId | Log | RecurrenceRule |
| :-------- | :--- | :--- | :--- | :------- | :------- | :--- | :---------- | :--- | :-------------- | :-- | :------------- |
| [ ] | Gym | 2026-04-28 | 07:00 | 1:00 | medium | #health | Morning workout | | | | FREQ=WEEKLY;BYDAY=MO |
`;

    const { tasks } = parseMarkdown(md);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].recurrenceRule).toBe('FREQ=WEEKLY;BYDAY=MO');
  });

  test('parseMarkdown returns undefined recurrenceRule when column is empty', () => {
    const md = `---
last_synced: 2026-04-22T00:00:00Z
total_tasks: 1
timezone: Asia/Taipei
tags: []
---

# Task Table

| Completed | Task | Date | Time | Duration | Priority | Tags | Description | Link | CalendarEventId | Log | RecurrenceRule |
| :-------- | :--- | :--- | :--- | :------- | :------- | :--- | :---------- | :--- | :-------------- | :-- | :------------- |
| [ ] | Buy milk | 2026-04-22 | | | | | | | | | |
`;

    const { tasks } = parseMarkdown(md);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].recurrenceRule).toBeUndefined();
  });

  test('serializeTaskMarkdown includes recurrenceRule column', () => {
    const task: Task = {
      name: 'Gym',
      completed: false,
      date: '2026-04-28',
      time: '07:00',
      duration: '1:00',
      tags: ['health'],
      recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
    };

    const result = serializeTaskMarkdown(
      { uncompleted: [task], completed: [] },
      { timezone: 'Asia/Taipei' },
    );

    expect(result).toContain('RecurrenceRule');
    expect(result).toContain('FREQ=WEEKLY;BYDAY=MO');
  });

  test('deserialize then serialize round-trips recurrenceRule', () => {
    const task: Task = {
      name: 'Standup',
      completed: false,
      date: '2026-04-22',
      time: '09:00',
      duration: '0:30',
      tags: [],
      recurrenceRule: 'FREQ=DAILY',
    };

    const serialized = serializeTaskMarkdown(
      { uncompleted: [task], completed: [] },
      { timezone: 'UTC' },
    );

    const { taskData } = deserializeTaskMarkdown(serialized);
    expect(taskData.uncompleted).toHaveLength(1);
    expect(taskData.uncompleted[0].recurrenceRule).toBe('FREQ=DAILY');
  });
});
