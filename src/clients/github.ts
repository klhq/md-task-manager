import type { Octokit } from '@octokit/rest';

import { createGitHubFileAccess, type GitHubFileAccess } from './githubFile.js';

// Singleton Octokit instance
let octokitInstance: Octokit | null = null;

export const getOctokit = async (): Promise<Octokit> => {
  if (!process.env.PROVIDER_API_KEY) {
    throw new Error('PROVIDER_API_KEY is not configured');
  }

  if (!octokitInstance) {
    const { Octokit } = await import('@octokit/rest');
    octokitInstance = new Octokit({
      auth: process.env.PROVIDER_API_KEY,
    });
  }

  return octokitInstance;
};

const FILE_PATH_PATTERN = /github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)/;

interface GitHubFileInfo {
  owner: string;
  repo: string;
  branch: string;
  filePath: string;
}
const parseGitHubPath = (path: string): GitHubFileInfo => {
  const match = path.match(FILE_PATH_PATTERN);
  if (!match) {
    throw new Error(
      'FILE_PATH format is invalid. Expected format: https://github.com/owner/repo/blob/branch/path/to/file',
    );
  }

  const [, owner, repo, branch, filePath] = match;
  return {
    owner,
    repo,
    branch,
    filePath: decodeURIComponent(filePath),
  };
};

export const getGitHubFileInfo = (): GitHubFileInfo => {
  const path = process.env.FILE_PATH;
  if (!path) {
    throw new Error('FILE_PATH is not configured');
  }

  return parseGitHubPath(path);
};

/** The file the bot keeps its tasks in, with the client that reaches it. */
export const getGitHubFileAccess = (): GitHubFileAccess => {
  const { owner, repo, branch, filePath } = getGitHubFileInfo();
  return createGitHubFileAccess({
    target: { owner, repo, filePath, branch },
    getClient: getOctokit,
  });
};
