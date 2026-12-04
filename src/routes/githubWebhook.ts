import type { Bot } from 'grammy';
import type { Context } from 'hono';
import type { GitHubPushPayload } from '../core/types.js';
import type { BotContext } from '../middlewares/session.js';

export const githubWebhookHandler = async (
  c: Context,
  bot: Bot<BotContext>,
  processPush: (
    payload: GitHubPushPayload,
    bot: Bot<BotContext>,
  ) => Promise<void>,
) => {
  const body = c.get('parsedBody') as GitHubPushPayload;
  await processPush(body, bot);
  return c.json({ success: true }, 200);
};
