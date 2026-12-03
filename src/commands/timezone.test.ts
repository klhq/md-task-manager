import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import { Command } from '../core/config.js';
import {
  createFakeCtx,
  createRecordingTaskService,
  createTask,
  installFakeStorage,
  restoreStorageFactory,
} from '../testUtils/fakes.js';
import { getNoTextMessage } from '../views/generalView.js';

const storage = await installFakeStorage();
const { createTimezoneCommands } = await import('./timezone.js');
const { createSingleUserTaskService } = await import(
  '../services/taskService.js'
);

// Behavior tests run the whole stack: commands, single-user TaskService,
// the real queryTasks and an in-memory storage provider.
const { myTimezoneCommand, setTimezoneCommand, applyTimezone } =
  createTimezoneCommands({ tasks: createSingleUserTaskService() });

beforeEach(() => storage.reset());
afterAll(() => restoreStorageFactory());

describe('/mytimezone (characterization)', () => {
  it('shows the stored timezone', async () => {
    storage.seed({ metadata: { timezone: 'Asia/Taipei' } });
    const { ctx, replies } = createFakeCtx({ text: '/mytimezone' });

    await myTimezoneCommand(ctx);

    expect(replies).toEqual([
      {
        text: '🌍 Current timezone: *Asia/Taipei*',
        options: { parse_mode: 'Markdown' },
      },
    ]);
  });

  it('says Not set when no timezone is stored', async () => {
    const { ctx, replies } = createFakeCtx({ text: '/mytimezone' });

    await myTimezoneCommand(ctx);

    expect(replies[0].text).toBe('🌍 Current timezone: *Not set*');
  });

  it('replies with an error message when storage fails', async () => {
    storage.failWith(new Error('storage down'));
    const { ctx, replies } = createFakeCtx({ text: '/mytimezone' });

    await myTimezoneCommand(ctx);

    expect(replies).toEqual([
      { text: '❌ Failed to retrieve timezone.', options: undefined },
    ]);
  });
});

describe('/settimezone (characterization)', () => {
  it('asks for a text message when the update has none', async () => {
    const { ctx, replies } = createFakeCtx();

    await setTimezoneCommand(ctx);

    expect(replies).toEqual([
      { text: getNoTextMessage(Command.SETTIMEZONE), options: undefined },
    ]);
  });

  it('offers a timezone picker when no timezone is given', async () => {
    const { ctx, replies } = createFakeCtx({ text: '/settimezone' });

    await setTimezoneCommand(ctx);

    expect(replies).toHaveLength(1);
    expect(replies[0].text).toBe('🌍 Select your timezone:');
    expect(replies[0].options?.reply_markup).toBeDefined();
    expect(storage.saves).toHaveLength(0);
  });

  it('applies the timezone given as an argument', async () => {
    const { ctx, replies } = createFakeCtx({
      text: '/settimezone Asia/Taipei',
    });

    await setTimezoneCommand(ctx);

    expect(storage.saves[0].metadata.timezone).toBe('Asia/Taipei');
    expect(replies[0].text).toBe('✅ Timezone set to: *Asia/Taipei*');
  });
});

describe('applyTimezone (characterization)', () => {
  it('rejects an invalid timezone id and saves nothing', async () => {
    const { ctx, replies } = createFakeCtx();

    await applyTimezone(ctx, 'Not/AZone');

    expect(replies).toEqual([
      {
        text: '❌ Invalid timezone ID. Use /settimezone to pick one.',
        options: undefined,
      },
    ]);
    expect(storage.saves).toHaveLength(0);
  });

  it('says nothing changes when the timezone is already set', async () => {
    storage.seed({ metadata: { timezone: 'UTC' } });
    const { ctx, replies } = createFakeCtx();

    await applyTimezone(ctx, 'UTC');

    expect(replies).toEqual([
      { text: 'Timezone is already set to: UTC', options: undefined },
    ]);
    expect(storage.saves).toHaveLength(0);
  });

  it('stores the first timezone without touching task times', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'Standup', date: '2026-06-15', time: '10:00' }),
      ],
    });
    const { ctx, replies } = createFakeCtx();

    await applyTimezone(ctx, 'Asia/Taipei');

    expect(storage.saves[0].metadata.timezone).toBe('Asia/Taipei');
    expect(storage.saves[0].taskData.uncompleted[0].time).toBe('10:00');
    expect(replies).toEqual([
      {
        text: '✅ Timezone set to: *Asia/Taipei*',
        options: { parse_mode: 'Markdown' },
      },
    ]);
  });

  it('converts task dates and times when the timezone changes', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'Standup', date: '2026-06-15', time: '10:00' }),
        createTask({ name: 'Undated' }),
      ],
      metadata: { timezone: 'UTC' },
    });
    const { ctx, replies } = createFakeCtx();

    await applyTimezone(ctx, 'Asia/Taipei');

    const [standup, undated] = storage.saves[0].taskData.uncompleted;
    expect(storage.saves[0].metadata.timezone).toBe('Asia/Taipei');
    expect([standup.date, standup.time]).toEqual(['2026-06-15', '18:00']);
    expect(undated.date).toBeUndefined();
    expect(replies[0].text).toContain('✅ Timezone updated to: *Asia/Taipei*');
    expect(replies[0].options?.parse_mode).toBe('Markdown');
  });

  it('replies with an error message when storage fails', async () => {
    storage.failWith(new Error('storage down'));
    const { ctx, replies } = createFakeCtx();

    await applyTimezone(ctx, 'Asia/Taipei');

    expect(replies).toEqual([
      {
        text: '❌ Failed to update timezone. Please try again.',
        options: undefined,
      },
    ]);
  });
});

