import type { Context } from 'hono';

/** What a bot does with a webhook that the check has let through. */
export type GitHubWebhookEventHandler<Payload, Bot> = (
  payload: Payload,
  event: string,
  bot: Bot,
) => Promise<void>;

/**
 * The route behind `verifyGithubWebhook`: it takes the parsed body and the
 * event that the check left on the context, and gives them to the handler of
 * the bot.
 */
export const githubWebhookHandler = async <Payload, Bot>(
  c: Context,
  bot: Bot,
  handle: GitHubWebhookEventHandler<Payload, Bot>,
) => {
  await handle(c.get('parsedBody') as Payload, c.get('githubEvent'), bot);
  return c.json({ success: true }, 200);
};
