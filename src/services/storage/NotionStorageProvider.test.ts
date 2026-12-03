import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import type { NotionPageResponse } from '../../clients/notion.js';
import logger from '../../core/logger.js';
import { Priority, type Task } from '../../core/types.js';
import type { MetadataStore } from './metadataStore.js';
import {
  buildNotionProperties,
  type NotionStoreParams,
  NotionTaskStore,
  parseNotionPageToTask,
} from './NotionStorageProvider.js';

describe('NotionStorageProvider helpers (OSS)', () => {
  it('parses Notion page properties to Task', () => {
    const page: NotionPageResponse = {
      id: 'page-1',
      archived: false,
      properties: {
        'Task Name': {
          id: 'title-id',
          type: 'title',
          title: [{ type: 'text', text: { content: 'Buy groceries' } }],
        },
        Completed: {
          id: 'checkbox-id',
          type: 'checkbox',
          checkbox: false,
        },
        Date: {
          id: 'date-id',
          type: 'date',
          date: { start: '2026-08-25' },
        },
        Priority: {
          id: 'prio-id',
          type: 'select',
          select: { name: 'high' },
        },
        Tags: {
          id: 'tags-id',
          type: 'multi_select',
          multi_select: [{ name: 'shopping' }],
        },
      },
    };

    const task = parseNotionPageToTask(page);
    expect(task).toEqual({
      name: 'Buy groceries',
      completed: false,
      date: '2026-08-25',
      time: undefined,
      duration: undefined,
      priority: Priority.HIGH,
      tags: ['shopping'],
      description: undefined,
      link: undefined,
      calendarEventId: undefined,
      log: undefined,
      recurrenceRule: undefined,
    });
  });

  it('buildNotionProperties converts Task to Notion API properties', () => {
    const task: Task = {
      name: 'Call dentist',
      completed: true,
      date: '2026-08-30',
      time: '14:00',
      duration: '1h',
      priority: Priority.URGENT,
      tags: ['health'],
    };

    const props = buildNotionProperties(task);
    expect(props['Task Name']?.title[0].text.content).toBe('Call dentist');
    expect(props.Completed.checkbox).toBe(true);
    expect(props.Date.date?.start).toBe('2026-08-30');
    expect(props.Time.rich_text[0].text.content).toBe('14:00');
    expect(props.Priority.select?.name).toBe('urgent');
    expect(props.Tags.multi_select).toEqual([{ name: 'health' }]);
  });
});

describe('NotionTaskStore (OSS)', () => {
  const realFetch = globalThis.fetch;
  const realTimezone = process.env.TIMEZONE;
  let urls: string[] = [];

  afterEach(() => {
    globalThis.fetch = realFetch;
    if (realTimezone === undefined) delete process.env.TIMEZONE;
    else process.env.TIMEZONE = realTimezone;
  });

  const makeProvider = (results: NotionPageResponse[] = []) => {
    urls = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return new Response(JSON.stringify({ results, has_more: false }), {
        status: 200,
      });
    }) as typeof fetch;
    return new NotionTaskStore({
      databaseId: '2e37f6a9e14a4c4983056024982a5c10',
      accessToken: 'ntn_test_token',
    });
  };

  const page = (
    id: string,
    name: string,
    completed: boolean,
    tags: string[],
  ): NotionPageResponse => ({
    id,
    archived: false,
    properties: {
      'Task Name': {
        id: 'title',
        type: 'title',
        title: [{ type: 'text', text: { content: name } }],
      },
      Completed: { id: 'done', type: 'checkbox', checkbox: completed },
      Tags: {
        id: 'tags',
        type: 'multi_select',
        multi_select: tags.map((tag) => ({ name: tag })),
      },
    },
  });

  it('gives the tags of the open tasks, sorted, and the timezone from TIMEZONE', async () => {
    process.env.TIMEZONE = 'Asia/Taipei';
    const provider = makeProvider([
      page('1', 'Open', false, ['zeta', 'alpha']),
      page('2', 'Done', true, ['hidden']),
    ]);

    const { metadata, taskData } = await provider.queryTasks();

    expect(metadata.tags).toEqual(['alpha', 'zeta']);
    expect(metadata.timezone).toBe('Asia/Taipei');
    expect(taskData.completed.map((t) => t.name)).toEqual(['Done']);
  });

  it('refuses an invalid task before it sends anything to Notion', async () => {
    const provider = makeProvider();
    const bad: Task = { name: 'x', completed: false, tags: [], date: 'bad' };

    await expect(
      provider.saveTasks(
        { uncompleted: [bad], completed: [] },
        { timezone: 'UTC' },
      ),
    ).rejects.toThrow('Cannot save tasks: 1 tasks are invalid.');
    expect(urls).toEqual([]);
  });

  it('refuses a save without a timezone before it sends anything', async () => {
    const provider = makeProvider();

    await expect(
      provider.saveTasks({ uncompleted: [], completed: [] }, {}),
    ).rejects.toThrow('User timezone is not set in metadata.');
    expect(urls).toEqual([]);
  });
});

