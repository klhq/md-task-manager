import { generateTaskPickerKeyboard } from '../actions/taskPicker.js';
import { Command } from '../core/config.js';
import type { BotContext } from '../middlewares/session.js';
import type { TaskService } from '../services/taskService.js';
import {
  extractArg,
  findTaskIdxByName,
  logAndReplyError,
} from '../utils/index.js';
import {
  NO_TASK_MESSAGE,
  TASK_NOT_FOUND_MESSAGE,
} from '../views/generalView.js';

export const createEditCommand =
  ({ tasks }: { tasks: TaskService }) =>
  async (
    ctx: BotContext,
    enterEditScene: (ctx: BotContext, taskIdx: number) => Promise<void>,
  ) => {
    if (!ctx.message || !('text' in ctx.message)) {
      return ctx.reply('❌ Please provide a task name to edit');
    }
    ctx.chatAction = 'typing';

    const text = ctx.message.text!;
    const arg = extractArg(text, Command.EDIT);

    try {
      if (!arg) {
        const { taskData } = await tasks.query(ctx.from!.id);
        if (taskData.uncompleted.length === 0) {
          return ctx.reply(NO_TASK_MESSAGE);
        }
        return ctx.reply('Select a task to edit:', {
          reply_markup: generateTaskPickerKeyboard(
            taskData.uncompleted,
            'edit',
            'u',
            0,
          ),
        });
      }

      const { taskData } = await tasks.query(ctx.from!.id);
      const taskIdx = findTaskIdxByName(taskData.uncompleted, arg);

      if (taskIdx === -1) {
        if (findTaskIdxByName(taskData.completed, arg) !== -1) {
          return ctx.reply(
            '⚠️ Task is completed. Please uncomplete it first to edit.',
          );
        }
        return ctx.reply(TASK_NOT_FOUND_MESSAGE);
      }

      await enterEditScene(ctx, taskIdx);
    } catch (error) {
      await logAndReplyError(
        ctx,
        Command.EDIT,
        error,
        '❌ Error initiating edit. Please try again.',
      );
    }
  };
