import type { Context, Next } from 'hono';
import { AppError } from '../core/error.js';
import logger from '../core/logger.js';
import { verifySignature } from '../utils/security.js';

export interface VerifyGithubWebhookOptions {
  /** The events this bot handles. A signed request of any other is refused. */
  events: readonly string[];
  /** The secret of the webhook. Read on every request. Defaults to the env. */
  secret?: () => string | undefined;
}

/**
 * Lets a request through only when GitHub signed it and the event is one the
 * bot handles. The parsed body and the event are left on the context, as
 * `parsedBody` and `githubEvent`, for the route.
 */
export const createVerifyGithubWebhook = ({
  events,
  secret = () => process.env.GITHUB_WEBHOOK_SECRET,
}: VerifyGithubWebhookOptions) => {
  const accepted = new Set(events);

  return async (c: Context, next: Next) => {
    const rawBody = await c.req.text();
    const signature = c.req.header('x-hub-signature-256');

    if (!verifySignature(rawBody, signature, secret(), 'sha256')) {
      logger.warnWithContext({
        op: 'GITHUB_WEBHOOK',
        message: 'Invalid webhook signature',
      });
      throw new AppError('Invalid signature', 401);
    }

    const event = c.req.header('x-github-event');
    if (!event || !accepted.has(event)) {
      throw new AppError(`Unsupported event type: ${event}`, 400);
    }

    c.set('parsedBody', JSON.parse(rawBody));
    c.set('githubEvent', event);
    await next();
  };
};
