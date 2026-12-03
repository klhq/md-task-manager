import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  setSystemTime,
} from 'bun:test';
import type { Bot } from 'grammy';
import type { Context } from 'hono';
import type { Metadata, TaskData } from '../core/types.js';
import type { BotContext } from '../middlewares/session.js';
import { createSingleUserDueUsers } from '../services/dueUsers.js';
import type { TaskService } from '../services/taskService.js';
import {
  createTask,
  installFakeStorage,
  restoreStorageFactory,
} from '../testUtils/fakes.js';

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

const createFakeBot = (failFor: number[] = []) => {
  const sent: Array<{ chatId: number; text: string; options: unknown }> = [];
  const bot = {
    api: {
      sendMessage: async (chatId: number, text: string, options: unknown) => {
        if (failFor.includes(chatId)) throw new Error('blocked by user');
        sent.push({ chatId, text, options });
      },
    },
  };
  return { bot: bot as unknown as Bot<BotContext>, sent };
};

type UserState = { taskData?: Partial<TaskData>; metadata?: Metadata };

/** A TaskService that keeps separate tasks per user, or fails for a user. */
const createPerUserTasks = (users: Record<number, UserState | Error>) => {
  const queries: number[] = [];
  const service: TaskService = {
    query: async (userId) => {
      queries.push(userId);
      const state = users[userId];
      if (state instanceof Error) throw state;
      return structuredClone({
        metadata: state?.metadata ?? {},
        taskData: {
          uncompleted: state?.taskData?.uncompleted ?? [],
          completed: state?.taskData?.completed ?? [],
        },
      });
    },
    save: async () => true,
  };
  return { service, queries };
};

const NOW = new Date('2026-06-15T10:00:00Z');

beforeEach(() => {
  storage.reset();
  setSystemTime(NOW);
});
afterEach(() => setSystemTime());
afterAll(() => restoreStorageFactory());

const run = async (
  tasks: TaskService,
  due: number[],
  failFor: number[] = [],
) => {
  const asked: Date[] = [];
  const { c, calls } = createFakeContext();
  const { bot, sent } = createFakeBot(failFor);
  await createCronHandler({
    tasks,
    dueUsers: async (now) => {
      asked.push(now);
      return due;
    },
  })(c, bot);
  return { body: calls[0].body, status: calls[0].status, sent, asked };
};