describe('createTimezoneCommands', () => {
  it('/mytimezone queries for the user who sent the message', async () => {
    const { service, queries } = createRecordingTaskService();
    const { ctx } = createFakeCtx({ text: '/mytimezone', userId: 42 });

    await createTimezoneCommands({ tasks: service }).myTimezoneCommand(ctx);

    expect(queries).toEqual([42]);
  });

  it('applyTimezone saves for the user who sent the message when changing timezone', async () => {
    const { service, saves } = createRecordingTaskService({
      metadata: { timezone: 'UTC' },
    });
    const { ctx } = createFakeCtx({ userId: 42 });

    await createTimezoneCommands({ tasks: service }).applyTimezone(
      ctx,
      'Asia/Taipei',
    );

    expect(saves.map((save) => save.userId)).toEqual([42]);
  });

  it('applyTimezone queries and saves for the user who sent the message', async () => {
    const { service, queries, saves } = createRecordingTaskService();
    const { ctx } = createFakeCtx({ userId: 42 });

    await createTimezoneCommands({ tasks: service }).applyTimezone(
      ctx,
      'Asia/Taipei',
    );

    expect(queries).toEqual([42]);
    expect(saves.map((save) => save.userId)).toEqual([42]);
  });
});

describe('/mytimezone when Telegram rejects the answer', () => {
  it('replies with the error message instead of failing silently', async () => {
    storage.seed({ metadata: { timezone: 'UTC' } });
    const { ctx, replies } = createFakeCtx({
      text: '/mytimezone',
      failReplyWhen: (_text, options) => options?.parse_mode === 'Markdown',
    });

    await myTimezoneCommand(ctx);

    expect(replies).toEqual([
      { text: '❌ Failed to retrieve timezone.', options: undefined },
    ]);
  });
});

describe('timezone change hook (onTimezoneSet)', () => {
  const buildWithHook = (failWith?: Error) => {
    const calls: Array<{ userId: number; timezone: string }> = [];
    const commands = createTimezoneCommands({
      tasks: createSingleUserTaskService(),
      onTimezoneSet: async (userId, timezone) => {
        if (failWith) throw failWith;
        calls.push({ userId, timezone });
      },
    });
    return { calls, ...commands };
  };

  it('is called with the sender and the timezone when the first timezone is set', async () => {
    storage.seed({});
    const { calls, applyTimezone } = buildWithHook();
    const { ctx, replies } = createFakeCtx({ userId: 42 });

    await applyTimezone(ctx, 'Asia/Taipei');

    expect(calls).toEqual([{ userId: 42, timezone: 'Asia/Taipei' }]);
    expect(replies[0].text).toBe('✅ Timezone set to: *Asia/Taipei*');
  });

  it('is called once after the tasks are converted to a new timezone', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'Standup', date: '2026-06-16', time: '10:00' }),
      ],
      metadata: { timezone: 'UTC' },
    });
    const { calls, applyTimezone } = buildWithHook();
    const { ctx } = createFakeCtx({ userId: 42 });

    await applyTimezone(ctx, 'Asia/Taipei');

    expect(calls).toEqual([{ userId: 42, timezone: 'Asia/Taipei' }]);
    expect(storage.saves[0].taskData.uncompleted[0].time).toBe('18:00');
  });

  it('is not called for an invalid timezone, an unchanged one or a failed read', async () => {
    storage.seed({ metadata: { timezone: 'Asia/Taipei' } });
    const { calls, applyTimezone } = buildWithHook();

    await applyTimezone(createFakeCtx().ctx, 'Mars/Olympus');
    await applyTimezone(createFakeCtx().ctx, 'Asia/Taipei');
    storage.failWith(new Error('storage down'));
    await applyTimezone(createFakeCtx().ctx, 'Europe/Paris');

    expect(calls).toEqual([]);
  });

  it('tells the user when the hook fails, after the tasks were saved', async () => {
    storage.seed({});
    const { applyTimezone } = buildWithHook(new Error('db down'));
    const { ctx, replies } = createFakeCtx();

    await applyTimezone(ctx, 'Asia/Taipei');

    expect(storage.saves[0].metadata.timezone).toBe('Asia/Taipei');
    expect(replies).toEqual([
      {
        text: '❌ Failed to update timezone. Please try again.',
        options: undefined,
      },
    ]);
  });
});
