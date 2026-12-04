import { afterAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Hono } from 'hono';
import { ALLOWED_USERS } from './core/config.js';
import { AppError } from './core/error.js';
import {
  describeFileMatchScenarios,
  describePushScenarios,
} from './testUtils/pushScenarios.js';
import {
  createPushWorld,
  createRecordingBot,
  type PushWorld,
  TASK_PATH,
} from './testUtils/pushWorld.js';
import { sign } from './testUtils/webhookScenarios.js';

// mock.module outlives this file, so the real module is kept to be put back in
// afterAll.
const realModules = {
  './clients/github.js': { ...(await import('./clients/github.js')) },
};

let world: PushWorld;
let watchedPath = TASK_PATH;
mock.module('./clients/github.js', () => ({
  ...realModules['./clients/github.js'],
  getGitHubFileAccess: () => world.access(watchedPath),
}));

const USER_ID = 1001;
ALLOWED_USERS.unshift(USER_ID);
const SECRET = 'oss-webhook-secret';
const savedSecret = process.env.GITHUB_WEBHOOK_SECRET;
process.env.GITHUB_WEBHOOK_SECRET = SECRET;

const { calendarOps, githubWebhook, verifyGithubWebhook } = await import(
  './container.js'
);
const { githubWebhookHandler } = await import('./routes/githubWebhook.js');

afterAll(() => {
  ALLOWED_USERS.splice(ALLOWED_USERS.indexOf(USER_ID), 1);
  if (savedSecret === undefined) delete process.env.GITHUB_WEBHOOK_SECRET;
  else process.env.GITHUB_WEBHOOK_SECRET = savedSecret;
  for (const [path, real] of Object.entries(realModules)) {
    mock.module(path, () => real);
  }
});

beforeEach(() => {
  calendarOps.clear(USER_ID);
});

/** The route as app.ts registers it, called with a real signed request. */
const deliver = async (
  event: string,
  body: unknown,
  secret: string | undefined = SECRET,
) => {
  const { bot, sent } = createRecordingBot();
  const app = new Hono();
  app.onError((err, c) =>
    c.json(
      {},
      (err instanceof AppError ? err.statusCode : 500) as 400 | 401 | 500,
    ),
  );
  app.post('/hook', verifyGithubWebhook, (c) =>
    githubWebhookHandler(c, bot as never, githubWebhook),
  );
  const raw = JSON.stringify(body);
  const res = await app.request('/hook', {
    method: 'POST',
    headers: {
      'x-github-event': event,
      ...(secret ? { 'x-hub-signature-256': sign(raw, secret) } : {}),
    },
    body: raw,
  });
  return { res, sent };
};

describe('the oss webhook, built as app.ts builds it', () => {
  const harness = (label: string, describeFn: typeof describePushScenarios) =>
    describeFn(label, () => ({
      userId: USER_ID,
      push: async (pushWorld, commits, options) => {
        world = pushWorld;
        watchedPath = options?.watchedPath ?? TASK_PATH;
        const { res, sent } = await deliver('push', pushWorld.payload(commits));
        expect(res.status).toBe(200);
        return { sent, opsOf: (id) => calendarOps.get(id) };
      },
    }));

  harness('through the container', describePushScenarios);
  harness('through the container', describeFileMatchScenarios);

  it('refuses an event that only pro handles', async () => {
    const { res, sent } = await deliver('installation', {
      action: 'deleted',
    });

    expect(res.status).toBe(400);
    expect(sent).toEqual([]);
  });

  it('refuses a push that is not signed by the secret', async () => {
    world = createPushWorld();
    const { res, sent } = await deliver('push', world.payload([]), 'forged');

    expect(res.status).toBe(401);
    expect(sent).toEqual([]);
  });
});
