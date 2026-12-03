import logger from '../core/logger.js';

export const GOOGLE_SHEETS_SCOPE =
  'https://www.googleapis.com/auth/spreadsheets';

// The same columns, in the same order, as the pro bot writes. A sheet made by
// one bot can be read by the other.
export const DEFAULT_SHEET_HEADERS = [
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
] as const;

/** Google answered a Sheets request with an error status. */
export class GoogleSheetsApiError extends Error {
  constructor(
    readonly status: number,
    action: string,
  ) {
    super(`Failed to ${action} Google Sheet values: ${status}`);
    this.name = 'GoogleSheetsApiError';
  }
}

/**
 * Takes a spreadsheet id out of a bare id or a full Google Sheets URL, e.g.
 * https://docs.google.com/spreadsheets/d/<id>/edit#gid=0
 */
export const extractSpreadsheetId = (input: string): string => {
  const trimmed = input.trim();
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) {
    return urlMatch[1];
  }
  return trimmed.split('?')[0].split('#')[0].split('/')[0];
};

export const isValidSpreadsheetId = (id: string): boolean =>
  /^[a-zA-Z0-9-_]{20,100}$/.test(extractSpreadsheetId(id));

const valuesUrl = (spreadsheetId: string, range: string) =>
  `https://sheets.googleapis.com/v4/spreadsheets/${extractSpreadsheetId(spreadsheetId)}/values/${encodeURIComponent(range)}`;

const failed = async (
  response: Response,
  op: string,
  action: string,
  range: string,
): Promise<never> => {
  logger.errorWithContext({
    op,
    error: await response.text(),
    message: `Failed to ${action} range ${range}: ${response.status}`,
  });
  throw new GoogleSheetsApiError(response.status, action);
};

/** Reads the values of a range such as "A1:L". An empty range gives []. */
export const fetchSpreadsheetValues = async (
  spreadsheetId: string,
  range: string,
  accessToken: string,
): Promise<string[][]> => {
  const response = await fetch(
    `${valuesUrl(spreadsheetId, range)}?valueRenderOption=FORMATTED_VALUE`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!response.ok) {
    return failed(response, 'GOOGLE_SHEETS_FETCH_VALUES', 'read', range);
  }
  const data = (await response.json()) as { values?: string[][] };
  return data.values || [];
};

/** Writes values as RAW, so Sheets never reinterprets dates, times or formulas. */
export const updateSpreadsheetValues = async (
  spreadsheetId: string,
  range: string,
  values: (string | boolean | number)[][],
  accessToken: string,
): Promise<void> => {
  const response = await fetch(
    `${valuesUrl(spreadsheetId, range)}?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ range, majorDimension: 'ROWS', values }),
    },
  );
  if (!response.ok) {
    return failed(response, 'GOOGLE_SHEETS_UPDATE_VALUES', 'update', range);
  }
};

export const clearSpreadsheetValues = async (
  spreadsheetId: string,
  range: string,
  accessToken: string,
): Promise<void> => {
  const response = await fetch(`${valuesUrl(spreadsheetId, range)}:clear`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });
  if (!response.ok) {
    return failed(response, 'GOOGLE_SHEETS_CLEAR_VALUES', 'clear', range);
  }
};
