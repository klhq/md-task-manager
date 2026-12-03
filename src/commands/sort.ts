import { generateSortKeyboard } from '../actions/sort.js';
import { Command } from '../core/config.js';
import type { BotContext } from '../middlewares/session.js';
import type { TaskService } from '../services/taskService.js';
import { logAndReplyError } from '../utils/index.js';

export const createSortCommand =
  ({ tasks }: { tasks: TaskService }) =>
  async (ctx: BotContext) => {
    try {
      ctx.chatAction = 'typing';
      const { taskData } = await tasks.query(ctx.from!.id);

      if (taskData.uncompleted.length === 0) {
        return ctx.reply('📭 No tasks to sort.');
      }

      await ctx.reply(
        '🔀 *Sort Tasks*\n\nChoose how to sort your uncompleted tasks:',
        {
          parse_mode: 'MarkdownV2',
          reply_markup: generateSortKeyboard(),
        },
      );
    } catch (error) {
      await logAndReplyError(
        ctx,
        Command.SORT,
        error,
        '❌ Error loading tasks. Please try again.',
      );
    }
  };
