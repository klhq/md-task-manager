import { describe, expect, it } from 'bun:test';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import pkg from '../package.json';

const ROOT = join(import.meta.dir, '..');
const exportsMap = (pkg as { exports?: Record<string, string> }).exports;

describe('package exports', () => {
  it('declares an exports map', () => {
    expect(exportsMap).toBeDefined();
  });

  it('points every entry at source that exists', () => {
    const missing = Object.entries(exportsMap ?? {})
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
      './testUtils/',
    ];
    const unexpected = Object.keys(exportsMap ?? {}).filter(
      (key) => !allowed.some((prefix) => key.startsWith(prefix)),
    );

    expect(unexpected).toEqual([]);
  });
});
