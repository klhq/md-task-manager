import type {
  GitHubFileAccess,
  GitHubFileTarget,
  GitHubRequester,
} from '../clients/githubFile.js';

/**
 * A small fake of the GitHub contents API for tests. It answers the two routes
 * the file client uses, keeps files in memory, and returns the content as
 * base64 with a line break every 60 characters, as GitHub does.
 */
export interface FakeGitHubRequest {
  route: string;
  params: Record<string, unknown>;
}

export interface FakeGitHub {
  /** The files, by path. A test sets one to arrange the repository. */
  files: Map<string, { text: string; sha: string }>;
  /** A path that holds a directory instead of a file. */
  directories: Set<string>;
  /** Every request, in order. */
  requests: FakeGitHubRequest[];
  /** The delays the client asked to wait, in ms. */
  waits: number[];
  /** Make the next `times` requests that start with `method` fail with `status`. */
  failNext(method: 'GET' | 'PUT', status: number, times?: number): void;
  /** An access object for the file, backed by this fake. */
  access(target?: Partial<GitHubFileTarget>): GitHubFileAccess;
}

export const DEFAULT_TARGET: GitHubFileTarget = {
  owner: 'octo',
  repo: 'notes',
  filePath: 'tasks/task-table.md',
  branch: 'main',
};

const withStatus = (status: number, message: string) =>
  Object.assign(new Error(message), { status });

const toBase64Lines = (text: string): string =>
  (
    Buffer.from(text)
      .toString('base64')
      .match(/.{1,60}/g) ?? []
  ).join('\n');

export const createFakeGitHub = (): FakeGitHub => {
  const failures: Array<{ method: string; status: number }> = [];
  let shaCounter = 0;

  const fake: FakeGitHub = {
    files: new Map(),
    directories: new Set(),
    requests: [],
    waits: [],
    failNext(method, status, times = 1) {
      for (let i = 0; i < times; i++) failures.push({ method, status });
    },
    access(target = {}) {
      const request = async (
        route: string,
        params: Record<string, unknown>,
      ) => {
        fake.requests.push({ route, params });
        const method = route.split(' ')[0];
        const failure = failures.findIndex((entry) => entry.method === method);
        if (failure >= 0) {
          const [{ status }] = failures.splice(failure, 1);
          throw withStatus(status, `HTTP ${status}`);
        }

        const path = String(params.path);
        if (method === 'GET') {
          if (fake.directories.has(path)) return { data: { type: 'dir' } };
          const file = fake.files.get(path);
          if (!file) throw withStatus(404, 'Not Found');
          return {
            data: {
              type: 'file',
              sha: file.sha,
              content: toBase64Lines(file.text),
            },
          };
        }

        fake.files.set(path, {
          text: Buffer.from(String(params.content), 'base64').toString('utf8'),
          sha: `sha-${++shaCounter}`,
        });
        return { data: {} };
      };

      return {
        target: { ...DEFAULT_TARGET, ...target },
        getClient: async () => ({ request }) as unknown as GitHubRequester,
        wait: async (ms) => {
          fake.waits.push(ms);
        },
      };
    },
  };
  return fake;
};
