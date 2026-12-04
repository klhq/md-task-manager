import { describe, expect, it } from 'bun:test';
import { Hono } from 'hono';
import { githubWebhookHandler } from './githubWebhook.js';

const BOT = { id: 'bot' };

type Handle = (payload: unknown, event: string, bot: unknown) => Promise<void>;

const appWith = (handle: Handle, event: string | undefined = 'push') => {
  const app = new Hono<{
    Variables: { parsedBody: unknown; githubEvent: string | undefined };
  }>();
  app.onError((err, c) => c.json({ error: err.message }, 500));
  app.post(
    '/hook',
    async (c, next) => {
      c.set('parsedBody', { action: 'deleted' });
      c.set('githubEvent', event);
      await next();
    },
    (c) => githubWebhookHandler(c, BOT, handle),
  );
  return app;
};

describe('githubWebhookHandler', () => {
  it('passes the parsed body, the event and the bot to the handler and answers success', async () => {
    const calls: unknown[][] = [];

    const res = await appWith(async (...args) => {
      calls.push(args);
    }, 'installation').request('/hook', { method: 'POST' });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(calls).toEqual([[{ action: 'deleted' }, 'installation', BOT]]);
  });

  it('lets an error of the handler reach the error handler', async () => {
    const res = await appWith(async () => {
      throw new Error('boom');
    }).request('/hook', { method: 'POST' });

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'boom' });
  });

  it('answers only after the handler is done', async () => {
    const order: string[] = [];

    await appWith(async () => {
      await Promise.resolve();
      order.push('handled');
    }).request('/hook', { method: 'POST' });
    order.push('answered');

    expect(order).toEqual(['handled', 'answered']);
  });
});
