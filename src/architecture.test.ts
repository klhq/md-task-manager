import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(import.meta.dir);

const listSourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listSourceFiles(path);
    return path.endsWith('.ts') && !path.endsWith('.test.ts') ? [path] : [];
  });

describe('architecture', () => {
  it('only the services layer imports queryTasks or saveTasks directly', () => {
    const offenders = listSourceFiles(SRC)
      .filter((file) => !relative(SRC, file).startsWith('services/'))
      .filter((file) =>
        /from\s+['"][^'"]*services\/(queryTasks|saveTasks)(\.js)?['"]/.test(
          readFileSync(file, 'utf8'),
        ),
      )
      .map((file) => relative(SRC, file));

    expect(offenders).toEqual([]);
  });
});
