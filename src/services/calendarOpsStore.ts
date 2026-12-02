import type { CalendarOpSession } from '../core/types.js';

/**
 * Holds the calendar operations a user still has to confirm. HTTP routes
 * read and write it outside a bot context, so it is keyed by user id.
 */
export interface CalendarOpsStore {
  set(userId: number, ops: CalendarOpSession[]): Promise<void>;
  get(userId: number): Promise<CalendarOpSession[] | undefined>;
  clear(userId: number): Promise<void>;
}

export const createInMemoryCalendarOpsStore = (): CalendarOpsStore => {
  const pending = new Map<number, CalendarOpSession[]>();

  return {
    set: async (userId, ops) => {
      pending.set(userId, ops);
    },
    get: async (userId) => pending.get(userId),
    clear: async (userId) => {
      pending.delete(userId);
    },
  };
};
