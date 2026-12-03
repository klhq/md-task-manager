import {
  createSheetsTokenProvider,
  loadServiceAccount,
} from '../../clients/googleServiceAccount.js';
import {
  extractSpreadsheetId,
  isValidSpreadsheetId,
} from '../../clients/googleSheets.js';
import { GitHubStorageProvider } from './GitHubStorageProvider.js';
import { GoogleSheetsStorageProvider } from './GoogleSheetsStorageProvider.js';
import { NotionStorageProvider } from './NotionStorageProvider.js';
import type { IStorageProvider } from './types.js';

let cachedProvider: IStorageProvider | null = null;

export const getStorageProvider = (): IStorageProvider => {
  if (cachedProvider) {
    return cachedProvider;
  }

  const providerType = (process.env.STORAGE_PROVIDER || 'github').toLowerCase();

  if (providerType === 'notion') {
    const databaseId = process.env.NOTION_DATABASE_ID;
    const accessToken = process.env.NOTION_TOKEN;

    if (!databaseId || !accessToken) {
      throw new Error(
        'Notion storage requires NOTION_DATABASE_ID and NOTION_TOKEN to be set in environment.',
      );
    }

    cachedProvider = new NotionStorageProvider({
      databaseId,
      accessToken,
    });
    return cachedProvider;
  }

  if (providerType === 'google_sheets') {
    const rawId = process.env.GOOGLE_SHEETS_SPREADSHEET_ID;
    if (!rawId || !isValidSpreadsheetId(rawId)) {
      throw new Error(
        'Google Sheets storage requires GOOGLE_SHEETS_SPREADSHEET_ID (a spreadsheet id or its URL) to be set in environment.',
      );
    }

    const account = loadServiceAccount();
    cachedProvider = new GoogleSheetsStorageProvider({
      spreadsheetId: extractSpreadsheetId(rawId),
      sheetName: process.env.GOOGLE_SHEETS_SHEET_NAME,
      getAccessToken: createSheetsTokenProvider(account),
      serviceAccountEmail: account.clientEmail,
    });
    return cachedProvider;
  }

  // Default: GitHub
  cachedProvider = new GitHubStorageProvider();
  return cachedProvider;
};

export const resetStorageProvider = () => {
  cachedProvider = null;
};
