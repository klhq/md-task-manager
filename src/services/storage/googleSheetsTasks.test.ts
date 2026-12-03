import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import { Priority, type Task } from '../../core/types.js';
import { createFakeSheetsApi } from '../../testUtils/fakeSheetsApi.js';
import {
  buildSheetRowFromTask,
  initSheetHeaders,
  parseSheetRowToTask,
  readSheetTasks,
  writeSheetTasks,
} from './googleSheetsTasks.js';

const ID = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms';
const TOKEN = 'token';
const HEADER = [
  'Completed',
  'Task',
  'Date',
  'Time',
  'Duration',
  'Priority',
  'Tags',
  'Description',
  'Link',
  'Calendar Event ID',
  'Log',
  'Recurrence Rule',
];

const sheet = createFakeSheetsApi();
beforeEach(() => sheet.install());
afterEach(() => sheet.restore());

const target = (sheetName?: string) => ({
  spreadsheetId: ID,
  accessToken: TOKEN,
  sheetName,
});

const task = (overrides: Partial<Task> = {}): Task => ({
  name: 'Write report',
  completed: false,
  tags: [],
  ...overrides,
});

// One task with every field set. The row below is its exact layout: this is the
// format both bots read and write, so a change here breaks every sheet that
// already exists.
const fullTask: Task = {
  name: 'Dentist',
  completed: false,
  date: '2026-12-10',
  time: '09:30',
  duration: '1:00',
  priority: Priority.HIGH,
  tags: ['health', 'family'],
  description: 'Bring the card',
  link: 'https://clinic.example',
  calendarEventId: 'evt1',
  log: 'logged',
  recurrenceRule: 'FREQ=WEEKLY;BYDAY=TH',
};
const fullRow = [
  'FALSE',
  'Dentist',
  '2026-12-10',
  '09:30',
  '1:00',
  'high',
  'health, family',
  'Bring the card',
  'https://clinic.example',
  'evt1',
  'logged',
  'FREQ=WEEKLY;BYDAY=TH',
];

describe('the sheet row format', () => {
  it('has the twelve columns in this order', () => {
    expect(buildSheetRowFromTask(fullTask, false)).toEqual([
      false,
      ...fullRow.slice(1),
    ]);
  });

  it('writes a completed task with TRUE in the first column', () => {
    expect(buildSheetRowFromTask(fullTask, true)[0]).toBe(true);
  });

  it('reads that row back to the same task', () => {
    const index = Object.fromEntries(
      HEADER.map((h, i) => [h.toLowerCase(), i]),
    );

    expect(parseSheetRowToTask(fullRow, index)).toEqual(fullTask);
  });

  it('does not read a row with no task name', () => {
    expect(parseSheetRowToTask(['FALSE', ''], { task: 1 })).toBeNull();
  });
});

describe('readSheetTasks', () => {
  it('finds columns by header name, whatever their order', async () => {
    sheet.rows = [
      ['Date', 'Task', 'Completed'],
      ['2026-12-10', 'Reordered', 'FALSE'],
    ];

    const { uncompleted } = await readSheetTasks(target());

    expect(uncompleted[0]).toMatchObject({
      name: 'Reordered',
      date: '2026-12-10',
    });
  });

  it('falls back to the standard positions when the header has no Task column', async () => {
    sheet.rows = [
      ['x', 'y'],
      ['FALSE', 'By position'],
    ];

    const { uncompleted } = await readSheetTasks(target());

    expect(uncompleted[0].name).toBe('By position');
  });

  it('splits completed from uncompleted and skips empty rows', async () => {
    sheet.rows = [HEADER, ['FALSE', 'Open'], [], ['TRUE', 'Done']];

    const data = await readSheetTasks(target());

    expect(data.uncompleted.map((t) => t.name)).toEqual(['Open']);
    expect(data.completed.map((t) => t.name)).toEqual(['Done']);
  });

  it('returns no tasks for an empty sheet', async () => {
    expect(await readSheetTasks(target())).toEqual({
      uncompleted: [],
      completed: [],
    });
  });

  it('reads the named tab, and escapes a quote in its name', async () => {
    await readSheetTasks(target("Bob's tasks"));

    expect(decodeURIComponent(sheet.requests[0])).toContain(
      "'Bob''s tasks'!A1:L",
    );
  });

  it('reads the first tab when no name is given', async () => {
    await readSheetTasks(target());

    expect(decodeURIComponent(sheet.requests[0])).not.toContain("'");
  });
});

describe('writeSheetTasks', () => {
  it('writes the header, then open tasks, then completed tasks', async () => {
    await writeSheetTasks(target(), {
      uncompleted: [task({ name: 'Open' })],
      completed: [task({ name: 'Done', completed: true })],
    });

    expect(sheet.rows[0]).toEqual(HEADER);
    expect(sheet.rows[1][1]).toBe('Open');
    expect(sheet.rows[2][1]).toBe('Done');
    expect(sheet.rows[2][0]).toBe('TRUE');
  });

  it('puts a task by its completed flag, not by the list it sits in', async () => {
    await writeSheetTasks(target(), {
      uncompleted: [task({ name: 'Just completed', completed: true })],
      completed: [],
    });

    expect(sheet.rows[1][0]).toBe('TRUE');
  });

  it('clears the rows an earlier, longer list left below', async () => {
    sheet.rows = [
      HEADER,
      ['FALSE', 'old 1'],
      ['FALSE', 'old 2'],
      ['FALSE', 'old 3'],
    ];

    await writeSheetTasks(target(), {
      uncompleted: [task({ name: 'only' })],
      completed: [],
    });
    const data = await readSheetTasks(target());

    expect(data.uncompleted.map((t) => t.name)).toEqual(['only']);
  });

  it('says how many tasks it wrote', async () => {
    const count = await writeSheetTasks(target(), {
      uncompleted: [task({ name: 'a' }), task({ name: 'b' })],
      completed: [task({ name: 'c', completed: true })],
    });

    expect(count).toBe(3);
  });

  it('reads back what it wrote', async () => {
    await writeSheetTasks(target(), {
      uncompleted: [fullTask],
      completed: [],
    });
    const data = await readSheetTasks(target());

    expect(data.uncompleted[0]).toEqual(fullTask);
  });
});

describe('initSheetHeaders', () => {
  it('writes the header row into an empty sheet and says so', async () => {
    const written = await initSheetHeaders(target());

    expect(written).toBe(true);
    expect(sheet.rows[0]).toEqual(HEADER);
  });

  it('leaves a first row that already has content, and says so', async () => {
    sheet.rows = [['keep-me'], ['sample']];

    const written = await initSheetHeaders(target());

    expect(written).toBe(false);
    expect(sheet.rows[0]).toEqual(['keep-me']);
  });
});

describe('when Google refuses', () => {
  it('throws the error with the HTTP status', async () => {
    sheet.failWith = 403;

    const error = await readSheetTasks(target()).catch((e: Error) => e);

    expect((error as { status?: number }).status).toBe(403);
  });
});
