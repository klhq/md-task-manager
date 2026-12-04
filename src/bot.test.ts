import { describe, expect, it } from 'bun:test';
import type { Update } from 'grammy/types';
import { formatChangelogMessage } from './core/changelog.js';
import { LATEST_CHANGELOG } from './generated/changelog.js';

process.env.TELEGRAM_BOT_TOKEN ??= '123456:test-token-for-the-suite';
const { default: bot } = await import('./bot.js');

const sent: Array<{ method: string; payload: Record<string, unknown> }> = [];
bot.api.config.use(async (_prev, method, payload) => {
  if (method === 'getMe') {
    return {
      ok: true,
      result: {
        id: 123456,
        is_bot: true,
        first_name: 'Test',
        username: 'test_bot',
      },
    } as never;
  }
  sent.push({ method, payload: payload as Record<string, unknown> });
  return {
    ok: true,
    result: { message_id: 1, date: 1, chat: { id: 5, type: 'private' } },
  } as never;
});

/** A command as Telegram sends it, with its bot_command entity. */
const commandUpdate = (text: string): Update => ({
  update_id: 1,
  message: {
    message_id: 1,
    date: 1,
    chat: { id: 5, type: 'private', first_name: 'Test' },
    from: { id: 5, is_bot: false, first_name: 'Test' },
    text,
    entities: [
      { type: 'bot_command', offset: 0, length: text.split(' ')[0].length },
    ],
  },
});

// The oss bot has no botInfo of its own, so it asks Telegram who it is first.
await bot.init();

describe('oss bot', () => {
  it('answers /about and /whatsnew through the info composer, each with its own text', async () => {
    sent.length = 0;

    await bot.handleUpdate(commandUpdate('/about'));
    await bot.handleUpdate(commandUpdate('/whatsnew'));

    const texts = sent.map((s) => String(s.payload.text));
    expect(texts).toHaveLength(2);
    expect(texts[0]).toContain('*Version:*');
    expect(texts[1]).toBe(formatChangelogMessage(LATEST_CHANGELOG));
  });
});
