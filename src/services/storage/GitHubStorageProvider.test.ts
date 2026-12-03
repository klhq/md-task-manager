import { describe, expect, it } from 'bun:test';

import type { Task } from '../../core/types.js';
import {
  createFakeGitHub,
  DEFAULT_TARGET,
} from '../../testUtils/fakeGitHub.js';
import { GitHubStorageProvider } from './GitHubStorageProvider.js';

const PATH = DEFAULT_TARGET.filePath;

const task = (overrides: Partial<Task> = {}): Task => ({
  name: 'Write report',
  completed: false,
  tags: [],
  ...overrides,
});

describe('queryTasks', () => {
  it('reads the tasks in the file', async () => {
    const github = createFakeGitHub();
    const provider = new GitHubStorageProvider(github.access());
    await provider.saveTasks(
      { uncompleted: [task({ name: 'Already there' })], completed: [] },
      { timezone: 'UTC' },
    );

    const { taskData, metadata } = await provider.queryTasks();

    expect(taskData.uncompleted.map((t) => t.name)).toEqual(['Already there']);
    expect(metadata.timezone).toBe('UTC');
  });

  it('creates the file when it does not exist and returns an empty list', async () => {
    const github = createFakeGitHub();
    const provider = new GitHubStorageProvider(github.access());

    const { taskData, metadata } = await provider.queryTasks();

    expect(taskData).toEqual({ uncompleted: [], completed: [] });
    expect(metadata.timezone).toBe('UTC');
    expect(github.files.get(PATH)?.text).toContain('# Task Table');
    const writes = github.requests.filter((r) => r.route.startsWith('PUT'));
    expect(writes).toHaveLength(1);
    expect(writes[0].params.message).toBe('[bot] init');
  });

  it('does not hide a failure that is not a missing file', async () => {
    const github = createFakeGitHub();
    github.failNext('GET', 500);
    const provider = new GitHubStorageProvider(github.access());

    await expect(provider.queryTasks()).rejects.toThrow('HTTP 500');
    expect(github.files.size).toBe(0);
  });
});

describe('saveTasks', () => {
  it('writes the tasks with a commit message that names the time', async () => {
    const github = createFakeGitHub();
    const provider = new GitHubStorageProvider(github.access());

    const saved = await provider.saveTasks(
      {
        uncompleted: [task({ name: 'Ship it', tags: ['work'] })],
        completed: [],
      },
      { timezone: 'Asia/Taipei' },
    );

    expect(saved).toBe(true);
    expect(github.files.get(PATH)?.text).toContain('Ship it');
    const write = github.requests.find((r) => r.route.startsWith('PUT'));
    expect(write?.params.message).toMatch(
      /^\[bot\] update - \d{4}-\d{2}-\d{2}T[\d:.]+Z$/,
    );
  });

  it('writes the sorted tags of the open tasks and the sync time into the file', async () => {
    const github = createFakeGitHub();
    const provider = new GitHubStorageProvider(github.access());

    await provider.saveTasks(
      {
        uncompleted: [task({ tags: ['zeta', 'alpha'] })],
        completed: [task({ name: 'Done', completed: true, tags: ['hidden'] })],
      },
      { timezone: 'UTC' },
    );
    const { metadata } = await provider.queryTasks();

    expect(metadata.tags).toEqual(['alpha', 'zeta']);
    expect(Number.isNaN(Date.parse(metadata.last_synced as string))).toBe(
      false,
    );
  });

  it('refuses to save without a timezone and writes nothing', async () => {
    const github = createFakeGitHub();
    const provider = new GitHubStorageProvider(github.access());

    await expect(
      provider.saveTasks({ uncompleted: [], completed: [] }, {}),
    ).rejects.toThrow('timezone');
    expect(github.requests).toEqual([]);
  });

  it('refuses an invalid task and writes nothing', async () => {
    const github = createFakeGitHub();
    const provider = new GitHubStorageProvider(github.access());

    await expect(
      provider.saveTasks(
        { uncompleted: [task({ date: 'not-a-date' })], completed: [] },
        { timezone: 'UTC' },
      ),
    ).rejects.toThrow('invalid');
    expect(github.requests).toEqual([]);
  });
});

describe('without an access object', () => {
  it('looks up FILE_PATH when it is first needed, not when it is built', async () => {
    const saved = process.env.FILE_PATH;
    delete process.env.FILE_PATH;
    try {
      const provider = new GitHubStorageProvider();

      await expect(provider.queryTasks()).rejects.toThrow(
        'FILE_PATH is not configured',
      );
    } finally {
      if (saved !== undefined) process.env.FILE_PATH = saved;
    }
  });
});
