import { Composer, InlineKeyboard } from 'grammy';
import { generateAiTask } from '../clients/ai.js';
import { Command } from '../core/config.js';
import type { Task } from '../core/types.js';
import type { BotContext } from '../middlewares/session.js';
import { calendarPromptFor } from '../services/calendarConflicts.js';
import type { CalendarOpsStore } from '../services/calendarOpsStore.js';
import type { CalendarProviders } from '../services/calendarProviders.js';
import type { TaskService } from '../services/taskService.js';
import {
  extractArg,
  findTaskIdxByName,
  findTimeConflictingTask,
  formatOperatedTaskStr,
  formatTimeRange,
  logAndReplyError,
  parseUserText,
  promptCalendarAction,
} from '../utils/index.js';
import { getNoTextMessage } from '../views/generalView.js';

export const createAdd = ({
  tasks,
  calendarOps,
  calendarProviders,
}: {
  tasks: TaskService;
  calendarOps: CalendarOpsStore;
  calendarProviders: CalendarProviders;
}) => {
  // --- Core add logic ---

  const processAdd = async (ctx: BotContext, input: string) => {
    try {
      const { metadata, taskData } = await tasks.query(ctx.from!.id);

      if (!metadata.timezone) {
        return ctx.reply(
          '❌ Timezone not set. Please set your timezone first using /settimezone command.',
        );
      }

      let task: Task;
      try {
        task = await processNewTask(input, metadata.timezone);
      } catch (error) {
        return ctx.reply(
          `❌ ${error instanceof Error ? error.message : 'Failed to add task due to an unknown error.'}`,
        );
      }

      const timeConflictingTask = findTimeConflictingTask(
        task,
        taskData.uncompleted,
      );

      if (timeConflictingTask) {
        return ctx.reply(
          `❌ Time conflict with existing task: "${timeConflictingTask.name}" (Date: ${timeConflictingTask.date}, Time: ${formatTimeRange(timeConflictingTask.time!, timeConflictingTask.duration!)})`,
        );
      }

      task.name = getUniqueTaskName(task.name, taskData.uncompleted);
      taskData.uncompleted.unshift(task);
      await tasks.save(ctx.from!.id, taskData, metadata);

      const response = formatOperatedTaskStr(task, {
        command: Command.ADD,
        prefix: '✅ ',
      });

      await ctx.reply(response, { parse_mode: 'MarkdownV2' });

      if (task.date && task.time) {
        await promptCalendarAction(
          ctx,
          await calendarPromptFor({
            providers: calendarProviders,
            userId: ctx.from!.id,
            task,
            timezone: metadata.timezone,
            question: 'Add this task to Google Calendar',
          }),
          [{ type: 'add', taskName: task.name }],
          calendarOps,
        );
      }
    } catch (error) {
      await logAndReplyError(
        ctx,
        Command.ADD,
        error,
        '❌ Error adding task. Please try again.',
      );
    }
  };

  const addCommand = async (ctx: BotContext) => {
    if (!ctx.message || !('text' in ctx.message)) {
      return ctx.reply(getNoTextMessage(Command.ADD));
    }
    ctx.chatAction = 'typing';

    const text = ctx.message.text!;
    const arg = extractArg(text, Command.ADD);

    if (!arg) {
      ctx.session.awaitingAdd = true;
      return ctx.reply(
        '📝 What task would you like to add?\n\n_e.g. "Buy groceries tomorrow at 15:00 #shopping"_',
        {
          parse_mode: 'Markdown',
          reply_markup: new InlineKeyboard().text('❌ Cancel', 'add_cancel'),
        },
      );
    }

    await processAdd(ctx, arg);
  };

  // Composer to handle the follow-up text message
  const addSceneComposer = new Composer<BotContext>();

  addSceneComposer.callbackQuery('add_cancel', async (ctx) => {
    await ctx.answerCallbackQuery();
    ctx.session.awaitingAdd = undefined;
    await ctx.editMessageText('❌ Add cancelled.');
  });

  addSceneComposer.on('message:text', async (ctx, next) => {
    if (!ctx.session.awaitingAdd) return next();

    ctx.session.awaitingAdd = undefined;
    await processAdd(ctx, ctx.message.text);
  });

  return { addCommand, addSceneComposer };
};

// --- Helpers ---

const getUniqueTaskName = (taskName: string, tasks: Task[]): string => {
  let uniqueName = taskName;

  if (findTaskIdxByName(tasks, uniqueName) === -1) {
    return uniqueName;
  }

  const match = taskName.match(/^(.+?)\s*\((\d+)\)$/);

  if (match) {
    const baseName = match[1];
    let counter = parseInt(match[2], 10);
    do {
      counter++;
      uniqueName = `${baseName} (${counter})`;
    } while (findTaskIdxByName(tasks, uniqueName) !== -1);
  } else {
    let counter = 1;
    do {
      uniqueName = `${taskName} (${counter})`;
      counter++;
    } while (findTaskIdxByName(tasks, uniqueName) !== -1);
  }

  return uniqueName;
};

const processNewTask = async (
  userText: string,
  timezone: string,
): Promise<Task> => {
  const { tags, text } = parseUserText(userText);
  const task = await generateAiTask(text, tags, timezone);
  return { completed: false, ...task, tags };
};
