import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import logger from '../core/logger.js';
import type { Task } from '../core/types.js';
import type {
  CalendarEvent,
  CalendarProvider,
  CalendarProviders,
} from './calendarProviders.js';

const DEFAULT_DURATION_MINUTES = 60;
const MAX_LISTED_EVENTS = 5;

/** The fields of a Google Calendar event that decide whether it can conflict. */
export interface GoogleEventItem {
  id?: string | null;
  summary?: string | null;
  status?: string | null;
  transparency?: string | null;
  start?: { dateTime?: string | null; date?: string | null } | null;
  end?: { dateTime?: string | null; date?: string | null } | null;
}

/**
 * Turns Google events into calendar events and drops the ones that cannot
 * block a slot: cancelled events, events marked as free, and all-day events.
 */
export const toCalendarEvents = (items: GoogleEventItem[]): CalendarEvent[] => {
  const events: CalendarEvent[] = [];
  for (const item of items) {
    if (item.status === 'cancelled') continue;
    if (item.transparency === 'transparent') continue;
    const start = item.start?.dateTime;
    const end = item.end?.dateTime;
    if (!start || !end) continue;
    events.push({
      id: item.id ?? undefined,
      title: item.summary ?? '',
      start: new Date(start),
      end: new Date(end),
    });
  }
  return events;
};

const durationMinutes = (duration?: string): number => {
  const match = duration ? /(\d+):(\d+)/.exec(duration) : null;
  if (!match) return DEFAULT_DURATION_MINUTES;
  return Number.parseInt(match[1], 10) * 60 + Number.parseInt(match[2], 10);
};

/** The time a task occupies, or `undefined` when it has no date and time. */
const taskWindow = (task: Task, timezone: string) => {
  if (!task.date || !task.time) return undefined;
  const start = fromZonedTime(`${task.date}T${task.time}:00`, timezone);
  const end = new Date(
    start.getTime() + durationMinutes(task.duration) * 60_000,
  );
  return { start, end };
};

/**
 * The events that overlap the task. An event that ends when the task starts,
 * or starts when it ends, does not overlap. `excludeEventId` skips the task's
 * own event when the task is being updated.
 */
export const findOverlaps = (
  task: Task,
  timezone: string,
  events: CalendarEvent[],
  excludeEventId?: string,
): CalendarEvent[] => {
  const window = taskWindow(task, timezone);
  if (!window) return [];
  return events.filter(
    (e) =>
      (excludeEventId === undefined || e.id !== excludeEventId) &&
      e.start < window.end &&
      e.end > window.start,
  );
};

export const formatConflictWarning = (
  conflicts: CalendarEvent[],
  timezone: string,
): string => {
  const noun = conflicts.length === 1 ? 'event' : 'events';
  const lines = [
    `⚠️ This overlaps with ${conflicts.length} ${noun} on your calendar:`,
  ];
  for (const e of conflicts.slice(0, MAX_LISTED_EVENTS)) {
    const from = formatInTimeZone(e.start, timezone, 'HH:mm');
    const to = formatInTimeZone(e.end, timezone, 'HH:mm');
    lines.push(`• ${e.title || '(No title)'} (${from}-${to})`);
  }
  if (conflicts.length > MAX_LISTED_EVENTS) {
    lines.push(`and ${conflicts.length - MAX_LISTED_EVENTS} more`);
  }
  return lines.join('\n');
};

/**
 * The text of the calendar confirmation. `question` has no question mark, for
 * example "Add this task to Google Calendar". With conflicts the warning comes
 * first and the question asks "anyway".
 */
export const calendarPrompt = (
  question: string,
  conflicts: CalendarEvent[],
  timezone: string,
): string =>
  conflicts.length === 0
    ? `${question}?`
    : `${formatConflictWarning(conflicts, timezone)}\n\n${question} anyway?`;

/**
 * The calendar events that overlap the task. It never throws: with no calendar,
 * no time on the task, or a calendar that cannot be read, the answer is "no
 * conflicts", so the user is never blocked from adding the event.
 */
export const getCalendarConflicts = async (
  provider: CalendarProvider | undefined,
  task: Task,
  timezone: string,
  excludeEventId?: string,
): Promise<CalendarEvent[]> => {
  if (!provider) return [];
  const window = taskWindow(task, timezone);
  if (!window) return [];
  try {
    const events = await provider.listEvents(window.start, window.end);
    return findOverlaps(task, timezone, events, excludeEventId);
  } catch (error) {
    logger.errorWithContext({
      op: 'CALENDAR_CONFLICT_CHECK',
      error,
      message: 'Could not read the calendar to check for conflicts',
    });
    return [];
  }
};

/** The part of the Google Calendar client that `listGoogleEvents` calls. */
export interface GoogleEventsApi {
  events: {
    list(params: {
      calendarId: string;
      timeMin: string;
      timeMax: string;
      singleEvents: boolean;
      orderBy: string;
      maxResults: number;
    }): Promise<{ data: { items?: GoogleEventItem[] | null } }>;
  };
}

/**
 * Lists the events of a Google calendar between `start` and `end`. Recurring
 * events come back as the single occurrences inside the window.
 */
export const listGoogleEvents = async (
  api: GoogleEventsApi,
  calendarId: string,
  start: Date,
  end: Date,
): Promise<CalendarEvent[]> => {
  const { data } = await api.events.list({
    calendarId,
    timeMin: start.toISOString(),
    timeMax: end.toISOString(),
    singleEvents: true,
    orderBy: 'startTime',
    maxResults: 50,
  });
  return toCalendarEvents(data.items ?? []);
};

/**
 * The calendar confirmation text for a task that has a date and a time. It
 * looks at the calendar of `userId`, and it never throws: a calendar that
 * cannot be found or read gives the plain question.
 */
export const calendarPromptFor = async ({
  providers,
  userId,
  task,
  timezone,
  question,
  excludeEventId,
}: {
  providers: CalendarProviders;
  userId: number;
  task: Task;
  timezone: string;
  question: string;
  excludeEventId?: string;
}): Promise<string> => {
  let conflicts: CalendarEvent[] = [];
  try {
    conflicts = await getCalendarConflicts(
      await providers.get(userId),
      task,
      timezone,
      excludeEventId,
    );
  } catch (error) {
    logger.errorWithContext({
      userId,
      op: 'CALENDAR_CONFLICT_CHECK',
      error,
      message: 'Could not find the calendar to check for conflicts',
    });
  }
  return calendarPrompt(question, conflicts, timezone);
};
