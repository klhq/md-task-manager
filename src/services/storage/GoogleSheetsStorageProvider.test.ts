import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import type { Task } from '../../core/types.js';
import { createFakeSheetsApi } from '../../testUtils/fakeSheetsApi.js';
import { GoogleSheetsStorageProvider } from './GoogleSheetsStorageProvider.js';

const ID = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms';
const EMAIL = 'bot@project.iam.gserviceaccount.com';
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

const task = (overrides: Partial<Task> = {}): Task => ({
  name: 'Write report',
  completed: false,
  tags: [],
  ...overrides,
});

const sheet = createFakeSheetsApi();

const makeProvider = (sheetName?: string) =>
  new GoogleSheetsStorageProvider({
    spreadsheetId: ID,
    sheetName,
    serviceAccountEmail: EMAIL,
    getAccessToken: async () => 'token',
  });

const failure = async (promise: Promise<unknown>): Promise<Error> => {
  try {
    await promise;
  } catch (error) {
    return error as Error;
  }
  throw new Error('Expected the call to fail');
};

const originalEnv = { ...process.env };

beforeEach(() => {
  delete process.env.TIMEZONE;
  sheet.install();
});

afterEach(() => {
  sheet.restore();
  process.env = { ...originalEnv };
});

describe('queryTasks', () => {
  it('finds columns by header name, whatever their order', async () => {
    sheet.rows = [
      ['Date', 'Task', 'Completed'],
      ['2026-12-10', 'Reordered', 'FALSE'],
    ];

    const { taskData } = await makeProvider().queryTasks();

    expect(taskData.uncompleted).toHaveLength(1);
    expect(taskData.uncompleted[0].name).toBe('Reordered');
    expect(taskData.uncompleted[0].date).toBe('2026-12-10');
  });

  it('falls back to the standard positions when the header has no Task column', async () => {
    sheet.rows = [
      ['x', 'y'],
      ['FALSE', 'By position'],
    ];

    const { taskData } = await makeProvider().queryTasks();

    expect(taskData.uncompleted[0].name).toBe('By position');
  });

  it('splits completed from uncompleted and skips empty rows', async () => {
    sheet.rows = [HEADER, ['FALSE', 'Open one'], [], ['TRUE', 'Done one']];

    const { taskData } = await makeProvider().queryTasks();

    expect(taskData.uncompleted.map((t) => t.name)).toEqual(['Open one']);
    expect(taskData.completed.map((t) => t.name)).toEqual(['Done one']);
  });

  it('returns no tasks for an empty sheet', async () => {
    const { taskData } = await makeProvider().queryTasks();

    expect(taskData).toEqual({ uncompleted: [], completed: [] });
  });

  it('gives the timezone from TIMEZONE, the sorted tags of open tasks and a sync time', async () => {
    process.env.TIMEZONE = 'Asia/Taipei';
    sheet.rows = [
      HEADER,
      ['FALSE', 'A', '', '', '', '', 'zeta, alpha'],
      ['TRUE', 'B', '', '', '', '', 'hidden'],
    ];

    const { metadata } = await makeProvider().queryTasks();

    expect(metadata.timezone).toBe('Asia/Taipei');
    expect(metadata.tags).toEqual(['alpha', 'zeta']);
    expect(Number.isNaN(Date.parse(metadata.last_synced as string))).toBe(
      false,
    );
  });

  it('uses UTC when TIMEZONE is not set', async () => {
    const { metadata } = await makeProvider().queryTasks();

    expect(metadata.timezone).toBe('UTC');
  });

  it('reads the named tab when a sheet name is set', async () => {
    sheet.rows = [HEADER, ['FALSE', 'In tab']];

    await makeProvider('My Tab').queryTasks();

    expect(decodeURIComponent(sheet.requests[0])).toContain("'My Tab'!A1:L");
  });
});

