import { Command } from '../core/config.js';
import type { BotContext } from '../middlewares/session.js';
import type { TaskService } from '../services/taskService.js';
import { logAndReplyError } from '../utils/index.js';

export const createClearCompletedCommand =
  ({ tasks }: { tasks: TaskService }) =>
  async (ctx: BotContext) => {
    try {
      ctx.chatAction = 'typing';
      const { taskData, metadata } = await tasks.query(ctx.from!.id);
      taskData.completed = [];
      const success = await tasks.save(ctx.from!.id, taskData, metadata);
      if (success) {
        await ctx.reply('Cleared all completed tasks!');
      } else {
        await ctx.reply('❌ Failed to clear completed tasks.');
      }
    } catch (error) {
      await logAndReplyError(
        ctx,
        Command.CLEARCOMPLETED,
        error,
        '❌ Failed to clear completed tasks.',
      );
    }
  };
