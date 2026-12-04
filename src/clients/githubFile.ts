import type { Octokit } from '@octokit/rest';

import logger from '../core/logger.js';

/**
 * Reading a file from GitHub and writing it back, for both bots. They differ in
 * how they get an authenticated client and in which file they point at, and
 * both are passed in through `GitHubFileAccess`. This module calls only
 * `request`, which the REST client of oss and the core client of pro both
 * have, so it imports no Octokit package at run time.
 */
export type GitHubRequester = Pick<Octokit, 'request'>;

export interface GitHubFileTarget {
  owner: string;
  repo: string;
  filePath: string;
  /** The default branch of the repository is used when this is empty. */
  branch?: string | null;
}

export interface GitHubFileAccess {
  target: GitHubFileTarget;
  getClient: () => Promise<GitHubRequester>;
  /** Waits between save attempts. Tests replace it so they do not sleep. */
  wait?: (ms: number) => Promise<void>;
}

const CONTENTS_ROUTE = '/repos/{owner}/{repo}/contents/{path}';

const defaultWait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const getErrorStatus = (error: unknown): number | undefined =>
  (error as { status?: number })?.status;

const describeError = (error: unknown): string =>
  error instanceof Error ? error.message : JSON.stringify(error);

export const createGitHubFileAccess = (
  access: GitHubFileAccess,
): GitHubFileAccess => {
  const { owner, repo, filePath } = access.target;
  if (!owner || !repo || !filePath) {
    throw new Error('Owner, repo, and filePath must be specified');
  }
  return access;
};

export const fetchFileContent = async (
  access: GitHubFileAccess,
): Promise<string> => {
  const { owner, repo, filePath, branch } = access.target;
  try {
    const client = await access.getClient();
    const res = await client.request(`GET ${CONTENTS_ROUTE}`, {
      owner,
      repo,
      path: filePath,
      ...(branch ? { ref: branch } : {}),
    });

    const data = res.data;
    if (Array.isArray(data) || data.type !== 'file') {
      throw new Error('Path is not a file');
    }

    const base64 = data.content.replace(/\n/g, '');
    return Buffer.from(base64, 'base64').toString('utf8');
  } catch (error) {
    if (getErrorStatus(error) === 404) {
      const notFoundErrorMsg =
        'Tasks file not found. Make sure the file exists in the repository.';
      logger.errorWithContext({
        userId: owner,
        op: 'FETCH_FILE',
        error: notFoundErrorMsg,
      });
      throw new Error(notFoundErrorMsg);
    }
    const errorMsg = describeError(error);
    logger.errorWithContext({
      userId: owner,
      op: 'FETCH_FILE',
      error: errorMsg,
    });
    throw new Error(`Failed to fetch file from GitHub: ${errorMsg}`);
  }
};

/**
 * The tasks file as it was at a commit, or `null` when the path is not a file
 * there. A missing file is an error from the client, with a `status` of 404,
 * and passes through for the caller to read.
 */
export const fetchFileAtRef = async (
  access: GitHubFileAccess,
  ref: string,
): Promise<string | null> => {
  const { owner, repo, filePath } = access.target;
  const client = await access.getClient();
  const res = await client.request(`GET ${CONTENTS_ROUTE}`, {
    owner,
    repo,
    path: filePath,
    ref,
  });

  const data = res.data;
  if (Array.isArray(data) || data.type !== 'file') return null;

  const base64 = data.content.replace(/\n/g, '');
  return Buffer.from(base64, 'base64').toString('utf8');
};

/** The first parent of a commit, or `undefined` for the first commit of a repository. */
export const fetchParentSha = async (
  access: GitHubFileAccess,
  ref: string,
): Promise<string | undefined> => {
  const { owner, repo } = access.target;
  const client = await access.getClient();
  const res = await client.request('GET /repos/{owner}/{repo}/commits/{ref}', {
    owner,
    repo,
    ref,
  });
  return res.data.parents[0]?.sha;
};

export const saveFileContent = async (
  access: GitHubFileAccess,
  content: string,
  commitMessage: string,
  retries = 3,
): Promise<boolean> => {
  const { owner, repo, filePath, branch } = access.target;
  const wait = access.wait ?? defaultWait;
  let attempt = 0;
  while (attempt < retries) {
    try {
      const client = await access.getClient();

      let sha: string | undefined;

      // The SHA of the current file is required to update it.
      try {
        const currentFile = await client.request(`GET ${CONTENTS_ROUTE}`, {
          owner,
          repo,
          path: filePath,
          ...(branch ? { ref: branch } : {}),
        });

        const data = currentFile.data;
        if (Array.isArray(data) || data.type !== 'file') {
          throw new Error('Path is not a file');
        }

        sha = data.sha;
      } catch (error) {
        // A missing file, or an empty repository, is created without a SHA.
        if (getErrorStatus(error) === 404) {
          logger.infoWithContext({
            userId: owner,
            op: 'SAVE_FILE',
            message: 'File does not exist, creating new file',
          });
          sha = undefined;
        } else {
          throw error;
        }
      }

      await client.request(`PUT ${CONTENTS_ROUTE}`, {
        owner,
        repo,
        path: filePath,
        message: commitMessage,
        content: Buffer.from(content).toString('base64'),
        ...(sha ? { sha } : {}),
        ...(branch ? { branch } : {}),
      });

      logger.infoWithContext({ message: `File saved to GitHub: ${filePath}` });
      return true;
    } catch (error) {
      attempt++;

      if (getErrorStatus(error) === 409 && attempt < retries) {
        logger.warnWithContext({
          userId: owner,
          op: 'SAVE_FILE',
          error: `GitHub conflict (409) detected on attempt ${attempt}. Retrying...`,
        });
        await wait(1000 * attempt);
        continue;
      }

      const errorMsg = describeError(error);
      logger.errorWithContext({
        userId: owner,
        op: 'SAVE_FILE',
        error: `GitHub save error (Attempt ${attempt}): ${errorMsg}`,
      });

      if (attempt >= retries) {
        logger.errorWithContext({
          userId: owner,
          op: 'SAVE_FILE',
          error: `Failed after ${retries} attempts: ${errorMsg}`,
        });
        throw new Error(
          `Failed to save file to GitHub after ${retries} attempts: ${errorMsg}`,
        );
      }
    }
  }
  return false;
};