describe('saveTasks', () => {
  const metadata = { timezone: 'UTC' };

  it('writes the header, then open tasks, then completed tasks', async () => {
    await makeProvider().saveTasks(
      {
        uncompleted: [task({ name: 'Open' })],
        completed: [task({ name: 'Done', completed: true })],
      },
      { ...metadata },
    );

    expect(sheet.rows[0]).toEqual(HEADER);
    expect(sheet.rows[1][1]).toBe('Open');
    expect(sheet.rows[2][1]).toBe('Done');
    expect(sheet.rows[2][0]).toBe('TRUE');
  });

  it('puts a task by its completed flag, not by the list it sits in', async () => {
    await makeProvider().saveTasks(
      {
        uncompleted: [task({ name: 'Just completed', completed: true })],
        completed: [],
      },
      { ...metadata },
    );

    expect(sheet.rows[1][0]).toBe('TRUE');
  });

  it('clears the rows an earlier, longer list left below', async () => {
    sheet.rows = [
      HEADER,
      ['FALSE', 'old 1'],
      ['FALSE', 'old 2'],
      ['FALSE', 'old 3'],
    ];

    await makeProvider().saveTasks(
      { uncompleted: [task({ name: 'only' })], completed: [] },
      { ...metadata },
    );
    const { taskData } = await makeProvider().queryTasks();

    expect(taskData.uncompleted.map((t) => t.name)).toEqual(['only']);
  });

  it('reads back what it wrote', async () => {
    const written = task({
      name: 'Round trip',
      date: '2026-12-10',
      time: '10:00',
      duration: '1:00',
      tags: ['x'],
      description: 'note',
    });

    await makeProvider().saveTasks(
      { uncompleted: [written], completed: [] },
      { ...metadata },
    );
    const { taskData } = await makeProvider().queryTasks();

    expect(taskData.uncompleted[0]).toMatchObject({
      name: 'Round trip',
      date: '2026-12-10',
      time: '10:00',
      duration: '1:00',
      tags: ['x'],
      description: 'note',
    });
  });

  it('refuses to save without a timezone in the metadata', async () => {
    await expect(
      makeProvider().saveTasks({ uncompleted: [], completed: [] }, {}),
    ).rejects.toThrow('timezone');
    expect(sheet.requests).toEqual([]);
  });

  it('refuses to save an invalid task', async () => {
    await expect(
      makeProvider().saveTasks(
        { uncompleted: [task({ date: 'not-a-date' })], completed: [] },
        { ...metadata },
      ),
    ).rejects.toThrow('invalid');
    expect(sheet.requests).toEqual([]);
  });
});

describe('initTasks', () => {
  it('writes the header row into an empty sheet', async () => {
    await makeProvider().initTasks();

    expect(sheet.rows[0]).toEqual(HEADER);
  });

  it('never overwrites a first row that already has content', async () => {
    sheet.rows = [['keep-me'], ['sample']];

    await makeProvider().initTasks();

    expect(sheet.rows[0]).toEqual(['keep-me']);
    expect(sheet.rows[1]).toEqual(['sample']);
  });
});

describe('when Google refuses access', () => {
  for (const status of [403, 404]) {
    it(`tells the owner to share the sheet with the service account (${status})`, async () => {
      sheet.failWith = status;

      const error = await failure(makeProvider().queryTasks());

      expect(error.message).toContain(EMAIL);
      expect(error.message).toContain('Editor');
    });
  }

  it('keeps other errors as they are', async () => {
    sheet.failWith = 500;

    const error = await failure(makeProvider().queryTasks());

    expect(error.message).not.toContain('Editor');
  });
});

describe('the token', () => {
  it('is sent as the bearer token', async () => {
    const seen: Array<string | null> = [];
    const inner = globalThis.fetch;
    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      seen.push(new Headers(init?.headers).get('authorization'));
      return inner(input, init);
    }) as typeof fetch;

    await makeProvider().queryTasks();

    expect(seen[0]).toBe('Bearer token');
  });
});
