import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Hono } from 'hono';
import { describeCronCheckScenarios } from '../testUtils/cronScenarios.js';
import { createVerifyCron } from './verifyCron.js';

const SECRET = 'oss-cron-secret';
const saved = process.env.CRON_SECRET;

beforeEach(() => {
  process.env.CRON_SECRET = SECRET;
});
afterEach(() => {
  if (saved === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = saved;
});

// The check reads the secret on each request, so the one middleware is used
// with and without a secret.
describeCronCheckScenarios('createVerifyCron', async () => {
  const verify = createVerifyCron();
  return {
    secret: SECRET,
    verify,
    verifyWithoutSecret: async (c, next) => {
      delete process.env.CRON_SECRET;
      return verify(c, next);
    },
  };
});

describe('createVerifyCron', () => {
  const callWith = async (
    verify: ReturnType<typeof createVerifyCron>,
    token: string,
  ) => {
    const app = new Hono();
    app.onError((_err, c) => c.json({}, 401));
    app.get('/cron', verify, (c) => c.json({}));
    const res = await app.request('/cron', {
      headers: { authorization: `Bearer ${token}` },
    });
    return res.status;
  };

  it('reads the secret when the request comes, not when it is built', async () => {
    delete process.env.CRON_SECRET;
    const verify = createVerifyCron();
    process.env.CRON_SECRET = 'set-later';

    expect(await callWith(verify, 'set-later')).toBe(200);
    expect(await callWith(verify, SECRET)).toBe(401);
  });

  it('takes the secret from the function it is given', async () => {
    const verify = createVerifyCron({ secret: () => 'given' });

    expect(await callWith(verify, 'given')).toBe(200);
    expect(await callWith(verify, SECRET)).toBe(401);
  });
});
