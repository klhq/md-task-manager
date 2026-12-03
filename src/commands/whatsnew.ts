import { formatChangelogMessage } from '../core/changelog.js';
import { LATEST_CHANGELOG } from '../generated/changelog.js';
import type { BotContext } from '../middlewares/session.js';
import { logAndReplyError } from '../utils/index.js';

export const whatsnewCommand = async (ctx: BotContext) => {
  try {
    const message = formatChangelogMessage(LATEST_CHANGELOG);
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
