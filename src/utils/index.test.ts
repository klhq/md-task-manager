import { afterEach, describe, expect, it, setSystemTime, test } from 'bun:test';

import type { Task } from '../core/types.js';
import type { CalendarOpsStore } from '../services/calendarOpsStore.js';
import { createInMemoryCalendarOpsStore } from '../services/calendarOpsStore.js';
import { createFakeCtx, createTask } from '../testUtils/fakes.js';
import {
  formatTaskListStr,
  getTasksByDay,
  logAndReplyError,
  markTaskCompleted,
  promptCalendarAction,
} from './index.js';

// The user's local date differs from the UTC date at both instants, so the
// assertions only pass when the date is converted to the user's time zone.
// 2026-06-16T20:00Z is 2026-06-17 04:00 in Asia/Taipei (UTC+8).
const TAIPEI_NEXT_DAY = new Date('2026-06-16T20:00:00Z');
// 2026-06-17T03:00Z is 2026-06-16 20:00 in America/Los_Angeles (UTC-7).
const LOS_ANGELES_PREVIOUS_DAY = new Date('2026-06-17T03:00:00Z');

afterEach(() => setSystemTime());

describe('getTasksByDay uses the user time zone', () => {
  const tasks: Task[] = [
    { name: 'June 16', completed: false, tags: [], date: '2026-06-16' },
    { name: 'June 17', completed: false, tags: [], date: '2026-06-17' },
  ];

  test('Asia/Taipei is already on the next UTC day', () => {
    setSystemTime(TAIPEI_NEXT_DAY);
    const result = getTasksByDay(tasks, new Date(), 'Asia/Taipei');
    expect(result.map((t) => t.name)).toEqual(['June 17']);
  });

  test('America/Los_Angeles is still on the previous UTC day', () => {
    setSystemTime(LOS_ANGELES_PREVIOUS_DAY);
    const result = getTasksByDay(tasks, new Date(), 'America/Los_Angeles');
    expect(result.map((t) => t.name)).toEqual(['June 16']);
  });
});

describe('markTaskCompleted logs the time in the user time zone', () => {
  test('Asia/Taipei', () => {
    setSystemTime(TAIPEI_NEXT_DAY);
    const task: Task = { name: 'Test', completed: false, tags: [] };
    markTaskCompleted(task, 'Asia/Taipei');
    expect(task.log).toBe('Completed 2026-06-17 04:00:00 (Asia/Taipei)');
  });

  test('America/Los_Angeles', () => {
    setSystemTime(LOS_ANGELES_PREVIOUS_DAY);
    const task: Task = { name: 'Test', completed: false, tags: [] };
    markTaskCompleted(task, 'America/Los_Angeles');
    expect(task.log).toBe(
      'Completed 2026-06-16 20:00:00 (America/Los_Angeles)',
    );
  });

  test('does not throw when the time zone is undefined', () => {
    setSystemTime(TAIPEI_NEXT_DAY);
    const task: Task = { name: 'Test', completed: false, tags: [] };
    markTaskCompleted(task);
    expect(task.completed).toBe(true);
    expect(task.log).toMatch(
      /^Completed \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \(undefined\)$/,
    );
  });
});

