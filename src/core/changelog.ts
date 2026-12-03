const NO_CHANGELOG = 'No changelog available.';

/**
 * A release heading is `## 1.8.0 (date)` in old entries and
 * `## [1.18.2](compare-url) (date)` in the ones release-please writes now.
 * Matching only the first form skips every new release and lands on an old one.
 */
const RELEASE_HEADING = /^## \[?\d/m;

/** The top release of a CHANGELOG.md, from its heading to the next one. */
export const latestChangelogSection = (raw: string): string => {
  const sections = raw.split(new RegExp(`(?=${RELEASE_HEADING.source})`, 'm'));
  return sections.find((s) => RELEASE_HEADING.test(s))?.trim() ?? NO_CHANGELOG;
};

const MAX_ITEMS = 15;

/**
 * Telegram MarkdownV2 text for a changelog section: the version from its
 * heading and a bullet list of its items, without the commit and issue links.
 */
export const formatChangelogMessage = (section: string): string => {
  const lines = section.split('\n');

  const versionMatch = /^## \[?([^\s\]]+)/.exec(lines[0] ?? '');
  const version = versionMatch?.[1] ?? 'unknown';

  const items = lines
    .filter((l) => l.startsWith('* '))
    .map((l) =>
      l.replace(/(\s*\(\[[^\]]+\]\([^)]+\)\))+\s*$/, '').replace(/^\* /, ''),
    )
    .slice(0, MAX_ITEMS);

  const escaped = (s: string) => s.replace(/[_*[\]()~`>#+\-=|{}.!]/g, '\\$&');

  const header = `🆕 *What's New — v${escaped(version)}*`;
  const body = items.map((item) => `• ${escaped(item)}`).join('\n');

  return `${header}\n\n${body}`;
};
