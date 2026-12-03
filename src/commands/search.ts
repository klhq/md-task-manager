import { Command } from '../core/config.js';
import type { BotContext } from '../middlewares/session.js';
import type { TaskService } from '../services/taskService.js';
import {
  escapeMarkdownV2,
  extractArg,
  formatTaskListStr,
  logAndReplyError,
} from '../utils/index.js';

export const createSearchCommand =
  ({ tasks }: { tasks: TaskService }) =>
  async (ctx: BotContext) => {
    try {
      ctx.chatAction = 'typing';
      const text =
        ctx.message && 'text' in ctx.message ? ctx.message.text! : '';
      const arg = extractArg(text, Command.SEARCH).trim();

      if (!arg) {
        return ctx.reply(
          '🔍 Usage: /search <keyword>\n\nSearches task names and descriptions.',
        );
      }

      const words = arg.toLowerCase().split(/\s+/);

      const { taskData } = await tasks.query(ctx.from!.id);

      const allTasks = taskData.uncompleted.concat(taskData.completed);
      const matches = allTasks.filter((task) => {
        const haystack = `${task.name} ${task.description ?? ''}`.toLowerCase();
        return words.every((word) => haystack.includes(word));
      });

      if (matches.length === 0) {
        return ctx.reply(`🔍 No tasks found matching "${arg}".`);
      }

      const escaped = escapeMarkdownV2(arg);
      const message = `🔍 *Search: "${escaped}"* \\(${matches.length} result${matches.length > 1 ? 's' : ''}\\)\n\n${formatTaskListStr(matches, true)}`;

      await ctx.reply(message, { parse_mode: 'MarkdownV2' });
    } catch (error) {
      await logAndReplyError(
        ctx,
        Command.SEARCH,
        error,
        '❌ Error searching tasks.',
      );
    }
  };
