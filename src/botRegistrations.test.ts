import { beforeAll, describe, expect, it } from 'bun:test';
import {
  type RegistrationSummary,
  recordRegistrations,
  summarizeRegistrations,
} from './testUtils/recordRegistrations.js';

process.env.TELEGRAM_BOT_TOKEN ??= '123456:test-token-for-the-suite';

// The module runs once for this file, so the bot is loaded once and every test
// reads the same recording.
let summary: RegistrationSummary;

beforeAll(async () => {
  let bot: unknown;
  let opComposer: unknown;
  const events = await recordRegistrations(async () => {
    // A variable, so that tsc does not look for a file with the query in its name.
    const path = './bot.js?registrations';
    const mod = (await import(path)) as typeof import('./bot.js');
    bot = mod.default;
    opComposer = mod.opComposer;
  });
  summary = summarizeRegistrations(events, bot, opComposer);
});

describe('what the oss bot registers', () => {
  it('has the commands of the bot and no other', () => {
    const { commands } = summary;

    expect(commands).toEqual(
      [
        'about',
        'add',
        'clearcompleted',
        'complete',
        'edit',
        'list',
        'mytimezone',
        'remove',
        'search',
        'settimezone',
        'sort',
        'today',
        'undo',
        'whatsnew',
      ].sort(),
    );
  });

  it('has the callback queries of the shared actions and the timezone picker', () => {
    const { callbacks } = summary;

    expect(callbacks).toEqual(
      [
        '/^pick_(complete|remove|edit)_(u_\\d+|c_\\d+|page_\\d+|cancel)$/',
        '/^sort_(.+)$/',
        '/^tz_(.+)$/',
        'cal_yes|cal_no',
      ].sort(),
    );
  });

  it('answers any other text with the start message', async () => {
    expect(summary.botHandlers).toEqual(['message:text']);
  });

  it('mounts the scenes and the allowlist before the commands, then the two composers on the bot', () => {
    const { mounts } = summary;

    expect(mounts).toEqual([
      'composer',
      'composer',
      'allowlist',
      'command:add',
      'composer',
      'composer',
    ]);
  });
});

describe('recordRegistrations', () => {
  it('puts the methods of Composer back, also when the load throws', async () => {
    const { Composer } = await import('grammy');
    const before = Composer.prototype.command;

    await recordRegistrations(async () => {
      throw new Error('boom');
    }).catch(() => {});

    expect(Composer.prototype.command).toBe(before);
  });
});
