import { formatChangelogMessage } from '../core/changelog.js';
import type { BotContext } from '../middlewares/session.js';
import { logAndReplyError } from '../utils/index.js';

export interface WhatsnewOptions {
  /** The latest release section of the changelog of the bot. */
  latestChangelog: string;
}

export const createWhatsnewCommand =
  ({ latestChangelog }: WhatsnewOptions) =>
  async (ctx: BotContext) => {
    try {
      const message = formatChangelogMessage(latestChangelog);
      await ctx.reply(message, { parse_mode: 'MarkdownV2' });
    } catch (error) {
      await logAndReplyError(
        ctx,
        'WHATSNEW',
        error,
        '❌ Error showing changelog.',
      );
    }
  };