describe('cron handler', () => {
  it('asks for the users due at the current time', async () => {
    const { service } = createPerUserTasks({});

    const { asked } = await run(service, []);

    expect(asked).toEqual([NOW]);
  });

  it('does nothing when no user is due', async () => {
    const { service, queries } = createPerUserTasks({});

    const { body, status, sent } = await run(service, []);

    expect(status).toBe(200);
    expect(body).toEqual({
      success: true,
      message: 'No users to notify this hour',
    });
    expect(sent).toEqual([]);
    expect(queries).toEqual([]);
  });

  it("sends the user's tasks for today as a daily reminder", async () => {
    const { service } = createPerUserTasks({
      2: {
        taskData: {
          uncompleted: [
            createTask({ name: 'Standup', date: '2026-06-15', time: '10:00' }),
            createTask({ name: 'Tomorrow', date: '2026-06-16' }),
          ],
        },
        metadata: { timezone: 'UTC' },
      },
    });

    const { body, status, sent } = await run(service, [2]);

    expect(status).toBe(200);
    expect(body).toEqual({
      success: true,
      results: [{ userId: 2, status: 'notified' }],
    });
    expect(sent).toHaveLength(1);
    expect(sent[0].chatId).toBe(2);
    expect(sent[0].options).toEqual({ parse_mode: 'MarkdownV2' });
    expect(sent[0].text).toStartWith('🔔 *Daily Reminder*');
    expect(sent[0].text).toContain('Standup');
    expect(sent[0].text).not.toContain('Tomorrow');
  });

  it('skips a user who has not set a timezone', async () => {
    const { service } = createPerUserTasks({
      2: { taskData: { uncompleted: [createTask({ date: '2026-06-15' })] } },
    });

    const { body, sent } = await run(service, [2]);

    expect(body).toEqual({
      success: true,
      results: [{ userId: 2, status: 'skipped:no_timezone' }],
    });
    expect(sent).toEqual([]);
  });

  it('skips a user with nothing to do today', async () => {
    const { service } = createPerUserTasks({
      2: {
        taskData: {
          uncompleted: [createTask({ name: 'Later', date: '2026-06-20' })],
        },
        metadata: { timezone: 'UTC' },
      },
    });

    const { body, sent } = await run(service, [2]);

    expect(body).toEqual({
      success: true,
      results: [{ userId: 2, status: 'skipped:no_tasks' }],
    });
    expect(sent).toEqual([]);
  });

  it("reads each user's own tasks and uses each user's timezone", async () => {
    const { service, queries } = createPerUserTasks({
      2: {
        taskData: {
          uncompleted: [createTask({ name: 'Two', date: '2026-06-15' })],
        },
        metadata: { timezone: 'UTC' },
      },
      // 10:00 UTC on the 15th is already the 16th in Kiritimati (UTC+14).
      3: {
        taskData: {
          uncompleted: [
            createTask({ name: 'Three', date: '2026-06-15' }),
            createTask({ name: 'Three later', date: '2026-06-16' }),
          ],
        },
        metadata: { timezone: 'Pacific/Kiritimati' },
      },
    });

    const { body, sent } = await run(service, [2, 3]);

    expect(queries).toEqual([2, 3]);
    expect(body).toEqual({
      success: true,
      results: [
        { userId: 2, status: 'notified' },
        { userId: 3, status: 'notified' },
      ],
    });
    expect(sent.map((m) => m.chatId)).toEqual([2, 3]);
    expect(sent[0].text).toContain('Two');
    expect(sent[1].text).toContain('Three later');
    expect(sent[1].text).not.toContain('*Three*');
  });

  it('carries on with the other users when one fails to send', async () => {
    const day = {
      taskData: {
        uncompleted: [createTask({ name: 'Standup', date: '2026-06-15' })],
      },
      metadata: { timezone: 'UTC' },
    };
    const { service } = createPerUserTasks({ 2: day, 3: day });

    const { body, sent } = await run(service, [2, 3], [2]);

    expect(body).toEqual({
      success: true,
      results: [
        { userId: 2, status: 'error' },
        { userId: 3, status: 'notified' },
      ],
    });
    expect(sent.map((m) => m.chatId)).toEqual([3]);
  });

  it('carries on with the other users when one cannot be read', async () => {
    const { service } = createPerUserTasks({
      2: new Error('No storage configured'),
      3: {
        taskData: {
          uncompleted: [createTask({ name: 'Standup', date: '2026-06-15' })],
        },
        metadata: { timezone: 'UTC' },
      },
    });

    const { body, sent } = await run(service, [2, 3]);

    expect(body).toEqual({
      success: true,
      results: [
        { userId: 2, status: 'error' },
        { userId: 3, status: 'notified' },
      ],
    });
    expect(sent.map((m) => m.chatId)).toEqual([3]);
  });
});

describe('cron handler for a single-user bot', () => {
  it('reminds the first allowed user from the stored tasks', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'DueToday', date: '2026-06-15' }),
        createTask({ name: 'DueTomorrow', date: '2026-06-16' }),
      ],
      metadata: { timezone: 'UTC' },
    });
    const { c, calls } = createFakeContext();
    const { bot, sent } = createFakeBot();

    await createCronHandler({
      tasks: createSingleUserTaskService(),
      dueUsers: createSingleUserDueUsers([777, 888]),
    })(c, bot);

    expect(calls).toEqual([
      {
        body: { success: true, results: [{ userId: 777, status: 'notified' }] },
        status: 200,
      },
    ]);
    expect(sent).toHaveLength(1);
    expect(sent[0].chatId).toBe(777);
    expect(sent[0].text).toContain('DueToday');
    expect(sent[0].text).not.toContain('DueTomorrow');
  });
});
