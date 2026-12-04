import type {
  GitHubFileAccess,
  GitHubRequester,
} from '../clients/githubFile.js';
import type {
  GitHubCommit,
  GitHubPushPayload,
  Metadata,
  Task,
} from '../core/types.js';
import { serializeTaskMarkdown } from '../services/markdownParser.js';

/**
 * A small world for tests of the push processing: a repository whose commits
 * each hold the files as they were, the push payloads that GitHub sends for
 * them, and a bot that records what it was asked to send. Both bots' push
 * tests are built on it, so they can assert the same messages.
 */
export const OWNER = 'octo';
export const REPO = 'notes';
export const TASK_PATH = 'tasks/task-table.md';

/** The text of a tasks file, as the bot writes it. */
export const tasksFile = (
  tasks: Task[],
  metadata: Metadata = { timezone: 'UTC' },
): string =>
  serializeTaskMarkdown(
    {
      uncompleted: tasks.filter((task) => !task.completed),
      completed: tasks.filter((task) => task.completed),
    },
    metadata,
  );

export interface CommitInit {
  message?: string;
  author?: string;
  /** The full text of each file this commit writes, by path. */
  files: Record<string, string>;
}

interface StoredCommit {
  parent?: string;
  tree: Map<string, string>;
}

export interface RecordedRequest {
  route: string;
  params: Record<string, unknown>;
}

const withStatus = (status: number, message: string) =>
  Object.assign(new Error(message), { status });

const toBase64Lines = (text: string): string =>
  (
    Buffer.from(text)
      .toString('base64')
      .match(/.{1,60}/g) ?? []
  ).join('\n');

export const createPushWorld = () => {
  const stored = new Map<string, StoredCommit>();
  const requests: RecordedRequest[] = [];
  let head: string | undefined;
  let counter = 0;

  /** Writes a commit on top of the last one and returns it as GitHub reports it. */
  const commit = ({
    message = 'Edit tasks',
    author = 'Ada',
    files,
  }: CommitInit): GitHubCommit => {
    const id = `c${String(++counter).padStart(6, '0')}${'0'.repeat(33)}`;
    const before = head ? (stored.get(head)?.tree ?? new Map()) : new Map();
    const tree = new Map(before);
    const added: string[] = [];
    const modified: string[] = [];
    for (const [path, text] of Object.entries(files)) {
      (tree.has(path) ? modified : added).push(path);
      tree.set(path, text);
    }
    stored.set(id, { parent: head, tree });
    head = id;
    return {
      id,
      tree_id: `tree-${id}`,
      message,
      timestamp: '2026-12-01T00:00:00Z',
      author: { name: author, email: 'ada@example.com' },
      committer: { name: author, email: 'ada@example.com' },
      added,
      removed: [],
      modified,
      url: `https://github.com/${OWNER}/${REPO}/commit/${id}`,
    };
  };

  const textAt = (id: string, path: string): string | undefined =>
    stored.get(id)?.tree.get(path);

  /** The contents and commits routes that both bots call. */
  const request = async (route: string, params: Record<string, unknown>) => {
    requests.push({ route, params });
    const ref = String(params.ref);
    const found = stored.get(ref);
    if (!found) throw withStatus(404, 'Not Found');

    if (route.includes('/contents/')) {
      const text = found.tree.get(String(params.path));
      if (text === undefined) throw withStatus(404, 'Not Found');
      return {
        data: { type: 'file', sha: 'sha', content: toBase64Lines(text) },
      };
    }
    if (route.includes('/commits/')) {
      return {
        data: { parents: found.parent ? [{ sha: found.parent }] : [] },
      };
    }
    throw new Error(`Unexpected route ${route}`);
  };

  /** The same two routes under the Octokit method names the oss handler used. */
  const octokit = {
    repos: {
      getContent: async (params: Record<string, unknown>) =>
        request('GET /repos/{owner}/{repo}/contents/{path}', params),
      getCommit: async (params: Record<string, unknown>) =>
        request('GET /repos/{owner}/{repo}/commits/{ref}', params),
    },
    request,
  };

  const payload = (
    commits: GitHubCommit[],
    extra: Partial<GitHubPushPayload> = {},
  ): GitHubPushPayload => ({
    ref: 'refs/heads/main',
    before: 'before',
    after: commits[commits.length - 1]?.id ?? 'after',
    created: false,
    deleted: false,
    forced: false,
    commits,
    head_commit: commits[commits.length - 1] ?? null,
    repository: {
      id: 1,
      name: REPO,
      full_name: `${OWNER}/${REPO}`,
      owner: { login: OWNER, name: OWNER },
      html_url: `https://github.com/${OWNER}/${REPO}`,
      default_branch: 'main',
    },
    pusher: { name: 'Ada', email: 'ada@example.com' },
    compare: 'https://github.com/octo/notes/compare/a...b',
    ...extra,
  });

  /** The access to a file of this repository, as the push processor is given it. */
  const access = (filePath: string = TASK_PATH): GitHubFileAccess => ({
    target: { owner: OWNER, repo: REPO, filePath },
    getClient: async () => ({ request }) as unknown as GitHubRequester,
  });

  return { commit, textAt, request, octokit, requests, payload, access };
};

export type PushWorld = ReturnType<typeof createPushWorld>;

export interface SentMessage {
  chatId: number;
  text: string;
  options: {
    parse_mode?: string;
    link_preview_options?: unknown;
    reply_markup?: {
      inline_keyboard: { text: string; callback_data: string }[][];
    };
  };
}

/** A bot that records every message, and fails for the chats it is told to. */
export const createRecordingBot = (failFor: number[] = []) => {
  const sent: SentMessage[] = [];
  const bot = {
    api: {
      sendMessage: async (
        chatId: number,
        text: string,
        options: SentMessage['options'],
      ) => {
        if (failFor.includes(chatId)) throw new Error('Forbidden: bot blocked');
        sent.push({ chatId, text, options });
        return {};
      },
    },
  };
  return { bot, sent };
};
