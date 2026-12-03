import { describe, expect, it } from 'bun:test';
import {
  archivePage,
  createPage,
  fetchAllDatabasePages,
  isValidDatabaseId,
  isValidNotionToken,
  normalizeDatabaseId,
  queryDatabase,
  retrieveDatabase,
  updateDatabaseSchema,
  updatePageProperties,
} from './notion.js';

describe('Notion client helpers (OSS)', () => {
  it('normalizes standard 32-character hex ID', () => {
    const raw = 'a1b2c3d4e5f678901234567890abcdef';
    expect(normalizeDatabaseId(raw)).toBe('a1b2c3d4e5f678901234567890abcdef');
  });

  it('normalizes 36-character UUID with dashes', () => {
    const uuid = 'a1b2c3d4-e5f6-7890-1234-567890abcdef';
    expect(normalizeDatabaseId(uuid)).toBe('a1b2c3d4e5f678901234567890abcdef');
  });

  it('extracts database ID from full Notion URL', () => {
    const url =
      'https://www.notion.so/myworkspace/My-Tasks-a1b2c3d4e5f678901234567890abcdef?v=123';
    expect(normalizeDatabaseId(url)).toBe('a1b2c3d4e5f678901234567890abcdef');
  });

  it('validates database IDs', () => {
    expect(isValidDatabaseId('a1b2c3d4e5f678901234567890abcdef')).toBe(true);
    expect(isValidDatabaseId('a1b2c3d4-e5f6-7890-1234-567890abcdef')).toBe(
      true,
    );
    expect(isValidDatabaseId('invalid-id')).toBe(false);
  });

  it('validates notion tokens', () => {
    expect(isValidNotionToken('ntn_1234567890abcdef1234567890')).toBe(true);
    expect(isValidNotionToken('secret_1234567890abcdef1234567890')).toBe(true);
    expect(isValidNotionToken('short')).toBe(false);
  });
});

