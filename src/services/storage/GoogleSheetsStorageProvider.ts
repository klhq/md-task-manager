import {
  clearSpreadsheetValues,
  DEFAULT_SHEET_HEADERS,
  fetchSpreadsheetValues,
  GoogleSheetsApiError,
  updateSpreadsheetValues,
} from '../../clients/googleSheets.js';
import logger from '../../core/logger.js';
import type { Metadata, Priority, Task, TaskData } from '../../core/types.js';
import { validateTask } from '../../utils/validators.js';
import type { IStorageProvider } from './types.js';

export interface GoogleSheetsProviderParams {
  spreadsheetId: string;
  /** A function that returns a fresh access token. */
  getAccessToken: () => Promise<string>;
  /** The tab to use. Left out, the first tab is used. */
  sheetName?: string;
  /** Named in the error when Google refuses access. */
  serviceAccountEmail?: string;
}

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

export class GoogleSheetsStorageProvider implements IStorageProvider {
  private readonly spreadsheetId: string;
  private readonly sheetName: string;
  private readonly getAccessToken: () => Promise<string>;
  private readonly serviceAccountEmail: string;

  constructor(params: GoogleSheetsProviderParams) {
    this.spreadsheetId = params.spreadsheetId;
    this.sheetName = params.sheetName || '';
    this.getAccessToken = params.getAccessToken;
    this.serviceAccountEmail =
      params.serviceAccountEmail || "the bot's Google service account";
  }

  private range(subRange: string): string {
    if (!this.sheetName) return subRange;
    return `'${this.sheetName.replace(/'/g, "''")}'!${subRange}`;
  }

  // Google answers 403 or 404 for a sheet the service account cannot open,
  // which is almost always a sheet that was never shared with it.
  private async withAccessHint<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      if (
        error instanceof GoogleSheetsApiError &&
        (error.status === 403 || error.status === 404)
      ) {
        throw new Error(
          `Cannot open the Google Sheet (HTTP ${error.status}). Share the spreadsheet with ${this.serviceAccountEmail} as Editor, and check GOOGLE_SHEETS_SPREADSHEET_ID.`,
        );
      }
      throw error;
    }
  }

  async queryTasks(): Promise<{ metadata: Metadata; taskData: TaskData }> {
    return this.withAccessHint(async () => {
      const token = await this.getAccessToken();
      const rows = await fetchSpreadsheetValues(
        this.spreadsheetId,
        this.range('A1:L'),
        token,
      );

      const uncompleted: Task[] = [];
      const completed: Task[] = [];

      if (rows.length > 0) {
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
      }

      const activeTags = new Set<string>();
      for (const task of uncompleted) {
        for (const tag of task.tags) activeTags.add(tag);
      }

      return {
        metadata: {
          timezone: process.env.TIMEZONE || 'UTC',
          tags: Array.from(activeTags).sort(),
          last_synced: new Date().toISOString(),
          total_tasks: uncompleted.length,
        },
        taskData: { uncompleted, completed },
      };
    });
  }

  async saveTasks(tasks: TaskData, metadata: Metadata): Promise<boolean> {
    const invalidTasks = tasks.uncompleted
      .map((task, index) => ({ index, result: validateTask(task) }))
      .filter(({ result }) => !result.valid);

    if (invalidTasks.length > 0) {
      for (const { index, result } of invalidTasks) {
        logger.errorWithContext({
          op: 'VALIDATE_TASKS_GOOGLE_SHEETS',
          message: `Task at index ${index} is invalid: ${result.errors.join(', ')}`,
        });
      }
      throw new Error(
        `Cannot save tasks: ${invalidTasks.length} tasks are invalid. Check logs for details.`,
      );
    }

    if (!metadata.timezone) {
      throw new Error('User timezone is not set in metadata.');
    }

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

    await this.withAccessHint(async () => {
      const token = await this.getAccessToken();
      await updateSpreadsheetValues(
        this.spreadsheetId,
        this.range(`A1:L${rows.length}`),
        rows,
        token,
      );
      // Rows below the new list may be left from an earlier, longer one.
      await clearSpreadsheetValues(
        this.spreadsheetId,
        this.range(`A${rows.length + 1}:L`),
        token,
      );
    });

    logger.infoWithContext({
      op: 'GOOGLE_SHEETS_SAVE_TASKS',
      message: `Saved ${rows.length - 1} tasks to Google Sheet`,
    });
    return true;
  }

  async initTasks(): Promise<string | undefined> {
    return this.withAccessHint(async () => {
      const token = await this.getAccessToken();
      const firstRow = await fetchSpreadsheetValues(
        this.spreadsheetId,
        this.range('A1:L1'),
        token,
      );
      const hasContent = firstRow.some((row) =>
        row.some((cell) => String(cell).trim() !== ''),
      );
      if (hasContent) {
        return 'Google Sheets already has a header row';
      }

      await updateSpreadsheetValues(
        this.spreadsheetId,
        this.range('A1:L1'),
        [[...DEFAULT_SHEET_HEADERS]],
        token,
      );
      return 'Google Sheets initialized';
    });
  }
}
