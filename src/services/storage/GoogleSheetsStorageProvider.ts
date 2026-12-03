import { GoogleSheetsApiError } from '../../clients/googleSheets.js';
import logger from '../../core/logger.js';
import type { Metadata, TaskData } from '../../core/types.js';
import { validateTask } from '../../utils/validators.js';
import {
  initSheetHeaders,
  readSheetTasks,
  type SheetTarget,
  writeSheetTasks,
} from './googleSheetsTasks.js';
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

  private async target(): Promise<SheetTarget> {
    return {
      spreadsheetId: this.spreadsheetId,
      accessToken: await this.getAccessToken(),
      sheetName: this.sheetName || undefined,
    };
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
      const taskData = await readSheetTasks(await this.target());

      const activeTags = new Set<string>();
      for (const task of taskData.uncompleted) {
        for (const tag of task.tags) activeTags.add(tag);
      }

      return {
        metadata: {
          timezone: process.env.TIMEZONE || 'UTC',
          tags: Array.from(activeTags).sort(),
          last_synced: new Date().toISOString(),
          total_tasks: taskData.uncompleted.length,
        },
        taskData,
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

    const count = await this.withAccessHint(async () =>
      writeSheetTasks(await this.target(), tasks),
    );

    logger.infoWithContext({
      op: 'GOOGLE_SHEETS_SAVE_TASKS',
      message: `Saved ${count} tasks to Google Sheet`,
    });
    return true;
  }

  async initTasks(): Promise<string | undefined> {
    return this.withAccessHint(async () => {
      const written = await initSheetHeaders(await this.target());
      return written
        ? 'Google Sheets initialized'
        : 'Google Sheets already has a header row';
    });
  }
}
