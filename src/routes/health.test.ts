import { describe, expect, it } from 'bun:test';
import { Hono } from 'hono';
import { healthHandler } from './health.js';

describe('oss healthHandler', () => {
  it('answers ok with the message of the bot and the time', async () => {
    const app = new Hono();
    app.get('/api', healthHandler);

    const res = await app.request('/api');
    const body = (await res.json()) as {
      status: string;
      message: string;
      timestamp: string;
    };

    expect(res.status).toBe(200);
    expect(body.status).toBe('ok');
    expect(body.message).toBe(MESSAGE);
    expect(new Date(body.timestamp).toISOString()).toBe(body.timestamp);
  });
});

const MESSAGE = 'Bot webhook server is running';
