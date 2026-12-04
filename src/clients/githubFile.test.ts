import { describe, expect, it } from 'bun:test';

import { createFakeGitHub, DEFAULT_TARGET } from '../testUtils/fakeGitHub.js';
import { createPushWorld, TASK_PATH } from '../testUtils/pushWorld.js';
import {
  createGitHubFileAccess,
  fetchFileAtRef,
  fetchFileContent,
  fetchParentSha,
  saveFileContent,
} from './githubFile.js';

const PATH = DEFAULT_TARGET.filePath;
const NOT_FOUND =
  'Tasks file not found. Make sure the file exists in the repository.';

const failure = async (promise: Promise<unknown>): Promise<Error> => {
  try {
    await promise;
  } catch (error) {
    return error as Error;
  }
  throw new Error('Expected the call to fail');
};

describe('createGitHubFileAccess', () => {
  const base = createFakeGitHub().access();

  for (const field of ['owner', 'repo', 'filePath'] as const) {
    it(`refuses an empty ${field}`, () => {
      expect(() =>
        createGitHubFileAccess({
          ...base,
          target: { ...base.target, [field]: '' },
        }),
      ).toThrow('Owner, repo, and filePath must be specified');
    });
  }

  it('returns the access it was given when the target is complete', () => {
    expect(createGitHubFileAccess(base)).toBe(base);
  });
});

describe('fetchFileContent', () => {
  it('returns the decoded text of a file whose base64 has line breaks', async () => {
    const github = createFakeGitHub();
    const text = `# Tasks\n${'| a long row of task text |\n'.repeat(8)}`;
    github.files.set(PATH, { text, sha: 'abc' });

    expect(await fetchFileContent(github.access())).toBe(text);
  });

  it('asks for the contents route with the owner, repo, path and branch', async () => {
    const github = createFakeGitHub();
    github.files.set(PATH, { text: 'x', sha: 'abc' });

    await fetchFileContent(github.access());

    expect(github.requests).toEqual([
      {
        route: 'GET /repos/{owner}/{repo}/contents/{path}',
        params: { owner: 'octo', repo: 'notes', path: PATH, ref: 'main' },
      },
    ]);
  });

  for (const branch of [null, undefined, '']) {
    it(`leaves the ref out when the branch is ${JSON.stringify(branch)}`, async () => {
      const github = createFakeGitHub();
      github.files.set(PATH, { text: 'x', sha: 'abc' });

      await fetchFileContent(github.access({ branch }));

      expect(github.requests[0].params).not.toHaveProperty('ref');
    });
  }

  it('says the file was not found on a 404', async () => {
    const github = createFakeGitHub();

    const error = await failure(fetchFileContent(github.access()));

    expect(error.message).toBe(NOT_FOUND);
  });

  it('rejects a directory', async () => {
    const github = createFakeGitHub();
    github.directories.add(PATH);

    const error = await failure(fetchFileContent(github.access()));

    expect(error.message).toBe(
      'Failed to fetch file from GitHub: Path is not a file',
    );
  });

  it('names the cause of any other error', async () => {
    const github = createFakeGitHub();
    github.failNext('GET', 500);

    const error = await failure(fetchFileContent(github.access()));

    expect(error.message).toBe('Failed to fetch file from GitHub: HTTP 500');
  });
});

