import { describe, expect, it } from 'bun:test';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import pkg from '../package.json';

const ROOT = join(import.meta.dir, '..');
const exportsMap = (pkg as { exports?: Record<string, string | null> }).exports;

describe('package exports', () => {
  it('declares an exports map', () => {
    expect(exportsMap).toBeDefined();
  });

  it('points every entry at source that exists', () => {
    const missing = Object.entries(exportsMap ?? {})
      .filter((entry): entry is [string, string] => entry[1] !== null)
      .filter(([, target]) => {
        if (!target.includes('*')) return !existsSync(join(ROOT, target));
        const dir = join(ROOT, dirname(target));
        return !existsSync(dir) || readdirSync(dir).length === 0;
      })
      .map(([key]) => key);

    expect(missing).toEqual([]);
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
      './routes/',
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
