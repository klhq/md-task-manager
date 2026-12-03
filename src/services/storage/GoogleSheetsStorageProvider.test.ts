import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';

import logger from '../../core/logger.js';
import type { Task } from '../../core/types.js';
import { createFakeSheetsApi } from '../../testUtils/fakeSheetsApi.js';
import {
  type GoogleSheetsStoreParams,
  GoogleSheetsTaskStore,
} from './GoogleSheetsStorageProvider.js';
import type { MetadataStore } from './metadataStore.js';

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

const makeProvider = (
  sheetName?: string,
  extra: Partial<GoogleSheetsStoreParams> = {},
) =>
  new GoogleSheetsTaskStore({
    spreadsheetId: ID,
    sheetName,
    serviceAccountEmail: EMAIL,
    getAccessToken: async () => 'token',
    ...extra,
  });

/** A MetadataStore that records the calls it gets, in order. */
const fakeMetadata = (initial: Record<string, unknown> = {}) => {
  const calls: string[] = [];
  const saved: Record<string, unknown>[] = [];
  const store: MetadataStore = {
    get: async () => {
      calls.push('get');
      return { timezone: 'Asia/Taipei', ...initial };
    },
    set: async (metadata) => {
      calls.push('set');
      saved.push({ ...metadata });
    },
    init: async () => {
      calls.push('init');
    },
  };
  return { store, calls, saved };
};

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

describe('with a MetadataStore', () => {
  it('merges the stored metadata with the tags of the sheet and the task count, and the sheet wins', async () => {
    sheet.rows = [
      ['Completed', 'Task', 'Tags'],
      ['FALSE', 'New', 'new, alpha'],
    ];
    const { store } = fakeMetadata({
      tags: ['old'],
      last_synced: '2026-01-01T00:00:00.000Z',
    });

    const { metadata } = await makeProvider(undefined, {
      metadata: store,
    }).queryTasks();

    expect(metadata).toEqual({
      timezone: 'Asia/Taipei',
      tags: ['alpha', 'new'],
      last_synced: '2026-01-01T00:00:00.000Z',
      total_tasks: 1,
    });
  });

  it('saves the metadata after the sheet write, stamped with the sorted tags and a sync time', async () => {
    const { store, calls, saved } = fakeMetadata();

    await makeProvider(undefined, { metadata: store }).saveTasks(
      { uncompleted: [task({ tags: ['zeta', 'alpha'] })], completed: [] },
      { timezone: 'UTC' },
    );

    expect(sheet.rows[1]).toContain('Write report');
    expect(calls).toEqual(['set']);
    expect(saved[0].tags).toEqual(['alpha', 'zeta']);
    expect(Number.isNaN(Date.parse(String(saved[0].last_synced)))).toBe(false);
  });

  it('does not save the metadata when the sheet write fails', async () => {
    const { store, calls } = fakeMetadata();
    sheet.failWith = 500;

    await failure(
      makeProvider(undefined, { metadata: store }).saveTasks(
        { uncompleted: [task()], completed: [] },
        { timezone: 'UTC' },
      ),
    );

    expect(calls).toEqual([]);
  });

  it('does not save the metadata when the save is refused', async () => {
    const { store, calls } = fakeMetadata();

    await failure(
      makeProvider(undefined, { metadata: store }).saveTasks(
        { uncompleted: [task({ date: 'bad' })], completed: [] },
        { timezone: 'UTC' },
      ),
    );

    expect(calls).toEqual([]);
    expect(sheet.requests).toEqual([]);
  });

  it('initializes the metadata after the header row, and not when the header write fails', async () => {
    const ok = fakeMetadata();
    await makeProvider(undefined, { metadata: ok.store }).initTasks();
    expect(sheet.rows[0]).toEqual(HEADER);
    expect(ok.calls).toEqual(['init']);

    const failed = fakeMetadata();
    sheet.failWith = 500;
    await failure(
      makeProvider(undefined, { metadata: failed.store }).initTasks(),
    );
    expect(failed.calls).toEqual([]);
  });
});

describe('the access hint', () => {
  it('leaves a 403 or 404 as the original Google error when it is off', async () => {
    for (const status of [403, 404]) {
      sheet.failWith = status;

      const error = await failure(
        makeProvider(undefined, { accessHint: false }).queryTasks(),
      );

      expect(error.message).not.toContain('Editor');
      expect(error.name).toBe('GoogleSheetsApiError');
    }
  });
});

describe('the log', () => {
  it('names the user in the save line when given, and not otherwise', async () => {
    const lines: string[] = [];
    const spy = spyOn(logger, 'infoWithContext').mockImplementation((p) => {
      lines.push(JSON.stringify(p));
    });

    await makeProvider(undefined, { userId: 31 }).saveTasks(
      { uncompleted: [task()], completed: [] },
      { timezone: 'UTC' },
    );
    await makeProvider().saveTasks(
      { uncompleted: [task()], completed: [] },
      { timezone: 'UTC' },
    );
    spy.mockRestore();

    expect(lines[0]).toContain('"userId":31');
    expect(lines[0]).toContain('GOOGLE_SHEETS_SAVE_TASKS');
    expect(lines[1]).not.toContain('userId');
  });
});