describe('saveFileContent', () => {
  it('updates an existing file with its current SHA', async () => {
    const github = createFakeGitHub();
    github.files.set(PATH, { text: 'old', sha: 'sha-old' });

    const saved = await saveFileContent(github.access(), 'new', 'msg');

    expect(saved).toBe(true);
    expect(github.requests.map((r) => r.route.split(' ')[0])).toEqual([
      'GET',
      'PUT',
    ]);
    expect(github.requests[1].params).toEqual({
      owner: 'octo',
      repo: 'notes',
      path: PATH,
      message: 'msg',
      content: Buffer.from('new').toString('base64'),
      sha: 'sha-old',
      branch: 'main',
    });
    expect(github.files.get(PATH)?.text).toBe('new');
  });

  it('creates the file without a SHA when it does not exist', async () => {
    const github = createFakeGitHub();

    await saveFileContent(github.access(), 'first', 'init');

    expect(github.requests[1].params).not.toHaveProperty('sha');
    expect(github.files.get(PATH)?.text).toBe('first');
  });

  it('leaves the branch out of the write when there is none', async () => {
    const github = createFakeGitHub();

    await saveFileContent(github.access({ branch: null }), 'x', 'm');

    expect(github.requests[1].params).not.toHaveProperty('branch');
  });

  it('retries a 409 after 1000 ms and then 2000 ms, and then succeeds', async () => {
    const github = createFakeGitHub();
    github.failNext('PUT', 409, 2);

    const saved = await saveFileContent(github.access(), 'x', 'm');

    expect(saved).toBe(true);
    expect(github.waits).toEqual([1000, 2000]);
  });

  it('gives up after the attempts run out of conflicts', async () => {
    const github = createFakeGitHub();
    github.failNext('PUT', 409, 3);

    const error = await failure(saveFileContent(github.access(), 'x', 'm'));

    expect(error.message).toBe(
      'Failed to save file to GitHub after 3 attempts: HTTP 409',
    );
    expect(github.waits).toEqual([1000, 2000]);
  });

  it('retries any other error at once, without waiting', async () => {
    const github = createFakeGitHub();
    github.failNext('PUT', 500, 2);

    const saved = await saveFileContent(github.access(), 'x', 'm');

    expect(saved).toBe(true);
    expect(github.waits).toEqual([]);
  });

  it('retries when looking up the SHA fails for a reason other than 404', async () => {
    const github = createFakeGitHub();
    github.failNext('GET', 500);

    const saved = await saveFileContent(github.access(), 'x', 'm');

    expect(saved).toBe(true);
  });

  it('makes one attempt when retries is 1', async () => {
    const github = createFakeGitHub();
    github.failNext('PUT', 409, 2);

    const error = await failure(saveFileContent(github.access(), 'x', 'm', 1));

    expect(error.message).toBe(
      'Failed to save file to GitHub after 1 attempts: HTTP 409',
    );
    expect(
      github.requests.filter((r) => r.route.startsWith('PUT')),
    ).toHaveLength(1);
  });

  it('refuses a directory', async () => {
    const github = createFakeGitHub();
    github.directories.add(PATH);

    const error = await failure(saveFileContent(github.access(), 'x', 'm', 1));

    expect(error.message).toContain('Path is not a file');
  });
});

describe('fetchFileAtRef', () => {
  const accessFor = (world: ReturnType<typeof createPushWorld>) => ({
    target: { owner: 'octo', repo: 'notes', filePath: TASK_PATH },
    getClient: async () => ({ request: world.request }) as never,
  });

  it('returns the text of the file as it was at the commit, not at the head', async () => {
    const world = createPushWorld();
    const first = world.commit({ files: { [TASK_PATH]: 'first\nversion' } });
    world.commit({ files: { [TASK_PATH]: 'second version' } });

    expect(await fetchFileAtRef(accessFor(world), first.id)).toBe(
      'first\nversion',
    );
  });

  it('asks for the contents route with the owner, repo, path and the commit as ref', async () => {
    const world = createPushWorld();
    const first = world.commit({ files: { [TASK_PATH]: 'text' } });

    await fetchFileAtRef(accessFor(world), first.id);

    expect(world.requests).toEqual([
      {
        route: 'GET /repos/{owner}/{repo}/contents/{path}',
        params: {
          owner: 'octo',
          repo: 'notes',
          path: TASK_PATH,
          ref: first.id,
        },
      },
    ]);
  });

  it('returns null when the path is a directory at that commit', async () => {
    const access = {
      target: { owner: 'octo', repo: 'notes', filePath: TASK_PATH },
      getClient: async () =>
        ({ request: async () => ({ data: { type: 'dir' } }) }) as never,
    };

    expect(await fetchFileAtRef(access, 'abc')).toBeNull();
  });

  it('lets the error of the client pass, so the caller can tell a missing file', async () => {
    const world = createPushWorld();
    const first = world.commit({ files: { 'other.md': 'x' } });

    const error = await failure(fetchFileAtRef(accessFor(world), first.id));

    expect((error as Error & { status?: number }).status).toBe(404);
  });
});

describe('fetchParentSha', () => {
  const accessFor = (world: ReturnType<typeof createPushWorld>) => ({
    target: { owner: 'octo', repo: 'notes', filePath: TASK_PATH },
    getClient: async () => ({ request: world.request }) as never,
  });

  it('returns the first parent of the commit', async () => {
    const world = createPushWorld();
    const first = world.commit({ files: { [TASK_PATH]: 'a' } });
    const second = world.commit({ files: { [TASK_PATH]: 'b' } });

    expect(await fetchParentSha(accessFor(world), second.id)).toBe(first.id);
    expect(world.requests[world.requests.length - 1]).toEqual({
      route: 'GET /repos/{owner}/{repo}/commits/{ref}',
      params: { owner: 'octo', repo: 'notes', ref: second.id },
    });
  });

  it('returns undefined for a commit with no parent', async () => {
    const world = createPushWorld();
    const first = world.commit({ files: { [TASK_PATH]: 'a' } });

    expect(await fetchParentSha(accessFor(world), first.id)).toBeUndefined();
  });
});
