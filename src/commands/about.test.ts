import { describe, expect, it } from 'bun:test';
import { createFakeCtx } from '../testUtils/fakes.js';
import { type AboutText, createAboutCommand } from './about.js';

const REPO_URL = 'https://github.com/klhq/md-task-manager';
const VERSION = '1.18.5';
const ESCAPED_VERSION = '1\\.18\\.5';

const OSS_ABOUT_TEXT = `🤖 *Markdown Task Manager Bot*

*Version:* ${ESCAPED_VERSION}

A smart Telegram bot that manages your tasks using AI\\. It parses natural language to extract task details, syncs with Google Calendar, and stores tasks in GitHub Markdown, Notion, or Google Sheets\\.

*Repository:* [github\\.com/klhq/md\\-task\\-manager](${REPO_URL})

*Features:*
• AI\\-powered task parsing \\(Gemini, OpenAI, Anthropic\\)
• Google Calendar sync with overlap warnings
• Flexible storage: GitHub Markdown, Notion, or Google Sheets
• Timezone\\-aware scheduling
• Natural language processing

*Commands:* Use /start to see available commands

*Report Issues:* [GitHub Issues](${REPO_URL}/issues)
*Contribute:* [Pull Requests Welcome](${REPO_URL}/pulls)`;

const about = createAboutCommand({ version: VERSION });

describe('createAboutCommand', () => {
  it('replies with the oss about text as MarkdownV2 by default', async () => {
    const fake = createFakeCtx({ text: '/about' });

    await about(fake.ctx as never);

    expect(fake.replies).toEqual([
      { text: OSS_ABOUT_TEXT, options: { parse_mode: 'MarkdownV2' } },
    ]);
  });

  it('escapes the dots of the version it is given', async () => {
    const fake = createFakeCtx({ text: '/about' });

    await createAboutCommand({ version: '2.0.10' })(fake.ctx as never);

    expect(fake.replies[0].text).toContain('*Version:* 2\\.0\\.10\n');
  });

  const custom: AboutText = {
    description: 'A bot for many people\\.',
    features: ['One thing', 'Another thing'],
    commandsHint: 'Use /start',
    contribute: false,
  };

  it('words the description, the features and the hint as the bot says, with no contribute line', async () => {
    const fake = createFakeCtx({ text: '/about' });

    await createAboutCommand({ version: VERSION, about: custom })(
      fake.ctx as never,
    );

    expect(fake.replies[0].text).toBe(`🤖 *Markdown Task Manager Bot*

*Version:* ${ESCAPED_VERSION}

A bot for many people\\.

*Repository:* [github\\.com/klhq/md\\-task\\-manager](${REPO_URL})

*Features:*
• One thing
• Another thing

*Commands:* Use /start

*Report Issues:* [GitHub Issues](${REPO_URL}/issues)`);
  });

  it('replies with an error message when the text cannot be sent', async () => {
    const fake = createFakeCtx({
      text: '/about',
      failReplyWhen: (_text, options) => options?.parse_mode === 'MarkdownV2',
    });

    await about(fake.ctx as never);

    expect(fake.replies.map((r) => r.text)).toEqual([
      '❌ Error showing bot information.',
    ]);
  });
});
