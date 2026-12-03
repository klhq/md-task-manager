import type { Bot } from 'grammy';
import type { Context } from 'hono';
import logger from '../core/logger.js';
import type { BotContext } from '../middlewares/session.js';
import type { DueUsers } from '../services/dueUsers.js';
import type { TaskService } from '../services/taskService.js';
import { getTasksByDay } from '../utils/index.js';
import { getTodaysTasksMessage } from '../views/generalView.js';

export interface CronHandlerDeps {
  tasks: TaskService;
  /** The users to remind in this run. */
  dueUsers: DueUsers;
}

export const createCronHandler =
  ({ tasks, dueUsers }: CronHandlerDeps) =>
  async (c: Context, bot: Bot<BotContext>) => {
    const now = new Date();

    const userIds = await dueUsers(now);

    if (userIds.length === 0) {
      return c.json(
        { success: true, message: 'No users to notify this hour' },
        200,
      );
    }

    const results: { userId: number; status: string }[] = [];

    for (const userId of userIds) {
      try {
        const { taskData, metadata } = await tasks.query(userId);

        if (!metadata.timezone) {
          results.push({ userId, status: 'skipped:no_timezone' });
          continue;
        }

        const dailyTasks = getTasksByDay(
          taskData.uncompleted,
          now,
          metadata.timezone,
        );

        if (dailyTasks.length === 0) {
          results.push({ userId, status: 'skipped:no_tasks' });
          continue;
        }

        const message = getTodaysTasksMessage(
          dailyTasks,
          metadata.timezone,
          '🔔',
          'Daily Reminder',
        );

        await bot.api.sendMessage(userId, message, {
          parse_mode: 'MarkdownV2',
        });

        results.push({ userId, status: 'notified' });
      } catch (error) {
        logger.errorWithContext({
          userId,
          op: 'CRON_NOTIFICATION',
          error,
        });
        results.push({ userId, status: 'error' });
      }
    }

    const notified = results.filter((r) => r.status === 'notified').length;
    logger.infoWithContext({
      op: 'CRON',
      message: `Processed ${userIds.length} users, notified ${notified}`,
    });

    return c.json({ success: true, results }, 200);
  };
