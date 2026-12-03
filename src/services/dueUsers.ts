/**
 * Tells the daily reminder which users to notify at a given time. Each entry is
 * a Telegram id. The caller reads the tasks and the timezone of those users.
 */
export type DueUsers = (now: Date) => Promise<number[]>;

/**
 * Single-user bot: the first allowed user is always due. The Vercel cron
 * schedule decides when the reminder goes out, not the bot.
 */
export const createSingleUserDueUsers =
  (allowedUsers: readonly number[]): DueUsers =>
  async () =>
    allowedUsers.slice(0, 1);
