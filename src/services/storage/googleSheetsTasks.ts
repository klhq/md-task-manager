import {
  clearSpreadsheetValues,
  DEFAULT_SHEET_HEADERS,
  fetchSpreadsheetValues,
  updateSpreadsheetValues,
} from '../../clients/googleSheets.js';
import type { Priority, Task, TaskData } from '../../core/types.js';

/**
 * The Google Sheets format for tasks, shared by the OSS bot and the pro bot:
 * the columns, how a row maps to a task, and the three calls that read, write
 * and prepare a sheet. Nothing here knows about users, metadata or a
 * database. Each bot adds those around it.
 */

/** Where the tasks are: a spreadsheet, a token and, optionally, a tab. */
export interface SheetTarget {
  spreadsheetId: string;
  accessToken: string;
  /** The tab to use. Left out, the first tab is used. */
  sheetName?: string;
}

const range = (sheetName: string | undefined, subRange: string): string =>
  sheetName ? `'${sheetName.replace(/'/g, "''")}'!${subRange}` : subRange;

export const parseSheetRowToTask = (
  row: string[],
  colIndexMap: Record<string, number>,
): Task | null => {
  const getCol = (key: string): string => {
    const idx = colIndexMap[key.toLowerCase()];
    if (idx !== undefined && row[idx] !== undefined) {
      return String(row[idx]).trim();
    }
    return '';
  };

  const name = getCol('task') || getCol('task name') || getCol('name');
  if (!name) {
    return null;
  }

  const rawCompleted = getCol('completed').toLowerCase();
  const completed = ['true', '1', 'yes', 'x', '✓', 'done'].includes(
    rawCompleted,
  );

  const rawPriority = getCol('priority').toLowerCase();
  const priority =
    rawPriority && ['urgent', 'high', 'medium', 'low'].includes(rawPriority)
      ? (rawPriority as Priority)
      : undefined;

  const rawTags = getCol('tags');
  const tags = rawTags
    ? rawTags
        .split(',')
        .map((t) => t.trim().replace(/^#/, ''))
        .filter(Boolean)
    : [];

  return {
    name,
    completed,
    date: getCol('date') || undefined,
    time: getCol('time') || undefined,
    duration: getCol('duration') || undefined,
    priority,
    tags,
    description: getCol('description') || undefined,
    link: getCol('link') || undefined,
    calendarEventId:
      getCol('calendar event id') || getCol('calendareventid') || undefined,
    log: getCol('log') || undefined,
    recurrenceRule:
      getCol('recurrence rule') || getCol('recurrencerule') || undefined,
  };
};

export const buildSheetRowFromTask = (
  task: Task,
  completed: boolean,
): (string | boolean)[] => [
  completed,
  task.name,
  task.date || '',
  task.time || '',
  task.duration || '',
  task.priority || '',
  (task.tags || []).join(', '),
  task.description || '',
  task.link || '',
  task.calendarEventId || '',
  task.log || '',
  task.recurrenceRule || '',
];

/** Reads every task in the sheet. The first row holds the column headers. */
export const readSheetTasks = async ({
  spreadsheetId,
  accessToken,
  sheetName,
}: SheetTarget): Promise<TaskData> => {
  const rows = await fetchSpreadsheetValues(
    spreadsheetId,
    range(sheetName, 'A1:L'),
    accessToken,
  );

  const uncompleted: Task[] = [];
  const completed: Task[] = [];
  if (rows.length === 0) return { uncompleted, completed };

  const colIndexMap: Record<string, number> = {};
  (rows[0] || []).forEach((col, idx) => {
    if (col) colIndexMap[String(col).trim().toLowerCase()] = idx;
  });
  // A header without a Task column means the standard layout.
  if (colIndexMap.task === undefined && colIndexMap.name === undefined) {
    DEFAULT_SHEET_HEADERS.forEach((col, idx) => {
      colIndexMap[col.toLowerCase()] = idx;
    });
  }

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;
    const task = parseSheetRowToTask(row, colIndexMap);
    if (!task) continue;
    (task.completed ? completed : uncompleted).push(task);
  }
  return { uncompleted, completed };
};

/**
 * Writes the header row, the open tasks, then the completed tasks, and clears
 * the rows an earlier, longer list left below. Returns how many tasks it wrote.
 */
export const writeSheetTasks = async (
  { spreadsheetId, accessToken, sheetName }: SheetTarget,
  tasks: TaskData,
): Promise<number> => {
  // The flag of the task decides, not the list it sits in: /complete marks a
  // task as completed and leaves it in the uncompleted list.
  const allTasks = [...tasks.uncompleted, ...tasks.completed];
  const rows: (string | boolean)[][] = [[...DEFAULT_SHEET_HEADERS]];
  for (const task of allTasks.filter((t) => !t.completed)) {
    rows.push(buildSheetRowFromTask(task, false));
  }
  for (const task of allTasks.filter((t) => t.completed)) {
    rows.push(buildSheetRowFromTask(task, true));
  }

  await updateSpreadsheetValues(
    spreadsheetId,
    range(sheetName, `A1:L${rows.length}`),
    rows,
    accessToken,
  );
  await clearSpreadsheetValues(
    spreadsheetId,
    range(sheetName, `A${rows.length + 1}:L`),
    accessToken,
  );
  return rows.length - 1;
};

/**
 * Writes the header row when the first row of the sheet is empty. A first row
 * that already has content is never overwritten. Returns whether it wrote.
 */
export const initSheetHeaders = async ({
  spreadsheetId,
  accessToken,
  sheetName,
}: SheetTarget): Promise<boolean> => {
  const firstRow = await fetchSpreadsheetValues(
    spreadsheetId,
    range(sheetName, 'A1:L1'),
    accessToken,
  );
  const hasContent = firstRow.some((row) =>
    row.some((cell) => String(cell).trim() !== ''),
  );
  if (hasContent) return false;

  await updateSpreadsheetValues(
    spreadsheetId,
    range(sheetName, 'A1:L1'),
    [[...DEFAULT_SHEET_HEADERS]],
    accessToken,
  );
  return true;
};
