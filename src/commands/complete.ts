import { generateTaskPickerKeyboard } from '../actions/taskPicker.js';
import { Command } from '../core/config.js';
import type { CalendarOpSession } from '../core/types.js';
import type { BotContext } from '../middlewares/session.js';
import type { CalendarOpsStore } from '../services/calendarOpsStore.js';
import type { TaskService } from '../services/taskService.js';
import {
  extractArg,
  findTaskIdxByName,
  logAndReplyError,
  markTaskCompleted,
  promptCalendarAction,
  rollForwardRecurringTask,
} from '../utils/index.js';
import {
  getNoTextMessage,
  NO_TASK_MESSAGE,
  TASK_NOT_FOUND_MESSAGE,
} from '../views/generalView.js';

export interface CompleteCommandDeps {
  tasks: TaskService;
  calendarOps: CalendarOpsStore;
  /**
   * Called after a recurring task has been rolled forward, for example to keep
   * a completion history. It must not block the reply, so it returns nothing
   * to wait for and has to handle its own failures.
   */
  recordCompletion?: (
    userId: number,
    taskName: string,
    recurrenceRule: string,
  ) => void;
}

export const createCompleteCommand =
  ({ tasks, calendarOps, recordCompletion }: CompleteCommandDeps) =>
  async (ctx: BotContext) => {
    try {
      ctx.chatAction = 'typing';
      if (!ctx.message || !('text' in ctx.message)) {
        return ctx.reply(getNoTextMessage(Command.COMPLETE));
      }

      const text = ctx.message.text!;
      const arg = extractArg(text, Command.COMPLETE);

      if (!arg) {
        const { taskData } = await tasks.query(ctx.from!.id);
        if (taskData.uncompleted.length === 0)
          return ctx.reply(NO_TASK_MESSAGE);
        return ctx.reply('Select a task to complete:', {
          reply_markup: generateTaskPickerKeyboard(
            taskData.uncompleted,
            'complete',
            'u',
            0,
          ),
        });
      }

      const { taskData, metadata } = await tasks.query(ctx.from!.id);
      const taskIdx = findTaskIdxByName(taskData.uncompleted, arg);
      if (taskIdx === -1) {
        return ctx.reply(TASK_NOT_FOUND_MESSAGE);
      }

      const task = taskData.uncompleted[taskIdx];
      const rolledForward = await rollForwardRecurringTask(
        task,
        metadata.timezone,
      );

      if (rolledForward) {
        // Recurring task: replace with the rolled-forward version
        const oldCalendarEventId = task.calendarEventId;
        taskData.uncompleted[taskIdx] = rolledForward;
        await tasks.save(ctx.from!.id, taskData, metadata);

        recordCompletion?.(ctx.from!.id, task.name, task.recurrenceRule!);

        const nextDay = new Date(
          `${rolledForward.date}T00:00:00Z`,
        ).toLocaleDateString('en-US', { weekday: 'long' });
        await ctx.reply(
          `🔁 Completed: ${arg}\nNext: ${rolledForward.date} (${nextDay})`,
        );

        // Calendar: prompt to remove the old event and add the new one
        const ops: CalendarOpSession[] = [];
        if (oldCalendarEventId) {
          ops.push({
            type: 'remove',
            taskName: task.name,
            calendarEventId: oldCalendarEventId,
          });
        }
        if (rolledForward.date && rolledForward.time) {
          ops.push({ type: 'add', taskName: rolledForward.name });
        }
        if (ops.length > 0) {
          await promptCalendarAction(
            ctx,
            oldCalendarEventId
              ? 'Update Google Calendar for next occurrence?'
              : 'Add next occurrence to Google Calendar?',
            ops,
            calendarOps,
          );
        }
      } else {
        // Non-recurring task: normal complete
        markTaskCompleted(task, metadata.timezone);
        await tasks.save(ctx.from!.id, taskData, metadata);
        await ctx.reply(`✅ Completed: ${arg}`);
      }
    } catch (error) {
      await logAndReplyError(
        ctx,
        Command.COMPLETE,
        error,
        '❌ Error completing task. Please try again.',
      );
    }
  };
