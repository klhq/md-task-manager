import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Hono } from 'hono';
import {
  describeWebhookCheckScenarios,
  sign,
} from '../testUtils/webhookScenarios.js';
import { createVerifyGithubWebhook } from './verifyGithubWebhook.js';

const SECRET = 'oss-secret';
const saved = process.env.GITHUB_WEBHOOK_SECRET;

beforeEach(() => {
  process.env.GITHUB_WEBHOOK_SECRET = SECRET;
});
afterEach(() => {
  if (saved === undefined) delete process.env.GITHUB_WEBHOOK_SECRET;
  else process.env.GITHUB_WEBHOOK_SECRET = saved;
});

// The check reads the secret on each request, so the one middleware is used
// with and without a secret.
const withoutSecret =
  (inner: ReturnType<typeof createVerifyGithubWebhook>) =>
  async (c: Parameters<typeof inner>[0], next: Parameters<typeof inner>[1]) => {
    delete process.env.GITHUB_WEBHOOK_SECRET;
    return inner(c, next);
  };

const harnessFor =
  (events: string[], refused: string, accepted: string) => async () => {
    const verify = createVerifyGithubWebhook({ events });
    return {
      secret: SECRET,
      verify,
      verifyWithoutSecret: withoutSecret(verify),
      accepted,
      refused,
      wrongLengthStatus: 401,
    };
  };

describeWebhookCheckScenarios(
  'createVerifyGithubWebhook({ events: [push] })',
  harnessFor(['push'], 'installation', 'push'),
);

for (const accepted of ['push', 'installation', 'installation_repositories']) {
  describeWebhookCheckScenarios(
    `createVerifyGithubWebhook with ${accepted} among three events`,
    harnessFor(
      ['push', 'installation', 'installation_repositories'],
      'star',
      accepted,
    ),
  );
}

describe('createVerifyGithubWebhook', () => {
  const BODY = '{"zen":"Keep it logically awesome."}';

  const appFor = (verify: ReturnType<typeof createVerifyGithubWebhook>) => {
    const app = new Hono<{
      Variables: { parsedBody: unknown; githubEvent: string };
    }>();
    app.onError((_err, c) => c.json({}, 500));
    app.post('/hook', verify, (c) =>
      c.json({ event: c.get('githubEvent'), body: c.get('parsedBody') }),
    );
    return app;
  };

  it('leaves the event of the request for the route', async () => {
    const app = appFor(createVerifyGithubWebhook({ events: ['push', 'ping'] }));

    const res = await app.request('/hook', {
      method: 'POST',
      headers: {
        'x-hub-signature-256': sign(BODY, SECRET),
        'x-github-event': 'ping',
      },
      body: BODY,
    });

    expect(await res.json()).toEqual({ event: 'ping', body: JSON.parse(BODY) });
  });

  it('takes a digest with no sha256= prefix', async () => {
    const app = appFor(createVerifyGithubWebhook({ events: ['push'] }));

    const res = await app.request('/hook', {
      method: 'POST',
      headers: {
        'x-hub-signature-256': sign(BODY, SECRET).replace('sha256=', ''),
        'x-github-event': 'push',
      },
      body: BODY,
    });

    expect(res.status).toBe(200);
  });

  it('reads the secret when the request comes, not when it is built', async () => {
    delete process.env.GITHUB_WEBHOOK_SECRET;
    const app = appFor(createVerifyGithubWebhook({ events: ['push'] }));
    process.env.GITHUB_WEBHOOK_SECRET = 'set-later';

    const res = await app.request('/hook', {
      method: 'POST',
      headers: {
        'x-hub-signature-256': sign(BODY, 'set-later'),
        'x-github-event': 'push',
      },
      body: BODY,
    });

    expect(res.status).toBe(200);
  });

  it('takes the secret from the function it is given', async () => {
    const app = appFor(
      createVerifyGithubWebhook({ events: ['push'], secret: () => 'given' }),
    );

    const res = await app.request('/hook', {
      method: 'POST',
      headers: {
        'x-hub-signature-256': sign(BODY, 'given'),
        'x-github-event': 'push',
      },
      body: BODY,
    });

    expect(res.status).toBe(200);
  });
});
