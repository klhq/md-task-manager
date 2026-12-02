import type { Bot } from 'grammy';
import type { Context } from 'hono';
import type { BotContext } from '../middlewares/session.js';
import type { CalendarOpsStore } from '../services/calendarOpsStore.js';
import { handleGitHubWebhook } from '../services/githubWebhookHandler.js';

export const githubWebhookHandler = async (
  c: Context,
  bot: Bot<BotContext>,
  calendarOps: CalendarOpsStore,
) => {
  const body = c.get('parsedBody');
  await handleGitHubWebhook(body, bot, calendarOps);
  return c.json({ success: true }, 200);
};
