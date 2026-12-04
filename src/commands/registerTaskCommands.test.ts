import { describe, expect, it } from 'bun:test';
import { Composer } from 'grammy';
import type { BotContext } from '../middlewares/session.js';
import { createInMemoryCalendarOpsStore } from '../services/calendarOpsStore.js';
import { createInMemoryUndoStore } from '../services/undoStore.js';
import {
  createFakeCalendarProviders,
  createFakeCtx,
  createRecordingTaskService,
  createTask,
  runComposer,
} from '../testUtils/fakes.js';
import {
  recordRegistrations,
  summarizeRegistrations,
} from '../testUtils/recordRegistrations.js';
import {
  createInfoComposer,
  createTaskCommands,
} from './registerTaskCommands.js';

const build = (hooks?: Parameters<typeof createTaskCommands>[0]['hooks']) => {
  const { service, saves } = createRecordingTaskService({
    uncompleted: [
      createTask({
        name: 'standup',
        recurrenceRule: 'FREQ=DAILY',
        date: '2026-06-16',
      }),
    ],
    metadata: { timezone: 'UTC' },
  });
  const commands = createTaskCommands({
    tasks: service,
    calendarOps: createInMemoryCalendarOpsStore(),
    calendarProviders: createFakeCalendarProviders({ connected: false })
      .providers,
    undo: createInMemoryUndoStore(),
    hooks,
  });
  return { commands, saves };
};

/** A command sent as Telegram sends it: the text and its bot_command entity. */
const commandCtx = (text: string, userId = 1) => {
  const fake = createFakeCtx({ text, userId });
  const message = {
    text,
    entities: [
      { type: 'bot_command', offset: 0, length: text.split(' ')[0].length },
    ],
  };
  Object.assign(fake.ctx, { update: { update_id: 1, message }, message });
  return fake;
};

describe('createTaskCommands', () => {
  it('registers the twelve commands, the three actions and the timezone picker, each once', async () => {
    const target = new Composer<BotContext>();
    const events = await recordRegistrations(async () => {
      createTaskCommands({
        tasks: createRecordingTaskService().service,
        calendarOps: createInMemoryCalendarOpsStore(),
        calendarProviders: createFakeCalendarProviders().providers,
        undo: createInMemoryUndoStore(),
      }).register(target);
    });
    const { commands, callbacks, mounts, botHandlers } = summarizeRegistrations(
      events,
      undefined,
      target,
    );

    expect(commands).toEqual(
      [
        'add',
        'clearcompleted',
        'complete',
        'edit',
        'list',
        'mytimezone',
        'remove',
        'search',
        'settimezone',
        'sort',
        'today',
        'undo',
      ].sort(),
    );
    expect(callbacks).toEqual(
      [
        '/^pick_(complete|remove|edit)_(u_\\d+|c_\\d+|page_\\d+|cancel)$/',
        '/^sort_(.+)$/',
        '/^tz_(.+)$/',
        'cal_yes|cal_no',
      ].sort(),
    );
    expect(botHandlers).toEqual([]);
    expect(mounts).toEqual(['command:add']);
  });

  it('returns the add scene and the edit scene, for the bot to mount before its access check', () => {
    const { commands } = build();

    expect(commands.sceneComposers).toHaveLength(2);
    for (const scene of commands.sceneComposers) {
      expect(scene).toBeInstanceOf(Composer);
    }
  });

  it('runs /complete with no hook as oss does, and calls recordCompletion for the sender when one is given', async () => {
    const recorded: unknown[][] = [];
    const none = build();
    const hooked = build({
      recordCompletion: (...args) => {
        recorded.push(args);
      },
    });

    for (const { commands } of [none, hooked]) {
      const target = new Composer<BotContext>();
      commands.register(target);
      await runComposer(target, commandCtx('/complete standup', 7).ctx);
    }

    expect(none.saves).toHaveLength(1);
    expect(recorded).toEqual([[7, 'standup', 'FREQ=DAILY']]);
  });

  it('answers a timezone picked from the list, and calls onTimezoneSet for the sender', async () => {
    const set: unknown[][] = [];
    const { commands } = build({
      onTimezoneSet: async (...args) => {
        set.push(args);
      },
    });
    const target = new Composer<BotContext>();
    commands.register(target);
    const fake = createFakeCtx({ callbackData: 'tz_Asia/Taipei', userId: 7 });

    await runComposer(target, fake.ctx);

    expect(fake.answers).toHaveLength(1);
    expect(fake.edits).toEqual(['Setting timezone to Asia/Taipei...']);
    expect(set).toEqual([[7, 'Asia/Taipei']]);
  });

  it('cancels the timezone list without changing anything', async () => {
    const { commands, saves } = build();
    const target = new Composer<BotContext>();
    commands.register(target);
    const fake = createFakeCtx({ callbackData: 'tz_cancel' });

    await runComposer(target, fake.ctx);

    expect(fake.edits).toEqual(['❌ Timezone selection cancelled.']);
    expect(saves).toEqual([]);
  });
});

describe('createInfoComposer', () => {
  it('registers /about and /whatsnew and nothing else', async () => {
    const calls: string[] = [];
    const info = createInfoComposer({
      about: async () => {
        calls.push('about');
      },
      whatsnew: async () => {
        calls.push('whatsnew');
      },
    });
    const events = await recordRegistrations(async () => {
      createInfoComposer({ about: async () => {}, whatsnew: async () => {} });
    });

    await runComposer(info, commandCtx('/about').ctx);
    await runComposer(info, commandCtx('/whatsnew').ctx);

    expect(calls).toEqual(['about', 'whatsnew']);
    expect(
      events.filter((e) => e.method === 'command').map((e) => e.args[0]),
    ).toEqual(['about', 'whatsnew']);
  });
});
