import type { Task } from '../core/types.js';

/**
 * One user's calendar, as the calendar confirmation action uses it. The
 * methods match the Google Calendar service and pro's per-user providers.
 */
export interface CalendarProvider {
  createEvent(task: Task, timezone: string): Promise<string | undefined>;
  updateEvent(
    eventId: string,
    task: Task,
    timezone: string,
  ): Promise<string | undefined>;
  deleteEvent(eventId: string): Promise<boolean>;
}

/**
 * Finds the calendar of a user. `undefined` means the user has no calendar
 * connected.
 */
export interface CalendarProviders {
  get(userId: number): Promise<CalendarProvider | undefined>;
}

/**
 * Single-user bot: every user gets the one Google Calendar service. The client
 * is loaded on first use, so the Google libraries stay out of cold start.
 */
export const createSingleUserCalendarProviders = (): CalendarProviders => ({
  get: async () => {
    const { googleCalendarService } = await import(
      '../clients/google-calendar.js'
    );
    return googleCalendarService;
  },
});
