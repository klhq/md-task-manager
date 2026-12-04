import { describe, expect, it, spyOn } from 'bun:test';
import logger from '../core/logger.js';
import {
  describeFileMatchScenarios,
  describePushScenarios,
  type PushHarness,
} from '../testUtils/pushScenarios.js';
import {
  createPushWorld,
  createRecordingBot,
  type PushWorld,
  TASK_PATH,
  tasksFile,
} from '../testUtils/pushWorld.js';
import { createInMemoryCalendarOpsStore } from './calendarOpsStore.js';
import {
  createPushProcessor,
  type PushSubscribers,
  type PushSubscription,
} from './pushProcessor.js';

const USER_ID = 1001;
const milk = { name: 'Buy milk', completed: false, tags: [] };

/** A processor that watches one file for one user, as the oss bot does. */
const harness = (): PushHarness => ({
  userId: USER_ID,
  push: async (world, commits, options = {}) => {
    const calendarOps = createInMemoryCalendarOpsStore();
    const process = createPushProcessor({
      subscribers: async () => [
        {
          access: world.access(options.watchedPath ?? TASK_PATH),
          userIds: [USER_ID],
        },
      ],
      calendarOps,
    });
    const { bot, sent } = createRecordingBot();
    await process(world.payload(commits), bot as never);
    return { sent, opsOf: (id) => calendarOps.get(id) };
  },
});

