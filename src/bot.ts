import { autoChatAction } from '@grammyjs/auto-chat-action';
import { Bot, Composer } from 'grammy';
import { registerCalendarAction } from './actions/calendar.js';
import { registerSortAction } from './actions/sort.js';
import { registerTaskPickerAction } from './actions/taskPicker.js';
import { aboutCommand } from './commands/about.js';
import { createAdd } from './commands/add.js';
import { createClearCompletedCommand } from './commands/clearCompleted.js';
import { createCompleteCommand } from './commands/complete.js';
import { createEditCommand } from './commands/edit.js';
import { createListCommand } from './commands/list.js';
import { createRemoveCommand } from './commands/remove.js';
import { createSearchCommand } from './commands/search.js';
import { createSortCommand } from './commands/sort.js';
import { createTimezoneCommands } from './commands/timezone.js';
import { createTodayCommand } from './commands/today.js';
import { createUndoCommand } from './commands/undo.js';
import { whatsnewCommand } from './commands/whatsnew.js';
import { calendarOps, calendarProviders, tasks, undo } from './container.js';
import { Command, IS_PROD } from './core/config.js';
import logger from './core/logger.js';
import { allowlist } from './middlewares/allowlist.js';
import { type BotContext, sessionMiddleware } from './middlewares/session.js';
import { createEditScene } from './scenes/editTaskScene.js';
import { START_WORDING } from './views/generalView.js';

const token = process.env.TELEGRAM_BOT_TOKEN;

if (!token) {
  logger.errorWithContext({ message: 'TELEGRAM_BOT_TOKEN is required!' });
  process.exit(1);
}

if (!IS_PROD) {
  void import('node:dns').then((dns) => dns.setDefaultResultOrder('ipv4first'));
}

const bot = new Bot<BotContext>(token);

bot.use(sessionMiddleware);
bot.use(autoChatAction());

bot.catch((err) => {
  logger.errorWithContext({
    op: 'GRAMMY',
    error: err.error instanceof Error ? err.error.message : err.error,
  });
});

const infoComposer = new Composer<BotContext>();
infoComposer.command(Command.ABOUT, aboutCommand);
infoComposer.command(Command.WHATSNEW, whatsnewCommand);

const { addCommand, addSceneComposer } = createAdd({
  tasks,
  calendarOps,
  calendarProviders,
});
const editCommand = createEditCommand({ tasks });
const { editSceneComposer, enterEditScene } = createEditScene({
  tasks,
  calendarOps,
  calendarProviders,
});
const { applyTimezone, myTimezoneCommand, setTimezoneCommand } =
  createTimezoneCommands({ tasks });

export const opComposer = new Composer<BotContext>();

// Scene composers must be mounted before commands for session isolation
opComposer.use(addSceneComposer);
opComposer.use(editSceneComposer);
opComposer.use(allowlist);

opComposer.command(Command.ADD, addCommand);
opComposer.command(Command.LIST, createListCommand({ tasks }));
opComposer.command(
  Command.COMPLETE,
  createCompleteCommand({ tasks, calendarOps }),
);
opComposer.command(Command.EDIT, (ctx) => editCommand(ctx, enterEditScene));
opComposer.command(Command.REMOVE, createRemoveCommand({ tasks, calendarOps }));
opComposer.command(
  Command.CLEARCOMPLETED,
  createClearCompletedCommand({ tasks }),
);
opComposer.command(Command.SETTIMEZONE, setTimezoneCommand);
opComposer.command(Command.MYTIMEZONE, myTimezoneCommand);
opComposer.command(Command.TODAY, createTodayCommand({ tasks }));
opComposer.command(Command.SORT, createSortCommand({ tasks }));
opComposer.command(Command.SEARCH, createSearchCommand({ tasks }));
opComposer.command(Command.UNDO, createUndoCommand({ tasks, undo }));

// Actions registered on opComposer (behind allowlist)
registerSortAction(opComposer, { tasks });
registerCalendarAction(opComposer, {
  tasks,
  calendarOps,
  calendarProviders,
});
registerTaskPickerAction(opComposer, {
  tasks,
  calendarOps,
  enterEditScene,
});

opComposer.callbackQuery(/^tz_(.+)$/, async (ctx) => {
  const value = ctx.match[1];
  await ctx.answerCallbackQuery();
  if (value === 'cancel') {
    await ctx.editMessageText('❌ Timezone selection cancelled.');
    return;
  }
  await ctx.editMessageText(`Setting timezone to ${value}...`);
  await applyTimezone(ctx, value);
});

bot.use(infoComposer, opComposer);

bot.on('message:text', (ctx) => {
  ctx.reply(START_WORDING, { parse_mode: 'MarkdownV2' }).catch((error) => {
    logger.errorWithContext({
      userId: ctx.from?.id,
      op: 'BOT_REPLY',
      error,
    });
  });
});

logger.debugWithContext({ message: START_WORDING });

export default bot;
