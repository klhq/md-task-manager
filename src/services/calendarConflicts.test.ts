import { describe, expect, test } from 'bun:test';
import type { Task } from '../core/types.js';
import {
  calendarPrompt,
  calendarPromptFor,
  findOverlaps,
  formatConflictWarning,
  getCalendarConflicts,
  listGoogleEvents,
  toCalendarEvents,
} from './calendarConflicts.js';
import type {
  CalendarEvent,
  CalendarProvider,
  CalendarProviders,
} from './calendarProviders.js';

const TZ = 'Asia/Singapore';

const task = (overrides: Partial<Task> = {}): Task => ({
  name: 'Dentist',
  date: '2026-12-10',
  time: '14:00',
  duration: '1:00',
  tags: [],
  completed: false,
  ...overrides,
});

// 2026-12-10 HH:mm in Singapore (UTC+8).
const at = (time: string) => new Date(`2026-12-10T${time}:00+08:00`);

const event = (
  start: string,
  end: string,
  overrides: Partial<CalendarEvent> = {},
): CalendarEvent => ({
  id: `evt-${start}`,
  title: 'Team sync',
  start: at(start),
  end: at(end),
  ...overrides,
});

describe('toCalendarEvents', () => {
  const timed = {
    id: 'a',
    summary: 'Team sync',
    start: { dateTime: '2026-12-10T14:00:00+08:00' },
    end: { dateTime: '2026-12-10T15:00:00+08:00' },
  };

  test('maps a timed event', () => {
    expect(toCalendarEvents([timed])).toEqual([
      {
        id: 'a',
        title: 'Team sync',
        start: new Date('2026-12-10T14:00:00+08:00'),
        end: new Date('2026-12-10T15:00:00+08:00'),
      },
    ]);
  });

  test('uses an empty title when the event has none', () => {
    expect(toCalendarEvents([{ ...timed, summary: undefined }])[0].title).toBe(
      '',
    );
  });

  test('drops all-day events', () => {
    const allDay = {
      id: 'b',
      summary: 'Holiday',
      start: { date: '2026-12-10' },
      end: { date: '2026-12-11' },
    };
    expect(toCalendarEvents([allDay])).toEqual([]);
  });

  test('drops cancelled events', () => {
    expect(toCalendarEvents([{ ...timed, status: 'cancelled' }])).toEqual([]);
  });

  test('drops events marked as free', () => {
    expect(
      toCalendarEvents([{ ...timed, transparency: 'transparent' }]),
    ).toEqual([]);
  });
});

describe('findOverlaps', () => {
  test('finds an event that overlaps the task', () => {
    const events = [event('14:30', '15:30')];
    expect(findOverlaps(task(), TZ, events)).toEqual(events);
  });

  test('finds an event that contains the task', () => {
    const events = [event('13:00', '17:00')];
    expect(findOverlaps(task(), TZ, events)).toEqual(events);
  });

  test('ignores an event that ends exactly when the task starts', () => {
    expect(findOverlaps(task(), TZ, [event('13:00', '14:00')])).toEqual([]);
  });

  test('ignores an event that starts exactly when the task ends', () => {
    expect(findOverlaps(task(), TZ, [event('15:00', '16:00')])).toEqual([]);
  });

  test('treats a task with no duration as one hour long', () => {
    const noDuration = task({ duration: undefined });
    expect(
      findOverlaps(noDuration, TZ, [event('14:50', '15:30')]),
    ).toHaveLength(1);
    expect(findOverlaps(noDuration, TZ, [event('15:00', '15:30')])).toEqual([]);
  });

  test('reads the task time in the given timezone', () => {
    // 14:00 in Los Angeles is 06:00 on the next day in Singapore.
    const events = [event('13:00', '14:00')];
    expect(
      findOverlaps(
        task({ date: '2026-12-09', time: '21:00' }),
        'America/Los_Angeles',
        events,
      ),
    ).toHaveLength(1);
  });

  test('ignores the task own event', () => {
    const own = event('14:00', '15:00', { id: 'mine' });
    expect(findOverlaps(task(), TZ, [own], 'mine')).toEqual([]);
  });

  test('keeps other events when one is excluded', () => {
    const own = event('14:00', '15:00', { id: 'mine' });
    const other = event('14:30', '15:30', { id: 'other' });
    expect(findOverlaps(task(), TZ, [own, other], 'mine')).toEqual([other]);
  });

  test('finds nothing for a task with no date or time', () => {
    const events = [event('14:00', '15:00')];
    expect(findOverlaps(task({ time: undefined }), TZ, events)).toEqual([]);
    expect(findOverlaps(task({ date: undefined }), TZ, events)).toEqual([]);
  });
});

describe('formatConflictWarning', () => {
  test('lists each event with its time range in the timezone', () => {
    const text = formatConflictWarning(
      [event('14:00', '15:00'), event('14:30', '15:30', { title: 'Lunch' })],
      TZ,
    );
    expect(text).toBe(
      [
        '⚠️ This overlaps with 2 events on your calendar:',
        '• Team sync (14:00-15:00)',
        '• Lunch (14:30-15:30)',
      ].join('\n'),
    );
  });

  test('uses the singular for one event', () => {
    expect(formatConflictWarning([event('14:00', '15:00')], TZ)).toStartWith(
      '⚠️ This overlaps with 1 event on your calendar:',
    );
  });

  test('shows (No title) for an event without a title', () => {
    expect(
      formatConflictWarning([event('14:00', '15:00', { title: '' })], TZ),
    ).toContain('• (No title) (14:00-15:00)');
  });

  test('lists at most 5 events and counts the rest', () => {
    const many = Array.from({ length: 7 }, (_, i) =>
      event('14:00', '15:00', { title: `E${i + 1}`, id: `e${i}` }),
    );
    const lines = formatConflictWarning(many, TZ).split('\n');
    expect(lines[0]).toBe('⚠️ This overlaps with 7 events on your calendar:');
    expect(lines.slice(1, 6).map((l) => l.slice(2, 4))).toEqual([
      'E1',
      'E2',
      'E3',
      'E4',
      'E5',
    ]);
    expect(lines[6]).toBe('and 2 more');
    expect(lines).toHaveLength(7);
  });
});