const DB = '2e37f6a9e14a4c4983056024982a5c10';

type Schema = Record<string, { type: string }>;

/** A fake Notion API. It keeps the requests, in order, with their bodies. */
const fakeNotion = ({
  schema = { 'Task Name': { type: 'title' } },
  pages = [],
  failOn,
}: {
  schema?: Schema;
  pages?: NotionPageResponse[];
  failOn?: (method: string, path: string) => boolean;
} = {}) => {
  const requests: {
    method: string;
    path: string;
    body?: { properties?: Record<string, unknown> };
  }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).replace('https://api.notion.com/v1', '');
    const method = init?.method ?? 'GET';
    requests.push({
      method,
      path,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    if (failOn?.(method, path)) {
      return new Response(JSON.stringify({ message: 'boom' }), { status: 500 });
    }
    if (path.endsWith('/query')) {
      return Response.json({ results: pages, has_more: false });
    }
    if (path.startsWith('/databases/')) {
      return Response.json({ id: DB, properties: schema });
    }
    return Response.json({ id: 'page-new', properties: {} });
  }) as unknown as typeof fetch;
  return { requests, restore: () => (globalThis.fetch = realFetch) };
};

const storeOf = (extra: Partial<NotionStoreParams> = {}) =>
  new NotionTaskStore({
    databaseId: DB,
    accessToken: 'ntn_test_token',
    ...extra,
  });

