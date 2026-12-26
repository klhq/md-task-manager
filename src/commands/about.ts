import type { BotContext } from '../middlewares/session.js';
import { logAndReplyError } from '../utils/index.js';

const REPO_URL = 'https://github.com/klhq/md-task-manager';

/** The parts of the about text that a bot words for itself. Every string is
 * MarkdownV2 with its special characters already escaped. */
export interface AboutText {
  description: string;
  features: readonly string[];
  commandsHint: string;
  /** Adds the link to the pull requests. */
  contribute: boolean;
}

export const OSS_ABOUT: AboutText = {
  description:
    'A smart Telegram bot that manages your tasks using AI\\. It parses natural language to extract task details, syncs with Google Calendar, and stores tasks in GitHub Markdown, Notion, or Google Sheets\\.',
  features: [
    'AI\\-powered task parsing \\(Gemini, OpenAI, Anthropic\\)',
    'Google Calendar sync with overlap warnings',
    'Flexible storage: GitHub Markdown, Notion, or Google Sheets',
    'Timezone\\-aware scheduling',
    'Natural language processing',
  ],
  commandsHint: 'Use /start to see available commands',
  contribute: true,
};

export interface AboutOptions {
  /** The version of the bot, as it is in package.json. */
  version: string;
  about?: AboutText;
}

export const createAboutCommand = ({
  version,
  about = OSS_ABOUT,
}: AboutOptions) => {
  const escapedVersion = version.replace(/\./g, '\\.');
  const message = [
    '🤖 *Markdown Task Manager Bot*',
    `*Version:* ${escapedVersion}`,
    about.description,
    `*Repository:* [github\\.com/klhq/md\\-task\\-manager](${REPO_URL})`,
    `*Features:*\n${about.features.map((f) => `• ${f}`).join('\n')}`,
    `*Commands:* ${about.commandsHint}`,
    [
      `*Report Issues:* [GitHub Issues](${REPO_URL}/issues)`,
      ...(about.contribute
        ? [`*Contribute:* [Pull Requests Welcome](${REPO_URL}/pulls)`]
        : []),
    ].join('\n'),
  ].join('\n\n');

  return async (ctx: BotContext) => {
    try {
      await ctx.reply(message, { parse_mode: 'MarkdownV2' });
    } catch (error) {
      await logAndReplyError(
        ctx,
        'ABOUT',
        error,
        '❌ Error showing bot information.',
      );
    }
  };
};
