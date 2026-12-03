/**
 * A small fake of the Google Sheets values API for tests. It answers the
 * A1-style ranges the Sheets code uses ("A1:L", "A1:L1", "A3:L12", with or
 * without a quoted tab name) and returns booleans as TRUE and FALSE, as Sheets
 * does.
 */
export interface FakeSheetsApi {
  /** The cells of the sheet. A test sets this to arrange the sheet. */
  rows: string[][];
  /** Every URL the code asked for, in order. */
  requests: string[];
  /** Make every request fail with this status. */
  failWith: number | null;
  install(): void;
  restore(): void;
}

export const createFakeSheetsApi = (): FakeSheetsApi => {
  const originalFetch = globalThis.fetch;
  const api: FakeSheetsApi = {
    rows: [],
    requests: [],
    failWith: null,
    install() {
      api.rows = [];
      api.requests = [];
      api.failWith = null;
      globalThis.fetch = (async (
        input: RequestInfo | URL,
        init?: RequestInit,
      ) => {
        const url = String(input);
        api.requests.push(url);
        if (api.failWith) return new Response('{}', { status: api.failWith });

        const range = decodeURIComponent(url)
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
            api.rows[first + i] = row.map((cell) =>
              typeof cell === 'boolean'
                ? String(cell).toUpperCase()
                : String(cell),
            );
          });
          return Response.json({});
        }
        if (method === 'POST') {
          for (let i = first; i < Math.min(api.rows.length, last); i++) {
            api.rows[i] = [];
          }
          return Response.json({});
        }
        const slice = api.rows.slice(first, Math.min(api.rows.length, last));
        while (slice.length && slice[slice.length - 1].every((c) => c === '')) {
          slice.pop();
        }
        return Response.json(slice.length ? { values: slice } : {});
      }) as typeof fetch;
    },
    restore() {
      globalThis.fetch = originalFetch;
    },
  };
  return api;
};
