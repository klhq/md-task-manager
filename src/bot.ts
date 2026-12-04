import { autoChatAction } from '@grammyjs/auto-chat-action';
import { Bot, Composer } from 'grammy';
import {
  createInfoComposer,
  createTaskCommands,
} from './commands/registerTaskCommands.js';
import {
  aboutCommand,
  calendarOps,
  calendarProviders,
  tasks,
  undo,
  whatsnewCommand,
} from './container.js';
import { IS_PROD } from './core/config.js';
import logger from './core/logger.js';
import { allowlist } from './middlewares/allowlist.js';
import { type BotContext, sessionMiddleware } from './middlewares/session.js';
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

const infoComposer = createInfoComposer({
  about: aboutCommand,
  whatsnew: whatsnewCommand,
});

const taskCommands = createTaskCommands({
  tasks,
  calendarOps,
  calendarProviders,
  undo,
});

export const opComposer = new Composer<BotContext>();

// Scene composers must be mounted before commands for session isolation
opComposer.use(...taskCommands.sceneComposers);
opComposer.use(allowlist);

taskCommands.register(opComposer);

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
