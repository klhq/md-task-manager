import { describe, expect, it } from 'bun:test';
import { createHmac } from 'node:crypto';
import { Hono, type MiddlewareHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { AppError } from '../core/error.js';

/**
 * What a bot's GitHub webhook check has to do, written once so the oss and the
 * pro check run the same requests. A host gives the middleware it builds, the
 * secret that middleware was built with, and the events it accepts.
 */
export interface WebhookHarness {
  secret: string;
  /** The check under test. */
  verify: MiddlewareHandler;
  /** The same check, built when no secret is configured. */
  verifyWithoutSecret: MiddlewareHandler;
  /** An event the check lets through. */
  accepted: string;
  /** An event the check answers 400 to. */
  refused: string;
  /** The status that a signature of the wrong length ends in. */
  wrongLengthStatus: number;
}

export const sign = (body: string, secret: string): string =>
  `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

const appWith = (verify: MiddlewareHandler) => {
  const app = new Hono<{
    Variables: { parsedBody: unknown; githubEvent: string | undefined };
  }>();
  app.onError((err, c) => {
    const status = (
      err instanceof AppError ? err.statusCode : 500
    ) as ContentfulStatusCode;
    return c.json({ error: err.message }, status);
  });
  app.post('/hook', verify, (c) =>
    c.json({ parsed: c.get('parsedBody'), event: c.get('githubEvent') }),
  );
  return app;
};

const BODY = JSON.stringify({ ref: 'refs/heads/main', commits: [] });

export const describeWebhookCheckScenarios = (
  label: string,
  makeHarness: () => Promise<WebhookHarness>,
) => {
  const post = async (
    verify: MiddlewareHandler,
    headers: Record<string, string>,
    body = BODY,
  ) => {
    const res = await appWith(verify).request('/hook', {
      method: 'POST',
      headers,
      body,
    });
    return { status: res.status, json: (await res.json()) as unknown };
  };

  describe(`${label}: the webhook check`, () => {
    it('lets a signed request through with the parsed body', async () => {
      const h = await makeHarness();

      const res = await post(h.verify, {
        'x-hub-signature-256': sign(BODY, h.secret),
        'x-github-event': h.accepted,
      });

      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({ parsed: JSON.parse(BODY) });
    });

    it('answers 401 to a signature made with another secret', async () => {
      const h = await makeHarness();

      const res = await post(h.verify, {
        'x-hub-signature-256': sign(BODY, 'another-secret'),
        'x-github-event': h.accepted,
      });

      expect(res).toEqual({
        status: 401,
        json: { error: 'Invalid signature' },
      });
    });

    it('answers 401 to a signature of a body that was changed', async () => {
      const h = await makeHarness();

      const res = await post(
        h.verify,
        {
          'x-hub-signature-256': sign(BODY, h.secret),
          'x-github-event': h.accepted,
        },
        JSON.stringify({ ref: 'refs/heads/other' }),
      );

      expect(res.status).toBe(401);
    });

    it('answers 401 to a request with no signature', async () => {
      const h = await makeHarness();

      const res = await post(h.verify, { 'x-github-event': h.accepted });

      expect(res).toEqual({
        status: 401,
        json: { error: 'Invalid signature' },
      });
    });

    it('answers 401 to everything when no secret is configured', async () => {
      const h = await makeHarness();

      const res = await post(h.verifyWithoutSecret, {
        'x-hub-signature-256': sign(BODY, h.secret),
        'x-github-event': h.accepted,
      });

      expect(res.status).toBe(401);
    });

    it('answers 400 to a signed request of an event it does not take', async () => {
      const h = await makeHarness();

      const res = await post(h.verify, {
        'x-hub-signature-256': sign(BODY, h.secret),
        'x-github-event': h.refused,
      });

      expect(res).toEqual({
        status: 400,
        json: { error: `Unsupported event type: ${h.refused}` },
      });
    });

    it('answers 400 to a signed request with no event', async () => {
      const h = await makeHarness();

      const res = await post(h.verify, {
        'x-hub-signature-256': sign(BODY, h.secret),
      });

      expect(res.status).toBe(400);
    });

    it('checks the signature before the event', async () => {
      const h = await makeHarness();

      const res = await post(h.verify, {
        'x-hub-signature-256': sign(BODY, 'another-secret'),
        'x-github-event': h.refused,
      });

      expect(res.status).toBe(401);
    });

    it('ends a signature of the wrong length the way the host does today', async () => {
      const h = await makeHarness();

      for (const signature of ['sha256=abcd', `${sign(BODY, h.secret)}00`]) {
        const res = await post(h.verify, {
          'x-hub-signature-256': signature,
          'x-github-event': h.accepted,
        });

        expect(res.status).toBe(h.wrongLengthStatus);
      }
    });
  });
};
