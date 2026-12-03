import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';

import { Priority, type Task } from '../core/types.js';
import { pickRRule, rollForwardRecurringTask } from './index.js';

// bun test runs in UTC without setting TZ, and deleting TZ would switch the
// process to the machine's zone, so restore the zone in effect at load time.
const ORIGINAL_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

// 2026-06-16T20:00Z is 2026-06-17 04:00 in Asia/Taipei (UTC+8).
const TAIPEI_NEXT_DAY = new Date('2026-06-16T20:00:00Z');
// 2026-06-17T03:00Z is 2026-06-16 20:00 in America/Los_Angeles (UTC-7).
const LOS_ANGELES_PREVIOUS_DAY = new Date('2026-06-17T03:00:00Z');

afterEach(() => {
  setSystemTime();
  process.env.TZ = ORIGINAL_TZ;
});

describe('rollForwardRecurringTask', () => {
  test('returns null for non-recurring task', async () => {
    const task: Task = {
      name: 'Buy milk',
      completed: false,
      date: '2026-04-22',
      tags: [],
    };

    expect(await rollForwardRecurringTask(task, 'Asia/Taipei')).toBeNull();
  });

  test('rolls weekly task forward to next week', async () => {
    const task: Task = {
      name: 'Gym',
      completed: false,
      date: '2026-04-20', // Monday
      time: '07:00',
      duration: '1:00',
      tags: ['health'],
      recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
    };

    const result = await rollForwardRecurringTask(task, 'UTC');

    expect(result).not.toBeNull();
    expect(result!.date).toBe('2026-04-27'); // next Monday
    expect(result!.time).toBe('07:00');
    expect(result!.completed).toBe(false);
    expect(result!.recurrenceRule).toBe('FREQ=WEEKLY;BYDAY=MO');
    expect(result!.log).toContain('Completed');
  });

  test('rolls daily task forward to next day', async () => {
    const task: Task = {
      name: 'Standup',
      completed: false,
      date: '2026-04-22',
      time: '09:00',
      duration: '0:30',
      tags: [],
      recurrenceRule: 'FREQ=DAILY',
    };

    expect((await rollForwardRecurringTask(task, 'UTC'))!.date).toBe(
      '2026-04-23',
    );
  });

  test('rolls monthly task forward', async () => {
    const task: Task = {
      name: 'Pay rent',
      completed: false,
      date: '2026-04-01',
      tags: [],
      recurrenceRule: 'FREQ=MONTHLY;BYMONTHDAY=1',
    };

    expect((await rollForwardRecurringTask(task, 'UTC'))!.date).toBe(
      '2026-05-01',
    );
  });

  test('rolls yearly task forward', async () => {
    const task: Task = {
      name: 'Anniversary',
      completed: false,
      date: '2026-04-22',
      tags: [],
      recurrenceRule: 'FREQ=YEARLY',
    };

    expect((await rollForwardRecurringTask(task, 'UTC'))!.date).toBe(
      '2027-04-22',
    );
  });

  test('preserves other task fields', async () => {
    const task: Task = {
      name: 'Gym',
      completed: false,
      date: '2026-04-20',
      time: '07:00',
      duration: '1:00',
      priority: Priority.MEDIUM,
      tags: ['health', 'fitness'],
      description: 'Morning workout',
      link: 'https://gym.com',
      recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
    };

    const result = await rollForwardRecurringTask(task, 'UTC');

    expect(result!.name).toBe('Gym');
    expect(result!.priority).toBe(Priority.MEDIUM);
    expect(result!.tags).toEqual(['health', 'fitness']);
    expect(result!.description).toBe('Morning workout');
    expect(result!.link).toBe('https://gym.com');
  });

  test('clears calendarEventId on roll forward', async () => {
    const task: Task = {
      name: 'Gym',
      completed: false,
      date: '2026-04-20',
      time: '07:00',
      duration: '1:00',
      tags: [],
      recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
      calendarEventId: 'old-event-123',
    };

    expect(
      (await rollForwardRecurringTask(task, 'UTC'))!.calendarEventId,
    ).toBeUndefined();
  });

  test('handles multi-day weekly recurrence (MO,WE,FR)', async () => {
    const task: Task = {
      name: 'Workout',
      completed: false,
      date: '2026-04-22', // Wednesday
      time: '07:00',
      duration: '1:00',
      tags: [],
      recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR',
    };

    expect((await rollForwardRecurringTask(task, 'UTC'))!.date).toBe(
      '2026-04-24', // next Friday
    );
  });
});

// rrule is a CommonJS package. Bun exposes its exports by name, so the tests
// here pass with a direct `const { RRule } = await import('rrule')`. Node puts
// them under `default` instead, and in production that failed with "Cannot read
// properties of undefined (reading 'fromString')". Bun cannot be made to give
// the Node shape, so these tests hand both shapes to the helper directly.
// scripts/checkNodeRuntime.mjs runs the real thing under Node in CI.
describe('pickRRule', () => {
  const Sentinel = class {} as unknown as typeof import('rrule').RRule;

  test('takes RRule by name, the way Bun exposes it', () => {
    const module = { RRule: Sentinel, default: { RRule: undefined } };

    expect(pickRRule(module as never)).toBe(Sentinel);
  });

  test('takes RRule from default, the way Node exposes it', () => {
    const module = { default: { RRule: Sentinel } };

    expect(pickRRule(module as never)).toBe(Sentinel);
  });
});

describe('rollForwardRecurringTask uses the right time zones', () => {
  const weekly = (time?: string): Task => ({
    name: 'Gym',
    completed: false,
    tags: [],
    date: '2026-04-20', // Monday
    time,
    recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO',
  });

  test('logs the completion time in Asia/Taipei', async () => {
    setSystemTime(TAIPEI_NEXT_DAY);

    const result = await rollForwardRecurringTask(weekly(), 'Asia/Taipei');

    expect(result!.log).toBe('Completed 2026-06-17 04:00:00 (Asia/Taipei)');
  });

  test('logs the completion time in America/Los_Angeles', async () => {
    setSystemTime(LOS_ANGELES_PREVIOUS_DAY);

    const result = await rollForwardRecurringTask(
      weekly(),
      'America/Los_Angeles',
    );

    expect(result!.log).toBe(
      'Completed 2026-06-16 20:00:00 (America/Los_Angeles)',
    );
  });

  // The recurrence is computed in UTC, so the next date must not depend on
  // the runtime time zone. These cases set the process time zone so that the
  // UTC date of the next occurrence is a different local date.
  test('next date is unchanged when the runtime is behind UTC', async () => {
    process.env.TZ = 'America/Los_Angeles';

    const result = await rollForwardRecurringTask(weekly(), 'UTC');

    expect(result!.date).toBe('2026-04-27');
  });

  test('next date is unchanged when the runtime is ahead of UTC', async () => {
    process.env.TZ = 'Asia/Taipei';

    const result = await rollForwardRecurringTask(weekly('23:00'), 'UTC');

    expect(result!.date).toBe('2026-04-27');
  });
});
