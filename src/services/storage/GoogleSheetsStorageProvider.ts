import { GoogleSheetsApiError } from '../../clients/googleSheets.js';
import logger from '../../core/logger.js';
import type { Metadata, TaskData } from '../../core/types.js';
import {
  initSheetHeaders,
  readSheetTasks,
  type SheetTarget,
  writeSheetTasks,
} from './googleSheetsTasks.js';
import { envMetadataStore, type MetadataStore } from './metadataStore.js';
import { activeTags, assertSavable, stampMetadata } from './saveRules.js';
import type { IStorageProvider } from './types.js';

export interface GoogleSheetsStoreParams {
  spreadsheetId: string;
  /** A function that returns a fresh access token. */
  getAccessToken: () => Promise<string>;
  /** The tab to use. Left out, the first tab is used. */
  sheetName?: string;
  /** Named in the error when Google refuses access. */
  serviceAccountEmail?: string;
  /** Where the metadata is kept. Left out, the environment supplies it. */
  metadata?: MetadataStore;
  /** Named in the log lines. */
  userId?: number | string;
  /**
   * Turn a 403 or 404 into a message that tells the owner to share the sheet
   * with the service account. On by default. Pro turns it off, because its
   * users connect with their own Google sign-in.
   */
  accessHint?: boolean;
}

export class GoogleSheetsTaskStore implements IStorageProvider {
  private readonly spreadsheetId: string;
  private readonly sheetName: string;
  private readonly getAccessToken: () => Promise<string>;
  private readonly serviceAccountEmail: string;
  private readonly metadata: MetadataStore;
  private readonly userId: number | string | undefined;
  private readonly accessHint: boolean;

  constructor(params: GoogleSheetsStoreParams) {
    this.spreadsheetId = params.spreadsheetId;
    this.sheetName = params.sheetName || '';
    this.getAccessToken = params.getAccessToken;
    this.serviceAccountEmail =
      params.serviceAccountEmail || "the bot's Google service account";
    this.metadata = params.metadata ?? envMetadataStore;
    this.userId = params.userId;
    this.accessHint = params.accessHint ?? true;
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
        this.accessHint &&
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
    const taskData = await this.withAccessHint(async () =>
      readSheetTasks(await this.target()),
    );
    const stored = await this.metadata.get();

    return {
      metadata: {
        ...stored,
        tags: activeTags(taskData),
        total_tasks: taskData.uncompleted.length,
      },
      taskData,
    };
  }

  async saveTasks(tasks: TaskData, metadata: Metadata): Promise<boolean> {
    assertSavable(tasks, metadata, {
      op: 'VALIDATE_TASKS_GOOGLE_SHEETS',
      userId: this.userId,
    });
    stampMetadata(tasks, metadata);

    const count = await this.withAccessHint(async () =>
      writeSheetTasks(await this.target(), tasks),
    );
    await this.metadata.set(metadata);

    logger.infoWithContext({
      userId: this.userId,
      op: 'GOOGLE_SHEETS_SAVE_TASKS',
      message: `Saved ${count} tasks to Google Sheet`,
    });
    return true;
  }

  async initTasks(): Promise<string> {
    const written = await this.withAccessHint(async () =>
      initSheetHeaders(await this.target()),
    );
    await this.metadata.init();

    logger.infoWithContext({
      userId: this.userId,
      op: 'GOOGLE_SHEETS_INIT_TASKS',
      message: written
        ? 'Initialized Google Sheets task table headers and metadata'
        : 'Google Sheets already has a header row',
    });
    return written
      ? 'Google Sheets initialized'
      : 'Google Sheets already has a header row';
  }
}
