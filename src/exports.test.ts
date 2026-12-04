import { describe, expect, it } from 'bun:test';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import pkg from '../package.json' with { type: 'json' };

const ROOT = join(import.meta.dir, '..');
type Entry = string | null | { types: string; bun: string; default: string };
const exportsMap = (pkg as { exports?: Record<string, Entry> }).exports;

// The file tsc and Bun read: the entry itself, or its "types" condition.
const sourceOf = (entry: string | { types: string }): string =>
  typeof entry === 'string' ? entry : entry.types;

describe('package exports', () => {
  it('declares an exports map', () => {
    expect(exportsMap).toBeDefined();
  });

  it('points every entry at source that exists', () => {
    const missing = Object.entries(exportsMap ?? {})
      .filter((entry): entry is [string, Exclude<Entry, null>] => {
        return entry[1] !== null;
      })
      .map(([key, entry]) => [key, sourceOf(entry)] as const)
      .filter(([, target]) => {
        if (!target.includes('*')) return !existsSync(join(ROOT, target));
        const dir = join(ROOT, dirname(target));
        return !existsSync(dir) || readdirSync(dir).length === 0;
      })
      .map(([key]) => key);

    expect(missing).toEqual([]);
  });

  // Vercel runs the function on Node. Node follows "default", so it has to
  // name the compiled dist/ file. Bun and tsc read the .ts source through
  // "bun" and "types". A "default" that names a .ts file passes every test
  // here and fails on Vercel with ERR_MODULE_NOT_FOUND.
  it('serves Node from the compiled dist and Bun and tsc from the source', () => {
    const wrong = Object.entries(exportsMap ?? {})
      .filter(
        (
          entry,
        ): entry is [string, { types: string; bun: string; default: string }] =>
          typeof entry[1] === 'object' && entry[1] !== null,
      )
      .filter(([, entry]) => {
        const compiled = entry.types
          .replace('./src/', './dist/')
          .replace(/\.ts$/, '.js');
        return (
          !entry.types.endsWith('.ts') ||
          entry.bun !== entry.types ||
          entry.default !== compiled
        );
      })
      .map(([key]) => key);

    expect(wrong).toEqual([]);
  });

  it('keeps plain source entries to test helpers, which Node never loads', () => {
    const plain = Object.entries(exportsMap ?? {})
      .filter(([, entry]) => typeof entry === 'string')
      .map(([key]) => key);

    expect(plain).toEqual(['./testUtils/*']);
  });

  it('exposes only the shared layers, not the app entry points', () => {
    const allowed = [
      './core/',
      './commands/',
      './actions/',
      './scenes/',
      './clients/',
      './services/',
      './views/',
      './utils/',
      './routes/',
      './middlewares/',
      './testUtils/',
    ];
    const unexpected = Object.keys(exportsMap ?? {}).filter(
      (key) => !allowed.some((prefix) => key.startsWith(prefix)),
    );

    expect(unexpected).toEqual([]);
  });

  it('keeps test files out of every wildcard entry', () => {
    const map = exportsMap ?? {};
    const wildcards = Object.keys(map).filter(
      (key) => key.endsWith('/*') && map[key] !== null,
    );
    const notExcluded = wildcards.filter((key) => {
      const testKey = `${key}.test`;
      return !(testKey in map) || map[testKey] !== null;
    });

    expect(wildcards.length).toBeGreaterThan(0);
    expect(notExcluded).toEqual([]);
  });
});
