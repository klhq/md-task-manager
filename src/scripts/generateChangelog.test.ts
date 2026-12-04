import { afterEach, describe, expect, it } from 'bun:test';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SRC = join(import.meta.dir, '..');
const CHANGELOG = `# Changelog

## [2.3.4](https://example.test/compare/v2.3.3...v2.3.4) (2026-01-02)

### Features

* add a thing ([#1](https://example.test/pull/1))

## [2.3.3](https://example.test/compare/v2.3.2...v2.3.3) (2026-01-01)

### Bug Fixes

* fix an older thing
`;

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
});

/** A package with a CHANGELOG.md, a package.json and no generated file. */
const makePackage = (version = '2.3.4') => {
  const root = mkdtempSync(join(tmpdir(), 'changelog-'));
  dirs.push(root);
  writeFileSync(join(root, 'CHANGELOG.md'), CHANGELOG);
  writeFileSync(join(root, 'package.json'), JSON.stringify({ version }));
  return root;
};

const run = (script: string, args: string[] = [], cwd?: string) => {
  const out = Bun.spawnSync(['bun', script, ...args], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return {
    ok: out.exitCode === 0,
    stdout: out.stdout.toString(),
    stderr: out.stderr.toString(),
  };
};

const generated = (root: string) =>
  readFileSync(join(root, 'src/generated/changelog.ts'), 'utf-8');

describe('generateChangelog', () => {
  it('writes the version and the latest release of the package it lives in', () => {
    // The script finds its package from its own location, so a copy of it sits
    // in a package of its own.
    const root = makePackage();
    mkdirSync(join(root, 'src/scripts'), { recursive: true });
    cpSync(
      join(SRC, 'scripts/generateChangelog.ts'),
      join(root, 'src/scripts/generateChangelog.ts'),
    );
    mkdirSync(join(root, 'src/core'), { recursive: true });
    cpSync(join(SRC, 'core/changelog.ts'), join(root, 'src/core/changelog.ts'));

    const result = run(join(root, 'src/scripts/generateChangelog.ts'));

    expect(result.ok).toBe(true);
    const text = generated(root);
    expect(text).toContain('export const VERSION = "2.3.4";');
    expect(text).toContain('export const LATEST_CHANGELOG = "## [2.3.4]');
    expect(text).toContain('add a thing');
    expect(text).not.toContain('fix an older thing');
  });

  it('writes into the package it is given, from a script of another package', () => {
    const root = makePackage('7.8.9');

    const result = run(join(SRC, 'scripts/generateChangelog.ts'), [root]);

    expect(result.ok).toBe(true);
    expect(result.stdout).toContain(join(root, 'src/generated/changelog.ts'));
    const text = generated(root);
    expect(text).toContain('export const VERSION = "7.8.9";');
    expect(text).toContain('add a thing');
  });

  it('takes a relative package root from the directory it is run in', () => {
    const root = makePackage('7.8.9');

    const result = run(join(SRC, 'scripts/generateChangelog.ts'), ['.'], root);

    expect(result.ok).toBe(true);
    expect(generated(root)).toContain('export const VERSION = "7.8.9";');
  });
});
