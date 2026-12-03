import { Command } from '../core/config.js';
import type { Task } from '../core/types.js';
import type { BotContext } from '../middlewares/session.js';
import type { TaskService } from '../services/taskService.js';
import {
  extractArg,
  formatTaskListStr,
  logAndReplyError,
  parseTags,
} from '../utils/index.js';
import { NO_TASK_MESSAGE } from '../views/generalView.js';

export const createListCommand =
  ({ tasks }: { tasks: TaskService }) =>
  async (ctx: BotContext) => {
    try {
      ctx.chatAction = 'typing';
      const text =
        ctx.message && 'text' in ctx.message ? ctx.message.text! : '';
      const arg = extractArg(text, Command.LIST).trim();

      const { taskData } = await tasks.query(ctx.from!.id);

      let tasksToDisplay: Task[];
      let title: string;
      let showStatus = false;

      if (!arg) {
        // Default: show pending tasks
        tasksToDisplay = taskData.uncompleted;
        title = '📋 *Pending Tasks*';
      } else if (arg.toLowerCase() === 'all') {
        // Show all tasks
        tasksToDisplay = taskData.uncompleted.concat(taskData.completed);
        title = '📚 *All Tasks*';
        showStatus = true;
      } else {
        // Filter by tags
        const filterTags = parseTags(arg);
        if (filterTags.length === 0) {
          return ctx.reply(
            '❌ Invalid filter. Use /list, /list all, or /list #tag',
          );
        }

        tasksToDisplay = taskData.uncompleted.filter((task) =>
          filterTags.every((filterTag) =>
            task.tags.some((taskTag) => taskTag.toLowerCase() === filterTag),
          ),
        );

        const tagStr = filterTags.map((t) => `#${t}`).join(' ');
        title = `🏷️ *Tasks with ${tagStr}*`;
      }

      if (tasksToDisplay.length === 0) {
        return ctx.reply(NO_TASK_MESSAGE);
      }

      const message = `${title}\n\n${formatTaskListStr(tasksToDisplay, showStatus)}`;

      await ctx.reply(message, { parse_mode: 'MarkdownV2' });
    } catch (error) {
      await logAndReplyError(
        ctx,
        Command.LIST,
        error,
        '❌ Error fetching tasks.',
      );
    }
  };
