import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatChangelogMessage, latestChangelogSection } from './changelog.js';

const BRACKETED = `# Changelog

## [1.18.2](https://github.com/o/r/compare/v1.18.1...v1.18.2) (2026-12-03)


### Bug Fixes

* load rrule the way Node exposes it ([#97](https://github.com/o/r/issues/97)) ([f6bfe19](https://github.com/o/r/commit/f6bfe19))

## [1.18.1](https://github.com/o/r/compare/v1.18.0...v1.18.1) (2026-12-03)


### Bug Fixes

* load the oss modules from dist ([acb847d](https://github.com/o/r/commit/acb847d))

## 1.0.0 (2026-04-02)


### Features

* the first release ([41c4162](https://github.com/o/r/commit/41c4162))
`;

describe('latestChangelogSection', () => {
  it('takes the top release even when its heading has a bracketed version', () => {
    const section = latestChangelogSection(BRACKETED);

    expect(section.startsWith('## [1.18.2]')).toBe(true);
    expect(section).not.toContain('## [1.18.1]');
    expect(section).not.toContain('the first release');
  });

  it('takes the top release when its heading has a plain version', () => {
    const section = latestChangelogSection(
      '# Changelog\n\n## 1.8.0 (2026-04-03)\n\n* add a thing\n\n## 1.7.0 (2026-04-02)\n\n* older\n',
    );

    expect(section).toBe('## 1.8.0 (2026-04-03)\n\n* add a thing');
  });

  it('says there is no changelog when no release heading exists', () => {
    expect(latestChangelogSection('# Changelog\n')).toBe(
      'No changelog available.',
    );
  });

  // packages/oss is mirrored as a standalone repo, so this reads only its own
  // CHANGELOG.md. The pro CHANGELOG.md is checked in a pro test.
  it('takes the first release heading of the real CHANGELOG.md', () => {
    const path = join(import.meta.dir, '..', '..', 'CHANGELOG.md');
    const raw = readFileSync(path, 'utf8');
    const firstHeading = raw.split('\n').find((l) => l.startsWith('## '));

    expect(latestChangelogSection(raw).split('\n')[0]).toBe(
      firstHeading as string,
    );
  });
});

describe('formatChangelogMessage', () => {
  it('shows the version of a bracketed heading, not the link markup', () => {
    const message = formatChangelogMessage(latestChangelogSection(BRACKETED));

    expect(message.split('\n')[0]).toBe("🆕 *What's New — v1\\.18\\.2*");
  });

  it('shows the version of a plain heading', () => {
    const message = formatChangelogMessage('## 1.8.0 (2026-04-03)\n\n* a');

    expect(message.split('\n')[0]).toBe("🆕 *What's New — v1\\.8\\.0*");
  });

  it('drops the commit and issue links from each item', () => {
    const message = formatChangelogMessage(latestChangelogSection(BRACKETED));

    expect(message).toContain('• load rrule the way Node exposes it');
    expect(message).not.toContain('f6bfe19');
    expect(message).not.toContain('97');
  });

  it('shows at most 15 items', () => {
    const items = Array.from({ length: 20 }, (_, i) => `* item ${i}`).join(
      '\n',
    );
    const message = formatChangelogMessage(`## 2.0.0 (2026-01-01)\n\n${items}`);

    expect(message.split('\n').filter((l) => l.startsWith('•'))).toHaveLength(
      15,
    );
  });

  it('uses "unknown" when the section has no version heading', () => {
    expect(formatChangelogMessage('No changelog available.')).toContain(
      'vunknown',
    );
  });
});
