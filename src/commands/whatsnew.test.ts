import { describe, expect, it } from 'bun:test';
import { formatChangelogMessage } from '../core/changelog.js';
import { createFakeCtx } from '../testUtils/fakes.js';
import { createWhatsnewCommand } from './whatsnew.js';

const CHANGELOG = `## [2.3.4](https://example.test/compare/v2.3.3...v2.3.4) (2026-01-02)

### Features

* add a thing ([#1](https://example.test/pull/1))
`;

describe('createWhatsnewCommand', () => {
  it('replies with the changelog it is given as MarkdownV2', async () => {
    const fake = createFakeCtx({ text: '/whatsnew' });

    await createWhatsnewCommand({ latestChangelog: CHANGELOG })(
      fake.ctx as never,
    );

    expect(fake.replies).toEqual([
      {
        text: formatChangelogMessage(CHANGELOG),
        options: { parse_mode: 'MarkdownV2' },
      },
    ]);
    expect(fake.replies[0].text).toContain('add a thing');
  });

  it('replies with an error message when the text cannot be sent', async () => {
    const fake = createFakeCtx({
      text: '/whatsnew',
      failReplyWhen: (_text, options) => options?.parse_mode === 'MarkdownV2',
    });

    await createWhatsnewCommand({ latestChangelog: CHANGELOG })(
      fake.ctx as never,
    );

    expect(fake.replies.map((r) => r.text)).toEqual([
      '❌ Error showing changelog.',
    ]);
  });
});