describe('createPushProcessor', () => {
  describePushScenarios('the push processor', harness);
  describeFileMatchScenarios('the push processor', harness);

  const changed = () => {
    const world = createPushWorld();
    const first = world.commit({ files: { [TASK_PATH]: tasksFile([]) } });
    const pushed = world.commit({ files: { [TASK_PATH]: tasksFile([milk]) } });
    return { world, first, pushed };
  };

  const run = async (
    world: PushWorld,
    commits: Parameters<PushWorld['payload']>[0],
    subscribers: PushSubscribers,
    options: {
      failFor?: number[];
      onTimezoneChanged?: (userId: number, timezone: string) => Promise<void>;
    } = {},
  ) => {
    const calendarOps = createInMemoryCalendarOpsStore();
    const process = createPushProcessor({
      subscribers,
      calendarOps,
      onTimezoneChanged: options.onTimezoneChanged,
    });
    const { bot, sent } = createRecordingBot(options.failFor);
    await process(world.payload(commits), bot as never);
    return { sent, calendarOps };
  };

  describe('the port', () => {
    it('asks the subscribers once, with the payload', async () => {
      const { world, pushed } = changed();
      const asked: unknown[] = [];

      await run(world, [pushed], async (payload) => {
        asked.push(payload);
        return [{ access: world.access(), userIds: [USER_ID] }];
      });

      expect(asked).toEqual([world.payload([pushed])]);
    });

    it('does not ask when every commit was made by the bot', async () => {
      const world = createPushWorld();
      const botCommit = world.commit({
        message: '[bot] update - 1 task',
        files: { [TASK_PATH]: tasksFile([milk]) },
      });
      let asked = 0;

      await run(world, [botCommit], async () => {
        asked++;
        return [];
      });

      expect(asked).toBe(0);
    });

    it('sends nothing and reads nothing for a subscription with no users', async () => {
      const { world, pushed } = changed();
      world.requests.length = 0;

      const { sent } = await run(world, [pushed], async () => [
        { access: world.access(), userIds: [] },
      ]);

      expect(sent).toEqual([]);
      expect(world.requests).toEqual([]);
    });

    it('tells every user of a file, stores their operations apart, and goes on when one send fails', async () => {
      const world = createPushWorld();
      const task = {
        name: 'Dentist',
        completed: false,
        tags: [],
        date: '2026-12-10',
        calendarEventId: 'ev-1',
      };
      world.commit({ files: { [TASK_PATH]: tasksFile([task]) } });
      const pushed = world.commit({
        files: { [TASK_PATH]: tasksFile([{ ...task, date: '2026-12-11' }]) },
      });
      const error = spyOn(logger, 'errorWithContext').mockImplementation(
        () => {},
      );

      try {
        const { sent, calendarOps } = await run(
          world,
          [pushed],
          async () => [{ access: world.access(), userIds: [11, 22] }],
          { failFor: [11] },
        );

        expect(sent.map((message) => message.chatId)).toEqual([22]);
        expect(await calendarOps.get(22)).toEqual([
          { type: 'update', taskName: 'Dentist', calendarEventId: 'ev-1' },
        ]);
        expect(error.mock.calls.map(([params]) => params)).toContainEqual(
          expect.objectContaining({ userId: 11, op: 'GITHUB_WEBHOOK' }),
        );
      } finally {
        error.mockRestore();
      }
    });

    it('tells the users of each file about their own file only', async () => {
      const world = createPushWorld();
      world.commit({
        files: { 'a/tasks.md': tasksFile([]), 'b/tasks.md': tasksFile([]) },
      });
      const pushed = world.commit({
        files: {
          'a/tasks.md': tasksFile([{ ...milk, name: 'Alpha task' }]),
          'b/tasks.md': tasksFile([{ ...milk, name: 'Beta task' }]),
        },
      });
      const subscriptions: PushSubscription[] = [
        { access: world.access('a/tasks.md'), userIds: [11] },
        { access: world.access('b/tasks.md'), userIds: [22] },
      ];

      const { sent } = await run(world, [pushed], async () => subscriptions);

      const byChat = new Map(sent.map((m) => [m.chatId, m.text]));
      expect(byChat.get(11)).toContain('Alpha task');
      expect(byChat.get(11)).not.toContain('Beta task');
      expect(byChat.get(22)).toContain('Beta task');
      expect(byChat.get(22)).not.toContain('Alpha task');
    });
  });

  describe('reading the file', () => {
    it('reads the file at the commit and at its parent', async () => {
      const { world, first, pushed } = changed();
      world.requests.length = 0;

      await run(world, [pushed], async () => [
        { access: world.access(), userIds: [USER_ID] },
      ]);

      expect(
        world.requests.map(({ route, params }) => [
          route.replace('GET /repos/{owner}/{repo}/', ''),
          params.ref,
        ]),
      ).toEqual([
        ['contents/{path}', pushed.id],
        ['commits/{ref}', pushed.id],
        ['contents/{path}', first.id],
      ]);
    });

    it('announces a file that did not exist at the parent as new', async () => {
      const world = createPushWorld();
      world.commit({ files: { 'README.md': 'hello' } });
      const pushed = world.commit({
        files: { [TASK_PATH]: tasksFile([milk]) },
      });

      const { sent } = await run(world, [pushed], async () => [
        { access: world.access(), userIds: [USER_ID] },
      ]);

      expect(sent).toHaveLength(1);
      expect(sent[0].text).toContain('➕ *Added* \\(1\\)');
    });

    it('skips a commit at which the path is not a file, with a warning', async () => {
      const { world, pushed } = changed();
      const warn = spyOn(logger, 'warnWithContext').mockImplementation(
        () => {},
      );
      const access = {
        ...world.access(),
        getClient: async () =>
          ({
            request: async () => ({ data: { type: 'dir' } }),
          }) as never,
      };

      try {
        const { sent } = await run(world, [pushed], async () => [
          { access, userIds: [USER_ID] },
        ]);

        expect(sent).toEqual([]);
        expect(warn.mock.calls.map(([params]) => params)).toContainEqual(
          expect.objectContaining({
            message: expect.stringContaining('is not a file at commit'),
          }),
        );
      } finally {
        warn.mockRestore();
      }
    });

    it('logs a failure on one commit and goes on with the next commit and the next file', async () => {
      const world = createPushWorld();
      world.commit({
        files: { 'a/tasks.md': tasksFile([]), 'b/tasks.md': tasksFile([]) },
      });
      const pushed = world.commit({
        files: {
          'a/tasks.md': tasksFile([{ ...milk, name: 'Alpha task' }]),
          'b/tasks.md': tasksFile([{ ...milk, name: 'Beta task' }]),
        },
      });
      const error = spyOn(logger, 'errorWithContext').mockImplementation(
        () => {},
      );
      const broken = {
        ...world.access('a/tasks.md'),
        getClient: async () => {
          throw new Error('Bad credentials');
        },
      };

      try {
        const { sent } = await run(world, [pushed], async () => [
          { access: broken, userIds: [11] },
          { access: world.access('b/tasks.md'), userIds: [22] },
        ]);

        expect(sent.map((message) => message.chatId)).toEqual([22]);
        expect(error.mock.calls.map(([params]) => params)).toContainEqual(
          expect.objectContaining({ op: 'GITHUB_WEBHOOK' }),
        );
      } finally {
        error.mockRestore();
      }
    });
  });

  describe('a timezone changed in the file', () => {
    const withTimezone = (timezone: string, tasks = [milk]) =>
      tasksFile(tasks, { timezone });

    const pushTimezone = async (
      before: string,
      after: string,
      userIds: number[],
      hook?: (userId: number, timezone: string) => Promise<void>,
    ) => {
      const world = createPushWorld();
      world.commit({ files: { [TASK_PATH]: before } });
      const pushed = world.commit({ files: { [TASK_PATH]: after } });
      return run(
        world,
        [pushed],
        async () => [{ access: world.access(), userIds }],
        { onTimezoneChanged: hook },
      );
    };

    it('calls the hook once for each user with the new timezone, before the message is sent', async () => {
      const calls: Array<[number, string, number]> = [];

      const world = createPushWorld();
      world.commit({ files: { [TASK_PATH]: withTimezone('UTC') } });
      const pushed = world.commit({
        files: { [TASK_PATH]: withTimezone('Asia/Taipei') },
      });
      const calendarOps = createInMemoryCalendarOpsStore();
      const { bot, sent } = createRecordingBot();
      const process = createPushProcessor({
        subscribers: async () => [
          { access: world.access(), userIds: [11, 22] },
        ],
        calendarOps,
        onTimezoneChanged: async (userId, timezone) => {
          calls.push([userId, timezone, sent.length]);
        },
      });

      await process(world.payload([pushed]), bot as never);

      expect(calls).toEqual([
        [11, 'Asia/Taipei', 0],
        [22, 'Asia/Taipei', 0],
      ]);
      expect(sent).toHaveLength(2);
    });

    it('is called when the file gains a timezone it did not have', async () => {
      const calls: Array<[number, string]> = [];

      await pushTimezone(
        tasksFile([milk], {}),
        withTimezone('Europe/Paris'),
        [11],
        async (userId, timezone) => {
          calls.push([userId, timezone]);
        },
      );

      expect(calls).toEqual([[11, 'Europe/Paris']]);
    });

    it('is not called when the timezone is the same', async () => {
      const calls: string[] = [];

      await pushTimezone(
        withTimezone('UTC', []),
        withTimezone('UTC'),
        [11],
        async (_userId, timezone) => {
          calls.push(timezone);
        },
      );

      expect(calls).toEqual([]);
    });

    it('is not called when only the tags changed and the timezone is the same', async () => {
      const calls: string[] = [];

      const { sent } = await pushTimezone(
        tasksFile([milk], { timezone: 'UTC' }),
        tasksFile([milk], { timezone: 'UTC', tags: ['home'] }),
        [11],
        async (_userId, timezone) => {
          calls.push(timezone);
        },
      );

      expect(calls).toEqual([]);
      expect(sent).toHaveLength(1);
    });

    it('is not called when the new timezone is not a time zone', async () => {
      const calls: string[] = [];

      const { sent } = await pushTimezone(
        withTimezone('UTC'),
        withTimezone('Mars/Phobos'),
        [11],
        async (_userId, timezone) => {
          calls.push(timezone);
        },
      );

      expect(calls).toEqual([]);
      expect(sent).toHaveLength(1);
    });

    it('is not called when the timezone was removed from the file', async () => {
      const calls: string[] = [];

      await pushTimezone(
        withTimezone('UTC'),
        tasksFile([milk], {}),
        [11],
        async (_userId, timezone) => {
          calls.push(timezone);
        },
      );

      expect(calls).toEqual([]);
    });

    it('needs no hook', async () => {
      const { sent } = await pushTimezone(
        withTimezone('UTC'),
        withTimezone('Asia/Taipei'),
        [11],
      );

      expect(sent).toHaveLength(1);
    });

    it('logs a hook that fails with the user and still sends the message', async () => {
      const error = spyOn(logger, 'errorWithContext').mockImplementation(
        () => {},
      );

      try {
        const { sent } = await pushTimezone(
          withTimezone('UTC'),
          withTimezone('Asia/Taipei'),
          [11, 22],
          async (userId) => {
            if (userId === 11) throw new Error('database down');
          },
        );

        expect(sent.map((message) => message.chatId)).toEqual([11, 22]);
        expect(error.mock.calls.map(([params]) => params)).toContainEqual(
          expect.objectContaining({ userId: 11, op: 'GITHUB_WEBHOOK' }),
        );
      } finally {
        error.mockRestore();
      }
    });
  });
});
