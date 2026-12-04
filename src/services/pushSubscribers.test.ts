import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { createPushWorld } from '../testUtils/pushWorld.js';
import { createEnvPushSubscribers } from './pushSubscribers.js';

describe('createEnvPushSubscribers', () => {
  const saved = {
    filePath: process.env.FILE_PATH,
    apiKey: process.env.PROVIDER_API_KEY,
  };

  beforeEach(() => {
    process.env.FILE_PATH =
      'https://github.com/octo/notes/blob/main/docs/task-table.md';
    process.env.PROVIDER_API_KEY = 'test-key';
  });

  afterEach(() => {
    for (const [key, value] of [
      ['FILE_PATH', saved.filePath],
      ['PROVIDER_API_KEY', saved.apiKey],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const payload = createPushWorld().payload([]);

  it('watches the file of FILE_PATH for the first allowed user', async () => {
    const subscribers = createEnvPushSubscribers([1001, 1002]);

    const subscriptions = await subscribers(payload);

    expect(subscriptions).toHaveLength(1);
    expect(subscriptions[0].userIds).toEqual([1001]);
    expect(subscriptions[0].access.target).toEqual({
      owner: 'octo',
      repo: 'notes',
      filePath: 'docs/task-table.md',
      branch: 'main',
    });
  });

  it('watches nothing when nobody is allowed', async () => {
    const subscribers = createEnvPushSubscribers([]);

    expect(await subscribers(payload)).toEqual([]);
  });

  it('answers the same for a push to any repository, as the oss bot always has', async () => {
    const subscribers = createEnvPushSubscribers([1001]);
    const other = {
      ...payload,
      repository: { ...payload.repository, full_name: 'someone/else' },
    };

    const subscriptions = await subscribers(other);

    expect(subscriptions[0].access.target.repo).toBe('notes');
  });

  it('fails when FILE_PATH is not configured and somebody is allowed', async () => {
    delete process.env.FILE_PATH;
    const subscribers = createEnvPushSubscribers([1001]);

    await expect(subscribers(payload)).rejects.toThrow(
      'FILE_PATH is not configured',
    );
  });
});
