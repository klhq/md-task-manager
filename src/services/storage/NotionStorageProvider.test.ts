import { afterEach, describe, expect, it } from 'bun:test';
import type { NotionPageResponse } from '../../clients/notion.js';
import { Priority, type Task } from '../../core/types.js';
import {
  buildNotionProperties,
  NotionStorageProvider,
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

describe('NotionStorageProvider (OSS)', () => {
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
    return new NotionStorageProvider({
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
