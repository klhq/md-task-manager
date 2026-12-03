import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// On Vercel the function can end as soon as the handler returns, so an error
// reply that is not waited for may never be sent and the user sees nothing.
// This reads the source and fails on any call to logAndReplyError that is not
// awaited, which a new command would otherwise add without a test noticing.

const SRC = import.meta.dir;

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return name === 'generated' || name === 'testUtils'
        ? []
        : sourceFiles(path);
    }
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [path] : [];
  });

const CALL = /(await\s+)?logAndReplyError\(/g;

describe('logAndReplyError call sites', () => {
  it('awaits every call', () => {
    const calls: string[] = [];
    const notAwaited: string[] = [];

    for (const file of sourceFiles(SRC)) {
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(CALL)) {
        const line = text.slice(0, match.index).split('\n').length;
        const where = `${file.slice(SRC.length + 1)}:${line}`;
        calls.push(where);
        if (!match[1]) notAwaited.push(where);
      }
    }

    expect(calls.length).toBeGreaterThan(5);
    expect(notAwaited).toEqual([]);
  });
});