describe('Notion API fetch calls (OSS)', () => {
  it('retrieveDatabase sends correct headers and path', async () => {
    const originalFetch = globalThis.fetch;
    let requestedUrl = '';
    let authHeader = '';

    globalThis.fetch = (async (
      url: string | URL | Request,
      init?: RequestInit,
    ) => {
      requestedUrl = url.toString();
      authHeader =
        (init?.headers as Record<string, string>)?.Authorization || '';
      return new Response(
        JSON.stringify({
          id: '2e37f6a9e14a4c4983056024982a5c10',
          title: [{ type: 'text', text: { content: 'My Tasks' } }],
          properties: {},
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    try {
      const res = await retrieveDatabase(
        '2e37f6a9e14a4c4983056024982a5c10',
        'ntn_test_token',
      );
      expect(requestedUrl).toBe(
        'https://api.notion.com/v1/databases/2e37f6a9e14a4c4983056024982a5c10',
      );
      expect(authHeader).toBe('Bearer ntn_test_token');
      expect(res.id).toBe('2e37f6a9e14a4c4983056024982a5c10');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('updateDatabaseSchema sends PATCH request', async () => {
    const originalFetch = globalThis.fetch;
    let method = '';
    let body = '';

    globalThis.fetch = (async (
      _url: string | URL | Request,
      init?: RequestInit,
    ) => {
      method = init?.method || '';
      body = init?.body as string;
      return new Response(
        JSON.stringify({
          id: '2e37f6a9e14a4c4983056024982a5c10',
          properties: {},
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    try {
      await updateDatabaseSchema(
        '2e37f6a9e14a4c4983056024982a5c10',
        { Completed: { type: 'checkbox', checkbox: {} } },
        'ntn_test_token',
      );
      expect(method).toBe('PATCH');
      expect(JSON.parse(body)).toEqual({
        properties: { Completed: { checkbox: {} } },
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('queryDatabase sends POST request with query payload', async () => {
    const originalFetch = globalThis.fetch;
    let requestedUrl = '';
    let body = '';

    globalThis.fetch = (async (
      url: string | URL | Request,
      init?: RequestInit,
    ) => {
      requestedUrl = url.toString();
      body = init?.body as string;
      return new Response(
        JSON.stringify({
          results: [],
          next_cursor: null,
          has_more: false,
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    try {
      await queryDatabase(
        '2e37f6a9e14a4c4983056024982a5c10',
        'ntn_test_token',
        { page_size: 50 },
      );
      expect(requestedUrl).toBe(
        'https://api.notion.com/v1/databases/2e37f6a9e14a4c4983056024982a5c10/query',
      );
      expect(JSON.parse(body)).toEqual({ page_size: 50 });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('fetchAllDatabasePages paginates until has_more is false', async () => {
    const originalFetch = globalThis.fetch;
    let callCount = 0;

    globalThis.fetch = (async (
      _url: string | URL | Request,
      init?: RequestInit,
    ) => {
      callCount++;
      const body = JSON.parse((init?.body as string) || '{}');

      if (callCount === 1) {
        expect(body.start_cursor).toBeUndefined();
        return new Response(
          JSON.stringify({
            results: [{ id: 'page-1', archived: false, properties: {} }],
            next_cursor: 'cursor-2',
            has_more: true,
          }),
          { status: 200 },
        );
      }

      expect(body.start_cursor).toBe('cursor-2');
      return new Response(
        JSON.stringify({
          results: [{ id: 'page-2', archived: false, properties: {} }],
          next_cursor: null,
          has_more: false,
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    try {
      const pages = await fetchAllDatabasePages(
        '2e37f6a9e14a4c4983056024982a5c10',
        'ntn_test_token',
      );
      expect(callCount).toBe(2);
      expect(pages.length).toBe(2);
      expect(pages[0].id).toBe('page-1');
      expect(pages[1].id).toBe('page-2');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('createPage sends POST request to /pages', async () => {
    const originalFetch = globalThis.fetch;
    let requestedUrl = '';
    let body = '';

    globalThis.fetch = (async (
      url: string | URL | Request,
      init?: RequestInit,
    ) => {
      requestedUrl = url.toString();
      body = init?.body as string;
      return new Response(
        JSON.stringify({
          id: 'new-page-id',
          archived: false,
          properties: {},
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    try {
      const page = await createPage(
        {
          databaseId: '2e37f6a9e14a4c4983056024982a5c10',
          properties: {
            'Task Name': {
              title: [{ text: { content: 'Test task' } }],
            },
          },
        },
        'ntn_test_token',
      );
      expect(requestedUrl).toBe('https://api.notion.com/v1/pages');
      expect(page.id).toBe('new-page-id');
      expect(JSON.parse(body).parent.database_id).toBe(
        '2e37f6a9e14a4c4983056024982a5c10',
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('updatePageProperties sends PATCH request to /pages/{id}', async () => {
    const originalFetch = globalThis.fetch;
    let requestedUrl = '';
    let body = '';

    globalThis.fetch = (async (
      url: string | URL | Request,
      init?: RequestInit,
    ) => {
      requestedUrl = url.toString();
      body = init?.body as string;
      return new Response(
        JSON.stringify({
          id: 'page-123',
          archived: false,
          properties: {},
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    try {
      await updatePageProperties(
        'page-123',
        {
          Completed: { checkbox: true },
        },
        'ntn_test_token',
      );
      expect(requestedUrl).toBe('https://api.notion.com/v1/pages/page-123');
      expect(JSON.parse(body).properties.Completed.checkbox).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('archivePage sends PATCH request with archived: true', async () => {
    const originalFetch = globalThis.fetch;
    let requestedUrl = '';
    let body = '';

    globalThis.fetch = (async (
      url: string | URL | Request,
      init?: RequestInit,
    ) => {
      requestedUrl = url.toString();
      body = init?.body as string;
      return new Response(
        JSON.stringify({
          id: 'page-123',
          archived: true,
          properties: {},
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    try {
      await archivePage('page-123', 'ntn_test_token');
      expect(requestedUrl).toBe('https://api.notion.com/v1/pages/page-123');
      expect(JSON.parse(body).archived).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