const recordingMetadata = (initial: Record<string, unknown> = {}) => {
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

const openTask = (overrides: Partial<Task> = {}): Task => ({
  name: 'Write report',
  completed: false,
  tags: [],
  ...overrides,
});

describe('NotionTaskStore with a MetadataStore', () => {
  let notion: ReturnType<typeof fakeNotion>;
  afterEach(() => notion?.restore());

  const page = (
    id: string,
    name: string,
    tags: string[],
  ): NotionPageResponse => ({
    id,
    archived: false,
    properties: {
      'Task Name': {
        id: 't',
        type: 'title',
        title: [{ type: 'text', text: { content: name } }],
      },
      Completed: { id: 'c', type: 'checkbox', checkbox: false },
      Tags: {
        id: 'g',
        type: 'multi_select',
        multi_select: tags.map((name) => ({ name })),
      },
    },
  });

  it('keeps the stored fields and takes the tags from the pages', async () => {
    notion = fakeNotion({ pages: [page('1', 'Edited', ['new'])] });
    const { store } = recordingMetadata({
      tags: ['old'],
      last_synced: '2026-01-01T00:00:00.000Z',
    });

    const { metadata } = await storeOf({ metadata: store }).queryTasks();

    expect(metadata).toEqual({
      timezone: 'Asia/Taipei',
      tags: ['new'],
      last_synced: '2026-01-01T00:00:00.000Z',
    });
  });

  it('wraps a failing metadata read in the retrieval message', async () => {
    notion = fakeNotion();
    const failing: MetadataStore = {
      get: async () => {
        throw new Error('db down');
      },
      set: async () => {},
      init: async () => {},
    };

    await expect(storeOf({ metadata: failing }).queryTasks()).rejects.toThrow(
      'Failed to retrieve tasks from Notion: db down',
    );
  });

  it('saves the metadata after the Notion writes, with the sorted tags and a sync time', async () => {
    notion = fakeNotion();
    const { store, calls, saved } = recordingMetadata();

    await storeOf({ metadata: store }).saveTasks(
      { uncompleted: [openTask({ tags: ['zeta', 'alpha'] })], completed: [] },
      { timezone: 'UTC' },
    );

    expect(notion.requests.some((r) => r.path === '/pages')).toBe(true);
    expect(calls).toEqual(['set']);
    expect(saved[0].tags).toEqual(['alpha', 'zeta']);
    expect(Number.isNaN(Date.parse(String(saved[0].last_synced)))).toBe(false);
  });

  it('does not save the metadata when validation fails, the timezone is missing or Notion fails', async () => {
    const { store, calls } = recordingMetadata();

    notion = fakeNotion();
    await expect(
      storeOf({ metadata: store }).saveTasks(
        { uncompleted: [openTask({ date: 'bad' })], completed: [] },
        { timezone: 'UTC' },
      ),
    ).rejects.toThrow('Cannot save tasks');
    await expect(
      storeOf({ metadata: store }).saveTasks(
        { uncompleted: [openTask()], completed: [] },
        {},
      ),
    ).rejects.toThrow('User timezone is not set');
    expect(notion.requests).toEqual([]);
    notion.restore();

    notion = fakeNotion({
      failOn: (m, path) => m === 'POST' && path === '/pages',
    });
    await expect(
      storeOf({ metadata: store }).saveTasks(
        { uncompleted: [openTask()], completed: [] },
        { timezone: 'UTC' },
      ),
    ).rejects.toThrow('Failed to save tasks to Notion');

    expect(calls).toEqual([]);
  });

  it('initializes the metadata after the schema calls, and not when they fail', async () => {
    notion = fakeNotion();
    const ok = recordingMetadata();
    const result = await storeOf({ metadata: ok.store }).initTasks();
    expect(result).toBeUndefined();
    expect(ok.calls).toEqual(['init']);
    notion.restore();

    notion = fakeNotion({ failOn: () => true });
    const failed = recordingMetadata();
    await expect(
      storeOf({ metadata: failed.store }).initTasks(),
    ).rejects.toThrow('Failed to initialize Notion storage');
    expect(failed.calls).toEqual([]);
  });

  it('names the user in its log lines when given, and not otherwise', async () => {
    const lines: string[] = [];
    const spy = spyOn(logger, 'infoWithContext').mockImplementation((p) => {
      lines.push(JSON.stringify(p));
    });
    try {
      notion = fakeNotion();
      await storeOf({ userId: 31 }).saveTasks(
        { uncompleted: [], completed: [] },
        { timezone: 'UTC' },
      );
      await storeOf().saveTasks(
        { uncompleted: [], completed: [] },
        { timezone: 'UTC' },
      );
    } finally {
      spy.mockRestore();
    }

    const saves = lines.filter((l) => l.includes('NOTION_SAVE_TASKS'));
    expect(saves[0]).toContain('"userId":31');
    expect(saves[1]).not.toContain('userId');
  });
});

describe('the title column', () => {
  let notion: ReturnType<typeof fakeNotion>;
  afterEach(() => notion?.restore());

  const created = () =>
    notion.requests.find((r) => r.method === 'POST' && r.path === '/pages')
      ?.body?.properties ?? {};

  it('uses defaultTitleKey when the schema has no title property, and Task Name when it is not given', async () => {
    notion = fakeNotion({ schema: {} });
    await storeOf({ defaultTitleKey: 'Task' }).saveTasks(
      { uncompleted: [openTask()], completed: [] },
      { timezone: 'UTC' },
    );
    expect(Object.keys(created())).toContain('Task');
    notion.restore();

    notion = fakeNotion({ schema: {} });
    await storeOf().saveTasks(
      { uncompleted: [openTask()], completed: [] },
      { timezone: 'UTC' },
    );
    expect(Object.keys(created())).toContain('Task Name');
  });

  it('uses the title property of the schema, whatever it is called', async () => {
    notion = fakeNotion({ schema: { Aufgabe: { type: 'title' } } });
    await storeOf({ defaultTitleKey: 'Task' }).saveTasks(
      { uncompleted: [openTask()], completed: [] },
      { timezone: 'UTC' },
    );

    expect(Object.keys(created())).toContain('Aufgabe');
  });

  it('defaults buildNotionProperties to the same key', () => {
    expect(Object.keys(buildNotionProperties(openTask()))).toContain(
      'Task Name',
    );
    expect(Object.keys(buildNotionProperties(openTask(), 'Task'))).toContain(
      'Task',
    );
  });

  it('reads a page whose title is called Name when another column is called Task', () => {
    const parsed = parseNotionPageToTask({
      id: 'p',
      archived: false,
      properties: {
        Name: {
          id: 'n',
          type: 'title',
          title: [{ type: 'text', text: { content: 'The real title' } }],
        },
        Task: {
          id: 'x',
          type: 'rich_text',
          rich_text: [{ type: 'text', text: { content: 'not the title' } }],
        },
        Completed: { id: 'c', type: 'checkbox', checkbox: false },
      },
    } as unknown as NotionPageResponse);

    expect(parsed?.name).toBe('The real title');
  });
});
