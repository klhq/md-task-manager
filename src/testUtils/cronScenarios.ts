import { describe, expect, it } from 'bun:test';
import { Hono, type MiddlewareHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { AppError } from '../core/error.js';

/**
 * What a bot's check on the cron route has to do, written once so the oss and
 * the pro check run the same requests.
 */
export interface CronHarness {
  secret: string;
  /** The check under test. */
  verify: MiddlewareHandler;
  /** The same check, built when no secret is configured. */
  verifyWithoutSecret: MiddlewareHandler;
}

const appWith = (verify: MiddlewareHandler) => {
  const app = new Hono();
  app.onError((err, c) => {
    const status = (
      err instanceof AppError ? err.statusCode : 500
    ) as ContentfulStatusCode;
    return c.json({ error: err.message }, status);
  });
  app.get('/cron', verify, (c) => c.json({ reached: true }));
  return app;
};

export const describeCronCheckScenarios = (
  label: string,
  makeHarness: () => Promise<CronHarness>,
) => {
  const get = async (verify: MiddlewareHandler, authorization?: string) => {
    const res = await appWith(verify).request('/cron', {
      headers: authorization ? { authorization } : {},
    });
    return { status: res.status, json: (await res.json()) as unknown };
  };

  describe(`${label}: the cron check`, () => {
    it('lets the secret through as a bearer token', async () => {
      const h = await makeHarness();

      const res = await get(h.verify, `Bearer ${h.secret}`);

      expect(res).toEqual({ status: 200, json: { reached: true } });
    });

    it.each([
      ['another token', (s: string) => `Bearer ${s.slice(0, -1)}!`],
      ['a shorter token', (s: string) => `Bearer ${s.slice(1)}`],
      ['a longer token', (s: string) => `Bearer ${s}${s}`],
      ['another scheme', (s: string) => `Basic ${s}`],
      ['no scheme', (s: string) => s],
      ['an empty token', () => 'Bearer '],
    ])('answers 401 to %s', async (_name, header) => {
      const h = await makeHarness();

      const res = await get(h.verify, header(h.secret));

      expect(res).toEqual({ status: 401, json: { error: 'Unauthorized' } });
    });

    it('answers 401 to a request with no header', async () => {
      const h = await makeHarness();

      const res = await get(h.verify);

      expect(res).toEqual({ status: 401, json: { error: 'Unauthorized' } });
    });

    it('answers 401 to everything when no secret is configured', async () => {
      const h = await makeHarness();

      for (const header of [
        `Bearer ${h.secret}`,
        'Bearer undefined',
        'Bearer ',
        undefined,
      ]) {
        const res = await get(h.verifyWithoutSecret, header);

        expect(res.status).toBe(401);
      }
    });
  });
};
