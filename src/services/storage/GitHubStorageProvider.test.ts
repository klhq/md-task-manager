import { describe, expect, it, spyOn } from 'bun:test';

import logger from '../../core/logger.js';
import type { Task } from '../../core/types.js';
import {
  createFakeGitHub,
  DEFAULT_TARGET,
} from '../../testUtils/fakeGitHub.js';
import { GitHubTaskStore } from './GitHubStorageProvider.js';
import type { MetadataStore } from './metadataStore.js';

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
    const provider = new GitHubTaskStore(github.access());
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
    const provider = new GitHubTaskStore(github.access());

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
    const provider = new GitHubTaskStore(github.access());

    await expect(provider.queryTasks()).rejects.toThrow('HTTP 500');
    expect(github.files.size).toBe(0);
  });
});

describe('saveTasks', () => {
  it('writes the tasks with a commit message that names the time', async () => {
    const github = createFakeGitHub();
    const provider = new GitHubTaskStore(github.access());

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
    const provider = new GitHubTaskStore(github.access());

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
    const provider = new GitHubTaskStore(github.access());

    await expect(
      provider.saveTasks({ uncompleted: [], completed: [] }, {}),
    ).rejects.toThrow('timezone');
    expect(github.requests).toEqual([]);
  });

  it('refuses an invalid task and writes nothing', async () => {
    const github = createFakeGitHub();
    const provider = new GitHubTaskStore(github.access());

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
      const provider = new GitHubTaskStore();

      await expect(provider.queryTasks()).rejects.toThrow(
        'FILE_PATH is not configured',
      );
    } finally {
      if (saved !== undefined) process.env.FILE_PATH = saved;
    }
  });
});

/** A MetadataStore that records the calls it gets. */
const recordingMetadata = (failSet = false) => {
  const calls: string[] = [];
  const saved: Record<string, unknown>[] = [];
  const store: MetadataStore = {
    get: async () => {
      calls.push('get');
      return { timezone: 'Asia/Taipei' };
    },
    set: async (metadata) => {
      calls.push('set');
      if (failSet) throw new Error('db down');
      saved.push({ ...metadata });
    },
    init: async () => {
      calls.push('init');
    },
  };
  return { store, calls, saved };
};

describe('with a MetadataStore', () => {
  it('copies the stamped metadata to it after the file is written', async () => {
    const github = createFakeGitHub();
    const { store, calls, saved } = recordingMetadata();
    const provider = new GitHubTaskStore(github.access(), { metadata: store });

    await provider.saveTasks(
      { uncompleted: [task({ tags: ['zeta', 'alpha'] })], completed: [] },
      { timezone: 'Asia/Taipei' },
    );

    expect(github.files.get(PATH)?.text).toContain('Write report');
    expect(calls).toEqual(['set']);
    expect(saved[0].timezone).toBe('Asia/Taipei');
    expect(saved[0].tags).toEqual(['alpha', 'zeta']);
    expect(Number.isNaN(Date.parse(String(saved[0].last_synced)))).toBe(false);
  });

  it('does not copy anything for a refused save or a failed write', async () => {
    const { store, calls } = recordingMetadata();

    const refused = createFakeGitHub();
    await expect(
      new GitHubTaskStore(refused.access(), { metadata: store }).saveTasks(
        { uncompleted: [task({ date: 'bad' })], completed: [] },
        { timezone: 'UTC' },
      ),
    ).rejects.toThrow('Cannot save tasks');
    expect(refused.requests).toEqual([]);

    const failed = createFakeGitHub();
    failed.failNext('PUT', 500, 5);
    await expect(
      new GitHubTaskStore(failed.access(), { metadata: store }).saveTasks(
        { uncompleted: [task()], completed: [] },
        { timezone: 'UTC' },
      ),
    ).rejects.toThrow();

    expect(calls).toEqual([]);
  });

  it('logs a failed copy as a warning with the user, and the save still succeeds', async () => {
    const github = createFakeGitHub();
    const { store } = recordingMetadata(true);
    const warnings: Record<string, unknown>[] = [];
    const spy = spyOn(logger, 'warnWithContext').mockImplementation((p) => {
      warnings.push(p as Record<string, unknown>);
    });

    try {
      const saved = await new GitHubTaskStore(github.access(), {
        metadata: store,
        userId: 31,
      }).saveTasks(
        { uncompleted: [task()], completed: [] },
        { timezone: 'UTC' },
      );

      expect(saved).toBe(true);
      expect(github.files.get(PATH)?.text).toContain('Write report');
      expect(warnings).toContainEqual(
        expect.objectContaining({ op: 'GITHUB_METADATA_COPY', userId: 31 }),
      );
    } finally {
      spy.mockRestore();
    }
  });

  it('keeps nothing by default, and says nothing about it', async () => {
    const warnings: unknown[] = [];
    const spy = spyOn(logger, 'warnWithContext').mockImplementation((p) => {
      warnings.push(p);
    });

    try {
      await new GitHubTaskStore(createFakeGitHub().access()).saveTasks(
        { uncompleted: [task()], completed: [] },
        { timezone: 'UTC' },
      );
    } finally {
      spy.mockRestore();
    }

    expect(warnings).toEqual([]);
  });

  it('never touches it on a read, not even when the file has to be created', async () => {
    const github = createFakeGitHub();
    const { store, calls } = recordingMetadata();
    const provider = new GitHubTaskStore(github.access(), { metadata: store });

    await provider.queryTasks();
    await provider.queryTasks();

    expect(calls).toEqual([]);
  });

  it('names the user in the init log lines when given, and not otherwise', async () => {
    const lines: string[] = [];
    const spy = spyOn(logger, 'infoWithContext').mockImplementation((p) => {
      lines.push(JSON.stringify(p));
    });

    try {
      await new GitHubTaskStore(createFakeGitHub().access(), {
        userId: 31,
      }).initTasks();
      await new GitHubTaskStore(createFakeGitHub().access()).initTasks();
    } finally {
      spy.mockRestore();
    }

    const init = lines.filter((l) => l.includes('INIT_TASKS_FILE'));
    expect(init).toHaveLength(2);
    expect(init[0]).toContain('"userId":31');
    expect(init[1]).not.toContain('userId');
  });
});
