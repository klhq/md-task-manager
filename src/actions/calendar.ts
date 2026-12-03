import type { Composer } from 'grammy';
import logger from '../core/logger.js';
import type { Task } from '../core/types.js';
import type { BotContext } from '../middlewares/session.js';
import type { CalendarOpsStore } from '../services/calendarOpsStore.js';
import type { CalendarProviders } from '../services/calendarProviders.js';
import type { TaskService } from '../services/taskService.js';
import { findTaskIdxByName } from '../utils/index.js';

export const registerCalendarAction = (
  composer: Composer<BotContext>,
  {
    tasks,
    calendarOps,
    calendarProviders,
  }: {
    tasks: TaskService;
    calendarOps: CalendarOpsStore;
    calendarProviders: CalendarProviders;
  },
) => {
  composer.callbackQuery(['cal_yes', 'cal_no'], async (ctx) => {
    const action = ctx.match;
    const isYes = action === 'cal_yes';
    const userId = ctx.from!.id;
    const ops = await calendarOps.get(userId);

    await ctx.answerCallbackQuery();

    if (!ops || ops.length === 0) {
      await ctx.editMessageReplyMarkup(undefined);
      return;
    }

    try {
      await ctx.editMessageReplyMarkup(undefined);
    } catch (e) {
      if (e instanceof Error) {
        logger.debugWithContext({
          message: `Failed to remove keyboard: ${e.message}`,
        });
      }
    }

    if (!isYes) {
      await ctx.deleteMessage();
      await calendarOps.clear(userId);
      return;
    }

    try {
      const calendarProvider = await calendarProviders.get(userId);
      if (!calendarProvider) {
        await ctx.reply('📅 No calendar connected. Use /calendar to set up.');
        await calendarOps.clear(userId);
        return;
      }

      const { metadata, taskData } = await tasks.query(userId);

      if (!metadata.timezone) {
        await ctx.reply(
          '❌ Timezone not set. Please use /settimezone then click Yes again.',
        );
        return;
      }

      // Process operations
      let successCount = 0;
      let failCount = 0;

      for (const op of ops) {
        try {
          if (op.type === 'add') {
            const taskIdx = findTaskIdxByName(
              taskData.uncompleted,
              op.taskName,
            );
            if (taskIdx === -1) {
              failCount++;
              continue;
            }
            const task = taskData.uncompleted[taskIdx];

            if (!task.date || !task.time) {
              failCount++;
              continue;
            }

            const eventId = await calendarProvider.createEvent(
              task,
              metadata.timezone,
            );
            if (eventId) {
              task.calendarEventId = eventId;
              successCount++;
            } else {
              failCount++;
            }
          } else if (op.type === 'remove') {
            if (op.calendarEventId) {
              const success = await calendarProvider.deleteEvent(
                op.calendarEventId,
              );
              if (success) successCount++;
              else failCount++;
            }
          } else if (op.type === 'update') {
            let taskIdx = findTaskIdxByName(taskData.uncompleted, op.taskName);
            let task: Task | undefined;

            if (taskIdx !== -1) {
              task = taskData.uncompleted[taskIdx];
            } else {
              taskIdx = findTaskIdxByName(taskData.completed, op.taskName);
              if (taskIdx !== -1) {
                task = taskData.completed[taskIdx];
              }
            }

            if (!task) {
              failCount++;
              continue;
            }

            if (op.calendarEventId) {
              const eventId = await calendarProvider.updateEvent(
                op.calendarEventId,
                task,
                metadata.timezone,
              );
              if (eventId) {
                if (eventId !== task.calendarEventId) {
                  task.calendarEventId = eventId;
                }
                successCount++;
              } else {
                failCount++;
              }
            }
          }
        } catch (e) {
          logger.errorWithContext({
            userId,
            op: 'CALENDAR_BATCH_ITEM',
            error: e,
          });
          failCount++;
        }
      }

      // Save once after all ops
      if (successCount > 0) {
        await tasks.save(userId, taskData, metadata);
      }

      await ctx.reply(
        `✅ Processed ${successCount} calendar operations.` +
          (failCount > 0 ? ` (Failed: ${failCount})` : ''),
      );
    } catch (error) {
      logger.errorWithContext({ userId, op: 'CALENDAR_ACTION', error });
      await ctx.reply('❌ An error occurred.');
    }

    await calendarOps.clear(userId);
  });
};