describe('formatTaskListStr', () => {
  it('prefixes a recurring task with the repeat icon', () => {
    const line = formatTaskListStr([
      createTask({ name: 'Gym', recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO' }),
    ]);

    expect(line).toContain('🔁 *Gym*');
  });

  it('leaves a one-off task without the repeat icon', () => {
    const line = formatTaskListStr([createTask({ name: 'Gym' })]);

    expect(line).not.toContain('🔁');
  });

  it('puts the repeat icon after the status and before the calendar icon', () => {
    const line = formatTaskListStr(
      [
        createTask({
          name: 'Gym',
          completed: true,
          recurrenceRule: 'FREQ=DAILY',
          calendarEventId: 'evt-1',
        }),
      ],
      true,
    );

    expect(line).toContain('✅ 🔁 🗓️ *Gym*');
  });

  it('shows plain tasks with the status and calendar icons', () => {
    const line = formatTaskListStr(
      [createTask({ name: 'Standup', calendarEventId: 'evt-1' })],
      true,
    );

    expect(line).toContain('⚪ 🗓️ *Standup*');
  });
});

// On Vercel the function can end as soon as the handler returns. An error
// reply that is sent but not waited for is then lost, and the user sees nothing.
describe('logAndReplyError waits for the reply to reach Telegram', () => {
  it('has sent the error message by the time it resolves', async () => {
    const { ctx, replies } = createFakeCtx({ replyDelayMs: 20 });

    await logAndReplyError(ctx, 'LIST', new Error('boom'), '❌ Error.');

    expect(replies).toEqual([{ text: '❌ Error.', options: undefined }]);
  });

  it('has sent the /start hint by the time it resolves', async () => {
    const { ctx, replies } = createFakeCtx({ replyDelayMs: 20 });

    await logAndReplyError(ctx, 'LIST', new Error('No storage configured'));

    expect(replies[0].text).toContain('/start');
  });

  it('resolves, and does not throw, when the reply is rejected', async () => {
    const { ctx } = createFakeCtx({ failReplyWhen: () => true });

    await expect(
      logAndReplyError(ctx, 'LIST', new Error('boom')),
    ).resolves.toBeUndefined();
  });
});

describe('logAndReplyError', () => {
  it('replies with the default message for an ordinary error', () => {
    const { ctx, replies } = createFakeCtx();

    logAndReplyError(ctx, 'LIST', new Error('boom'));

    expect(replies).toEqual([
      {
        text: '❌ Something went wrong. Please try again.',
        options: undefined,
      },
    ]);
  });

  it('replies with the message the caller gives', () => {
    const { ctx, replies } = createFakeCtx();

    logAndReplyError(
      ctx,
      'LIST',
      new Error('boom'),
      '❌ Error fetching tasks.',
    );

    expect(replies).toEqual([
      { text: '❌ Error fetching tasks.', options: undefined },
    ]);
  });

  it('replies with the default message when the error is not an Error', () => {
    const { ctx, replies } = createFakeCtx();

    logAndReplyError(ctx, 'LIST', 'boom');

    expect(replies[0].text).toBe('❌ Something went wrong. Please try again.');
  });

  it('points the user at /start when no storage is configured', () => {
    const { ctx, replies } = createFakeCtx();

    logAndReplyError(
      ctx,
      'LIST',
      new Error('No storage configured for user 1'),
      '❌ Error fetching tasks.',
    );

    expect(replies).toEqual([
      {
        text: '📦 No storage connected yet. Use /start to set up your storage provider.',
        options: undefined,
      },
    ]);
  });

  it('matches the no-storage error regardless of case', () => {
    const { ctx, replies } = createFakeCtx();

    logAndReplyError(ctx, 'LIST', new Error('NO STORAGE CONFIGURED'));

    expect(replies[0].text).toContain('No storage connected yet');
  });
});

describe('promptCalendarAction', () => {
  it('stores the operations for the user and asks with Yes and No buttons', async () => {
    const calendarOps = createInMemoryCalendarOpsStore();
    const { ctx, replies } = createFakeCtx({ userId: 42 });

    await promptCalendarAction(
      ctx,
      'Add this task to Google Calendar?',
      [{ type: 'add', taskName: 'Standup' }],
      calendarOps,
    );

    expect(await calendarOps.get(42)).toEqual([
      { type: 'add', taskName: 'Standup' },
    ]);
    expect(replies).toHaveLength(1);
    expect(replies[0].text).toBe('Add this task to Google Calendar?');
    expect(replies[0].options?.reply_markup).toBeDefined();
  });

  it('waits for the store to save before it asks, so a slow store cannot lose the answer', async () => {
    const events: string[] = [];
    const slowStore: CalendarOpsStore = {
      set: async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        events.push('stored');
      },
      get: async () => undefined,
      clear: async () => {},
    };
    const { ctx } = createFakeCtx();
    const reply = ctx.reply.bind(ctx);
    ctx.reply = ((...args: Parameters<typeof reply>) => {
      events.push('asked');
      return reply(...args);
    }) as typeof ctx.reply;

    await promptCalendarAction(ctx, 'Q?', [], slowStore);

    expect(events).toEqual(['stored', 'asked']);
  });
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

// bun test fails a test during which a promise rejection goes unhandled. That
// is what these tests rely on: a reply that fails and is not caught.
describe('logAndReplyError when the reply itself fails', () => {
  it('survives an error message that cannot be sent', async () => {
    const { ctx, replies } = createFakeCtx({ failReplyWhen: () => true });

    logAndReplyError(ctx, 'LIST', new Error('boom'));
    await settle();

    expect(replies).toEqual([]);
  });

  it('survives a /start hint that cannot be sent', async () => {
    const { ctx, replies } = createFakeCtx({ failReplyWhen: () => true });

    logAndReplyError(ctx, 'LIST', new Error('No storage configured'));
    await settle();

    expect(replies).toEqual([]);
  });
});
