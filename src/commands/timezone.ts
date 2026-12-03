import { format, fromZonedTime, toZonedTime } from 'date-fns-tz';
import { InlineKeyboard } from 'grammy';
import { COMMON_TIMEZONES, Command } from '../core/config.js';
import logger from '../core/logger.js';
import type { Task } from '../core/types.js';
import type { BotContext } from '../middlewares/session.js';
import type { TaskService } from '../services/taskService.js';
import { extractArg } from '../utils/index.js';
import { getNoTextMessage } from '../views/generalView.js';

export interface TimezoneCommandDeps {
  tasks: TaskService;
  /**
   * Runs after a new timezone has been saved with the tasks, for example to
   * copy it to a users table. A failure is reported to the user as a failed
   * update, as the tasks are already saved at that point.
   */
  onTimezoneSet?: (userId: number, timezone: string) => Promise<void>;
}

export const createTimezoneCommands = ({
  tasks,
  onTimezoneSet,
}: TimezoneCommandDeps) => {
  const myTimezoneCommand = async (ctx: BotContext) => {
    try {
      ctx.chatAction = 'typing';
      const { metadata } = await tasks.query(ctx.from!.id);
      const timezone = metadata.timezone || 'Not set';
      await ctx.reply(`🌍 Current timezone: *${timezone}*`, {
        parse_mode: 'Markdown',
      });
    } catch (error) {
      logger.errorWithContext({
        userId: ctx.from?.id,
        op: Command.MYTIMEZONE,
        error,
      });
      await ctx.reply('❌ Failed to retrieve timezone.');
    }
  };

  const setTimezoneCommand = async (ctx: BotContext) => {
    if (!ctx.message || !('text' in ctx.message)) {
      return ctx.reply(getNoTextMessage(Command.SETTIMEZONE));
    }

    const text = ctx.message.text!;
    const timezone = extractArg(text, Command.SETTIMEZONE);

    if (!timezone) {
      return ctx.reply('🌍 Select your timezone:', {
        reply_markup: generateTimezoneKeyboard(),
      });
    }

    await applyTimezone(ctx, timezone);
  };

  // --- Shared logic ---

  const applyTimezone = async (ctx: BotContext, timezone: string) => {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: timezone });
    } catch {
      return ctx.reply('❌ Invalid timezone ID. Use /settimezone to pick one.');
    }

    try {
      const { taskData, metadata } = await tasks.query(ctx.from!.id);
      const oldTimezone = metadata.timezone;

      if (oldTimezone === timezone) {
        return ctx.reply(`Timezone is already set to: ${timezone}`);
      }

      metadata.timezone = timezone;

      if (!oldTimezone) {
        await tasks.save(ctx.from!.id, taskData, metadata);
        await onTimezoneSet?.(ctx.from!.id, timezone);
        return ctx.reply(`✅ Timezone set to: *${timezone}*`, {
          parse_mode: 'Markdown',
        });
      }

      taskData.uncompleted = taskData.uncompleted.map((task: Task) => {
        if (task.date && task.time) {
          try {
            const dateTimeStr = `${task.date}T${task.time}:00`;
            const dateInUtc = fromZonedTime(dateTimeStr, oldTimezone);
            const dateInNewTz = toZonedTime(dateInUtc, timezone);
            const formatted = format(dateInNewTz, 'yyyy-MM-dd HH:mm', {
              timeZone: timezone,
            });
            [task.date, task.time] = formatted.split(' ');
          } catch (error) {
            logger.warnWithContext({
              userId: ctx.from?.id,
              op: Command.SETTIMEZONE,
              message: `Failed to convert timezone for task: ${task.name}`,
              error,
            });
          }
        }
        return task;
      });

      await tasks.save(ctx.from!.id, taskData, metadata);
      await onTimezoneSet?.(ctx.from!.id, timezone);

      await ctx.reply(
        `✅ Timezone updated to: *${timezone}*\n\nAll task dates and times have been converted to the new timezone.`,
        { parse_mode: 'Markdown' },
      );
    } catch (error) {
      logger.errorWithContext({
        userId: ctx.from?.id,
        op: Command.SETTIMEZONE,
        error,
      });
      await ctx.reply('❌ Failed to update timezone. Please try again.');
    }
  };

  return { myTimezoneCommand, setTimezoneCommand, applyTimezone };
};

// --- Keyboard ---

const generateTimezoneKeyboard = (): InlineKeyboard => {
  const keyboard = new InlineKeyboard();
  for (const tz of COMMON_TIMEZONES) {
    keyboard.text(tz.name, `tz_${tz.value}`).row();
  }
  keyboard.text('❌ Cancel', 'tz_cancel');
  return keyboard;
};
