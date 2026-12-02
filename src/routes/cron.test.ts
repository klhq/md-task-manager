import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  mock,
  setSystemTime,
} from 'bun:test';
import type { Bot } from 'grammy';
import type { Context } from 'hono';
import type { BotContext } from '../middlewares/session.js';
import {
  createRecordingTaskService,
  createTask,
  installFakeStorage,
  restoreStorageFactory,
} from '../testUtils/fakes.js';

// The handler notifies the first allowed user. The list is read from the
// environment when config.ts loads, so the test replaces it.
const NOTIFIED_USER = 777;
const CONFIG_MODULE = '../core/config.js';
const realConfig = { ...(await import(CONFIG_MODULE)) };
mock.module(CONFIG_MODULE, () => ({
  ...realConfig,
  ALLOWED_USERS: [NOTIFIED_USER],
}));

const storage = await installFakeStorage();
const { createCronHandler } = await import('./cron.js');
const { createSingleUserTaskService } = await import(
  '../services/taskService.js'
);

interface JsonCall {
  body: unknown;
  status: number | undefined;
}

const createFakeContext = () => {
  const calls: JsonCall[] = [];
  const c = {
    json: (body: unknown, status?: number) => {
      calls.push({ body, status });
      return { body, status };
    },
  };
  return { c: c as unknown as Context, calls };
};

const createFakeBot = () => {
  const sent: Array<{ chatId: number; text: string; options: unknown }> = [];
  const bot = {
    api: {
      sendMessage: async (chatId: number, text: string, options: unknown) => {
        sent.push({ chatId, text, options });
      },
    },
  };
  return { bot: bot as unknown as Bot<BotContext>, sent };
};

beforeEach(() => {
  storage.reset();
  setSystemTime(new Date('2026-06-15T10:00:00Z'));
});
afterEach(() => setSystemTime());
afterAll(() => {
  restoreStorageFactory();
  mock.module(CONFIG_MODULE, () => realConfig);
});

describe('cron handler (characterization)', () => {
  it('skips the notification when no timezone is stored', async () => {
    storage.seed({ uncompleted: [createTask()], metadata: {} });
    const { c, calls } = createFakeContext();
    const { bot, sent } = createFakeBot();

    await createCronHandler({ tasks: createSingleUserTaskService() })(c, bot);

    expect(calls).toEqual([
      { body: { success: true, message: 'Timezone not set' }, status: 200 },
    ]);
    expect(sent).toEqual([]);
  });

  it('skips the notification when nothing is due today', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Later', date: '2026-07-01' })],
      metadata: { timezone: 'UTC' },
    });
    const { c, calls } = createFakeContext();
    const { bot, sent } = createFakeBot();

    await createCronHandler({ tasks: createSingleUserTaskService() })(c, bot);

    expect(calls).toEqual([
      { body: { success: true, message: 'No tasks for today' }, status: 200 },
    ]);
    expect(sent).toEqual([]);
  });

  it('sends the daily reminder to the first allowed user', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'DueToday', date: '2026-06-15' }),
        createTask({ name: 'DueTomorrow', date: '2026-06-16' }),
      ],
      metadata: { timezone: 'UTC' },
    });
    const { c, calls } = createFakeContext();
    const { bot, sent } = createFakeBot();

    await createCronHandler({ tasks: createSingleUserTaskService() })(c, bot);

    expect(sent).toHaveLength(1);
    expect(sent[0].chatId).toBe(NOTIFIED_USER);
    expect(sent[0].text).toContain('🔔');
    expect(sent[0].text).toContain('Daily Reminder');
    expect(sent[0].text).toContain('DueToday');
    expect(sent[0].text).not.toContain('DueTomorrow');
    expect(sent[0].options).toEqual({ parse_mode: 'MarkdownV2' });
    expect(calls).toEqual([
      { body: { success: true, notified: NOTIFIED_USER }, status: 200 },
    ]);
  });
});

describe('createCronHandler', () => {
  it('queries tasks for the user it notifies', async () => {
    const { service, queries } = createRecordingTaskService({
      metadata: { timezone: 'UTC' },
    });
    const { c } = createFakeContext();
    const { bot } = createFakeBot();

    await createCronHandler({ tasks: service })(c, bot);

    expect(queries).toEqual([NOTIFIED_USER]);
  });
});
