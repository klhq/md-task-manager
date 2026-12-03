import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import { Priority, type Task } from '../../core/types.js';
import {
  buildSheetRowFromTask,
  GoogleSheetsStorageProvider,
  parseSheetRowToTask,
} from './GoogleSheetsStorageProvider.js';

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

// A small fake of the Sheets values API: it answers the A1-style ranges the
// provider uses and returns booleans as TRUE and FALSE, as Sheets does.
let rows: string[][];
let requests: string[];
let failWith: number | null;
const originalFetch = globalThis.fetch;

const installFakeSheets = () => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push(url);
    if (failWith) return new Response('{}', { status: failWith });

    const decoded = decodeURIComponent(url);
    const range = decoded
      .split('/values/')[1]
      .split('?')[0]
      .replace(':clear', '')
      .replace(/^'.*'!/, '');
    const match = range.match(/^A(\d+):L(\d*)$/) as RegExpMatchArray;
    const first = Number(match[1]) - 1;
    const last = match[2] ? Number(match[2]) : Number.POSITIVE_INFINITY;
    const method = init?.method ?? 'GET';

    if (method === 'PUT') {
      const values = JSON.parse(String(init?.body)).values as unknown[][];
      values.forEach((row, i) => {
        rows[first + i] = row.map((cell) =>
          typeof cell === 'boolean' ? String(cell).toUpperCase() : String(cell),
        );
      });
      return Response.json({});
    }
    if (method === 'POST') {
      for (let i = first; i < Math.min(rows.length, last); i++) rows[i] = [];
      return Response.json({});
    }
    const slice = rows.slice(first, Math.min(rows.length, last));
    while (slice.length && slice[slice.length - 1].every((c) => c === '')) {
      slice.pop();
    }
    return Response.json(slice.length ? { values: slice } : {});
  }) as typeof fetch;
};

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
  rows = [];
  requests = [];
  failWith = null;
  delete process.env.TIMEZONE;
  installFakeSheets();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  process.env = { ...originalEnv };
});

describe('row format', () => {
  it('reads a sheet laid out the way the pro bot writes it', () => {
    // The row below is what the pro bot's provider writes for this task.
    const proRow = [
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
    const index: Record<string, number> = {};
    HEADER.forEach((h, i) => {
      index[h.toLowerCase()] = i;
    });

    expect(parseSheetRowToTask(proRow, index)).toEqual({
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
    });
  });

  it('writes the twelve columns in the pro bot order', () => {
    const row = buildSheetRowFromTask(
      task({
        date: '2026-12-10',
        tags: ['a', 'b'],
        calendarEventId: 'evt1',
        recurrenceRule: 'FREQ=DAILY',
      }),
      true,
    );

    expect(row).toEqual([
      true,
      'Write report',
      '2026-12-10',
      '',
      '',
      '',
      'a, b',
      '',
      '',
      'evt1',
      '',
      'FREQ=DAILY',
    ]);
  });
});

describe('queryTasks', () => {
  it('finds columns by header name, whatever their order', async () => {
    rows = [
      ['Date', 'Task', 'Completed'],
      ['2026-12-10', 'Reordered', 'FALSE'],
    ];

    const { taskData } = await makeProvider().queryTasks();

    expect(taskData.uncompleted).toHaveLength(1);
    expect(taskData.uncompleted[0].name).toBe('Reordered');
    expect(taskData.uncompleted[0].date).toBe('2026-12-10');
  });

  it('falls back to the standard positions when the header has no Task column', async () => {
    rows = [
      ['x', 'y'],
      ['FALSE', 'By position'],
    ];

    const { taskData } = await makeProvider().queryTasks();

    expect(taskData.uncompleted[0].name).toBe('By position');
  });

  it('splits completed from uncompleted and skips empty rows', async () => {
    rows = [HEADER, ['FALSE', 'Open one'], [], ['TRUE', 'Done one']];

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
    rows = [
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
    rows = [HEADER, ['FALSE', 'In tab']];

    await makeProvider('My Tab').queryTasks();

    expect(decodeURIComponent(requests[0])).toContain("'My Tab'!A1:L");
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

    expect(rows[0]).toEqual(HEADER);
    expect(rows[1][1]).toBe('Open');
    expect(rows[2][1]).toBe('Done');
    expect(rows[2][0]).toBe('TRUE');
  });

  it('puts a task by its completed flag, not by the list it sits in', async () => {
    await makeProvider().saveTasks(
      {
        uncompleted: [task({ name: 'Just completed', completed: true })],
        completed: [],
      },
      { ...metadata },
    );

    expect(rows[1][0]).toBe('TRUE');
  });

  it('clears the rows an earlier, longer list left below', async () => {
    rows = [HEADER, ['FALSE', 'old 1'], ['FALSE', 'old 2'], ['FALSE', 'old 3']];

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
    expect(requests).toEqual([]);
  });

  it('refuses to save an invalid task', async () => {
    await expect(
      makeProvider().saveTasks(
        { uncompleted: [task({ date: 'not-a-date' })], completed: [] },
        { ...metadata },
      ),
    ).rejects.toThrow('invalid');
    expect(requests).toEqual([]);
  });
});

describe('initTasks', () => {
  it('writes the header row into an empty sheet', async () => {
    await makeProvider().initTasks();

    expect(rows[0]).toEqual(HEADER);
  });

  it('never overwrites a first row that already has content', async () => {
    rows = [['keep-me'], ['sample']];

    await makeProvider().initTasks();

    expect(rows[0]).toEqual(['keep-me']);
    expect(rows[1]).toEqual(['sample']);
  });
});

describe('when Google refuses access', () => {
  for (const status of [403, 404]) {
    it(`tells the owner to share the sheet with the service account (${status})`, async () => {
      failWith = status;

      const error = await failure(makeProvider().queryTasks());

      expect(error.message).toContain(EMAIL);
      expect(error.message).toContain('Editor');
    });
  }

  it('keeps other errors as they are', async () => {
    failWith = 500;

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
