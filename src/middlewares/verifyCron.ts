import type { Context, Next } from 'hono';
import { AppError } from '../core/error.js';
import { verifyBearerToken } from '../utils/security.js';

export interface VerifyCronOptions {
  /** The secret of the cron job. Read on every request. Defaults to the env. */
  secret?: () => string | undefined;
}

/** Lets a request through only when it carries the cron secret as a bearer token. */
export const createVerifyCron =
  ({ secret = () => process.env.CRON_SECRET }: VerifyCronOptions = {}) =>
  async (c: Context, next: Next) => {
    if (!verifyBearerToken(c.req.header('authorization'), secret())) {
      throw new AppError('Unauthorized', 401);
    }
    await next();
  };