describe('getCalendarConflicts', () => {
  const providerWith = (listEvents: CalendarProvider['listEvents']) =>
    ({
      createEvent: async () => undefined,
      updateEvent: async () => undefined,
      deleteEvent: async () => true,
      listEvents,
    }) as CalendarProvider;

  test('asks the calendar for the task window and returns the overlaps', async () => {
    const calls: Date[][] = [];
    const provider = providerWith(async (start, end) => {
      calls.push([start, end]);
      return [event('14:30', '15:30'), event('16:00', '17:00')];
    });
    const result = await getCalendarConflicts(provider, task(), TZ);
    expect(calls).toEqual([[at('14:00'), at('15:00')]]);
    expect(result).toEqual([event('14:30', '15:30')]);
  });

  test('returns nothing when the user has no calendar', async () => {
    expect(await getCalendarConflicts(undefined, task(), TZ)).toEqual([]);
  });

  test('returns nothing and does not throw when listing fails', async () => {
    const provider = providerWith(async () => {
      throw new Error('token expired');
    });
    expect(await getCalendarConflicts(provider, task(), TZ)).toEqual([]);
  });

  test('does not call the calendar for a task with no time', async () => {
    let called = false;
    const provider = providerWith(async () => {
      called = true;
      return [];
    });
    await getCalendarConflicts(provider, task({ time: undefined }), TZ);
    expect(called).toBe(false);
  });

  test('passes the own event id through so it is ignored', async () => {
    const provider = providerWith(async () => [
      event('14:00', '15:00', { id: 'mine' }),
    ]);
    expect(await getCalendarConflicts(provider, task(), TZ, 'mine')).toEqual(
      [],
    );
  });
});

describe('calendarPrompt', () => {
  test('is the plain question when nothing conflicts', () => {
    expect(calendarPrompt('Add this task to Google Calendar', [], TZ)).toBe(
      'Add this task to Google Calendar?',
    );
  });

  test('puts the warning first and asks "anyway" when events conflict', () => {
    const conflicts = [event('14:00', '15:00')];
    expect(calendarPrompt('Update Google Calendar Event', conflicts, TZ)).toBe(
      `${formatConflictWarning(conflicts, TZ)}\n\nUpdate Google Calendar Event anyway?`,
    );
  });
});

describe('listGoogleEvents', () => {
  test('lists single events in the window, in start order, and maps them', async () => {
    const params: unknown[] = [];
    const api = {
      events: {
        list: async (p: unknown) => {
          params.push(p);
          return {
            data: {
              items: [
                {
                  id: 'a',
                  summary: 'Team sync',
                  start: { dateTime: '2026-12-10T14:00:00+08:00' },
                  end: { dateTime: '2026-12-10T15:00:00+08:00' },
                },
                {
                  id: 'b',
                  start: { date: '2026-12-10' },
                  end: { date: '2026-12-11' },
                },
              ],
            },
          };
        },
      },
    };
    const events = await listGoogleEvents(
      api,
      'cal-1',
      at('14:00'),
      at('15:00'),
    );
    expect(params).toEqual([
      {
        calendarId: 'cal-1',
        timeMin: at('14:00').toISOString(),
        timeMax: at('15:00').toISOString(),
        singleEvents: true,
        orderBy: 'startTime',
        maxResults: 50,
      },
    ]);
    expect(events).toEqual([event('14:00', '15:00', { id: 'a' })]);
  });

  test('returns nothing when the response has no items', async () => {
    const api = { events: { list: async () => ({ data: {} }) } };
    expect(
      await listGoogleEvents(api, 'cal-1', at('14:00'), at('15:00')),
    ).toEqual([]);
  });

  test('lets an API error through so the caller can log it', async () => {
    const api = {
      events: {
        list: async () => {
          throw new Error('403');
        },
      },
    };
    await expect(
      listGoogleEvents(api, 'cal-1', at('14:00'), at('15:00')),
    ).rejects.toThrow('403');
  });
});

describe('calendarPromptFor', () => {
  const provider = (events: CalendarEvent[]): CalendarProvider => ({
    createEvent: async () => undefined,
    updateEvent: async () => undefined,
    deleteEvent: async () => true,
    listEvents: async () => events,
  });
  const args = (providers: CalendarProviders) => ({
    providers,
    userId: 7,
    task: task(),
    timezone: TZ,
    question: 'Add this task to Google Calendar',
  });

  test('asks "anyway" with the warning when the sender calendar has a clash', async () => {
    const text = await calendarPromptFor(
      args({ get: async () => provider([event('14:30', '15:30')]) }),
    );
    expect(text).toEndWith('Add this task to Google Calendar anyway?');
    expect(text).toContain('• Team sync (14:30-15:30)');
  });

  test('looks up the calendar of the given user', async () => {
    const asked: number[] = [];
    await calendarPromptFor(
      args({
        get: async (userId) => {
          asked.push(userId);
          return provider([]);
        },
      }),
    );
    expect(asked).toEqual([7]);
  });

  test('keeps the plain question when the lookup of the calendar fails', async () => {
    const text = await calendarPromptFor(
      args({
        get: async () => {
          throw new Error('refresh token revoked');
        },
      }),
    );
    expect(text).toBe('Add this task to Google Calendar?');
  });
});
