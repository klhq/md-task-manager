import { afterEach, describe, expect, it } from 'bun:test';

import {
  clearSpreadsheetValues,
  DEFAULT_SHEET_HEADERS,
  extractSpreadsheetId,
  fetchSpreadsheetValues,
  GoogleSheetsApiError,
  isValidSpreadsheetId,
  updateSpreadsheetValues,
} from './googleSheets.js';

const ID = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms';
const originalFetch = globalThis.fetch;

const stubFetch = (
  respond: (url: string, init?: RequestInit) => Response,
): string[] => {
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(String(input));
    return respond(String(input), init);
  }) as typeof fetch;
  return calls;
};

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('spreadsheet ids', () => {
  it('takes the id out of a full URL', () => {
    expect(
      extractSpreadsheetId(
        `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`,
      ),
    ).toBe(ID);
  });

  it('keeps a bare id as it is', () => {
    expect(extractSpreadsheetId(`  ${ID} `)).toBe(ID);
  });

  it('accepts real ids and rejects short or odd ones', () => {
    expect(isValidSpreadsheetId(ID)).toBe(true);
    expect(isValidSpreadsheetId('abc')).toBe(false);
    expect(isValidSpreadsheetId('not a valid id!')).toBe(false);
  });

  it('lists the twelve columns in the order the pro bot writes them', () => {
    expect([...DEFAULT_SHEET_HEADERS]).toEqual([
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
    ]);
  });
});

describe('fetchSpreadsheetValues', () => {
  it('sends the token and returns the rows', async () => {
    const seen: Array<string | null> = [];
    stubFetch((_url, init) => {
      seen.push(new Headers(init?.headers).get('authorization'));
      return Response.json({ values: [['a', 'b']] });
    });

    const rows = await fetchSpreadsheetValues(ID, 'A1:L', 'tok');

    expect(rows).toEqual([['a', 'b']]);
    expect(seen[0]).toBe('Bearer tok');
  });

  it('returns an empty list when the range has no values', async () => {
    stubFetch(() => Response.json({}));

    expect(await fetchSpreadsheetValues(ID, 'A1:L', 'tok')).toEqual([]);
  });

  it('throws an error that carries the HTTP status', async () => {
    stubFetch(() => new Response('{"error":{"code":403}}', { status: 403 }));

    const error = await fetchSpreadsheetValues(ID, 'A1:L', 'tok').catch(
      (e) => e,
    );

    expect(error).toBeInstanceOf(GoogleSheetsApiError);
    expect(error.status).toBe(403);
  });
});

describe('updateSpreadsheetValues', () => {
  it('writes the rows with PUT as RAW values', async () => {
    let method = '';
    let body = '';
    const calls = stubFetch((_url, init) => {
      method = String(init?.method);
      body = String(init?.body);
      return Response.json({});
    });

    await updateSpreadsheetValues(ID, 'A1:L2', [['x', true]], 'tok');

    expect(method).toBe('PUT');
    expect(calls[0]).toContain('valueInputOption=RAW');
    expect(JSON.parse(body).values).toEqual([['x', true]]);
  });

  it('throws with the status when Google refuses', async () => {
    stubFetch(() => new Response('nope', { status: 404 }));

    const error = await updateSpreadsheetValues(ID, 'A1', [['x']], 'tok').catch(
      (e) => e,
    );

    expect(error.status).toBe(404);
  });
});

describe('clearSpreadsheetValues', () => {
  it('posts to the :clear endpoint', async () => {
    let method = '';
    const calls = stubFetch((_url, init) => {
      method = String(init?.method);
      return Response.json({});
    });

    await clearSpreadsheetValues(ID, 'A3:L', 'tok');

    expect(method).toBe('POST');
    expect(calls[0]).toContain(':clear');
  });
});
