import { afterEach, beforeEach, describe, expect, it } from 'bun:test';

import { getGitHubFileAccess, getGitHubFileInfo } from './github.js';

const originalEnv = { ...process.env };

beforeEach(() => {
  delete process.env.FILE_PATH;
  delete process.env.PROVIDER_API_KEY;
});

afterEach(() => {
  process.env = { ...originalEnv };
});

const failure = async (promise: Promise<unknown>): Promise<Error> => {
  try {
    await promise;
  } catch (error) {
    return error as Error;
  }
  throw new Error('Expected the call to fail');
};

describe('getGitHubFileInfo', () => {
  it('reads the owner, repo, branch and path from the FILE_PATH URL', () => {
    process.env.FILE_PATH =
      'https://github.com/octo/notes/blob/main/tasks/task-table.md';

    expect(getGitHubFileInfo()).toEqual({
      owner: 'octo',
      repo: 'notes',
      branch: 'main',
      filePath: 'tasks/task-table.md',
    });
  });

  it('decodes a file name that is URL encoded', () => {
    process.env.FILE_PATH =
      'https://github.com/octo/notes/blob/main/my%20tasks/table.md';

    expect(getGitHubFileInfo().filePath).toBe('my tasks/table.md');
  });

  it('fails when FILE_PATH is not set', () => {
    expect(() => getGitHubFileInfo()).toThrow('FILE_PATH is not configured');
  });

  it('fails when FILE_PATH is not a GitHub file URL', () => {
    process.env.FILE_PATH = 'octo/notes/tasks.md';

    expect(() => getGitHubFileInfo()).toThrow('FILE_PATH format is invalid');
  });
});

describe('getGitHubFileAccess', () => {
  it('points at the file in FILE_PATH', () => {
    process.env.FILE_PATH =
      'https://github.com/octo/notes/blob/dev/tasks/task-table.md';

    expect(getGitHubFileAccess().target).toEqual({
      owner: 'octo',
      repo: 'notes',
      branch: 'dev',
      filePath: 'tasks/task-table.md',
    });
  });

  it('fails when FILE_PATH is not set', () => {
    expect(() => getGitHubFileAccess()).toThrow('FILE_PATH is not configured');
  });

  it('asks for a token only when the client is needed', async () => {
    process.env.FILE_PATH =
      'https://github.com/octo/notes/blob/main/task-table.md';
    const access = getGitHubFileAccess();

    const error = await failure(access.getClient());

    expect(error.message).toBe('PROVIDER_API_KEY is not configured');
  });
});
