import { describe, expect, it } from 'bun:test';
import type { CalendarOpSession, GitHubCommit } from '../core/types.js';
import { analyzeTaskDiff } from '../services/diffAnalyzer.js';
import { formatGitHubSyncMessage } from '../views/syncView.js';
import {
  createPushWorld,
  type PushWorld,
  type SentMessage,
  TASK_PATH,
  tasksFile,
} from './pushWorld.js';

/**
 * What a bot did with a push: the messages it sent, and the calendar
 * operations it stored for a user. The harness of each host and each version
 * of the code produces it, so one set of scenarios pins them all.
 */
export interface PushOutcome {
  sent: SentMessage[];
  opsOf: (userId: number) => Promise<CalendarOpSession[] | undefined>;
}

export interface PushOptions {
  /** The path the user watches. The task file of the world when left out. */
  watchedPath?: string;
}

export interface PushHarness {
  /** The user the harness watches the task file for. */
  userId: number;
  /** Delivers a push of the commits to the host under test. */
  push: (
    world: PushWorld,
    commits: GitHubCommit[],
    options?: PushOptions,
  ) => Promise<PushOutcome>;
}

/** The message the bot is expected to send for a commit that changed a file. */
export const expectedSyncMessage = (
  commit: GitHubCommit,
  before: string,
  after: string,
): string =>
  formatGitHubSyncMessage(analyzeTaskDiff(before, after), {
    sha: commit.id,
    message: commit.message,
    author: commit.author.name,
    url: commit.url,
  });

const PLAIN_OPTIONS = {
  parse_mode: 'MarkdownV2',
  link_preview_options: { is_disabled: true },
};

/** The behavior that the oss bot and the pro bot share when a task file is pushed. */
export const describePushScenarios = (
  label: string,
  makeHarness: () => PushHarness,
) => {
  describe(`${label}: a push to the task file`, () => {
    it('ignores the commits that the bot made and reads nothing', async () => {
      const harness = makeHarness();
      const world = createPushWorld();
      world.commit({ files: { [TASK_PATH]: tasksFile([]) } });
      const bots = [
        world.commit({
          message: '[bot] update - 1 task',
          files: {
            [TASK_PATH]: tasksFile([{ name: 'A', completed: false, tags: [] }]),
          },
        }),
        world.commit({
          message: '[bot] init',
          files: { [TASK_PATH]: tasksFile([]) },
        }),
      ];
      world.requests.length = 0;

      const { sent } = await harness.push(world, bots);

      expect(sent).toEqual([]);
      expect(world.requests).toEqual([]);
    });

    it('ignores a push that does not touch the task file and reads nothing', async () => {
      const harness = makeHarness();
      const world = createPushWorld();
      world.commit({ files: { [TASK_PATH]: tasksFile([]) } });
      const other = world.commit({ files: { 'README.md': 'hello' } });
      world.requests.length = 0;

      const { sent } = await harness.push(world, [other]);

      expect(sent).toEqual([]);
      expect(world.requests).toEqual([]);
    });

    it('announces an added task with the text of the sync message and no buttons', async () => {
      const harness = makeHarness();
      const world = createPushWorld();
      const before = tasksFile([]);
      const after = tasksFile([
        { name: 'Buy milk', completed: false, tags: [] },
      ]);
      world.commit({ files: { [TASK_PATH]: before } });
      const pushed = world.commit({ files: { [TASK_PATH]: after } });

      const { sent } = await harness.push(world, [pushed]);

      expect(sent).toHaveLength(1);
      expect(sent[0].chatId).toBe(harness.userId);
      expect(sent[0].text).toBe(expectedSyncMessage(pushed, before, after));
      expect(sent[0].text).toContain('Tasks Updated on GitHub');
      expect(sent[0].text).toContain('➕ *Added* \\(1\\)');
      expect(sent[0].text).toContain('Buy milk');
      expect(sent[0].options).toEqual(PLAIN_OPTIONS);
    });

    it('offers to update the calendar when a task with an event was modified, and keeps the operation', async () => {
      const harness = makeHarness();
      const world = createPushWorld();
      const task = {
        name: 'Dentist',
        completed: false,
        tags: [],
        date: '2026-12-10',
        calendarEventId: 'ev-1',
      };
      const before = tasksFile([task]);
      const after = tasksFile([{ ...task, date: '2026-12-11' }]);
      world.commit({ files: { [TASK_PATH]: before } });
      const pushed = world.commit({ files: { [TASK_PATH]: after } });

      const { sent, opsOf } = await harness.push(world, [pushed]);

      expect(sent).toHaveLength(1);
      expect(sent[0].text).toBe(expectedSyncMessage(pushed, before, after));
      expect(sent[0].options.parse_mode).toBe('MarkdownV2');
      expect(sent[0].options.reply_markup?.inline_keyboard).toEqual([
        [
          { text: 'Update 1 Calendar Events?', callback_data: 'cal_yes' },
          { text: 'No', callback_data: 'cal_no' },
        ],
      ]);
      expect(await opsOf(harness.userId)).toEqual([
        { type: 'update', taskName: 'Dentist', calendarEventId: 'ev-1' },
      ]);
    });

    it('sends nothing when the commit left the tasks as they were', async () => {
      const harness = makeHarness();
      const world = createPushWorld();
      const same = tasksFile([{ name: 'Same', completed: false, tags: [] }]);
      world.commit({ files: { [TASK_PATH]: same } });
      const pushed = world.commit({ files: { [TASK_PATH]: same } });

      const { sent } = await harness.push(world, [pushed]);

      expect(sent).toEqual([]);
    });
  });
};

/**
 * Which pushed paths count as the watched file. Pro has always matched this
 * way, and the oss bot follows it.
 */
export const describeFileMatchScenarios = (
  label: string,
  makeHarness: () => PushHarness,
) => {
  const added = [{ name: 'Buy milk', completed: false, tags: [] }];

  describe(`${label}: which pushed paths are the watched file`, () => {
    it('announces a file that the push added', async () => {
      const harness = makeHarness();
      const world = createPushWorld();
      const pushed = world.commit({
        files: { [TASK_PATH]: tasksFile(added) },
      });

      const { sent } = await harness.push(world, [pushed]);

      expect(sent).toHaveLength(1);
      expect(sent[0].text).toContain('Buy milk');
    });

    it('matches a pushed path that ends with a folder and the watched path', async () => {
      const harness = makeHarness();
      const world = createPushWorld();
      world.commit({ files: { 'docs/task-table.md': tasksFile([]) } });
      const pushed = world.commit({
        files: { 'docs/task-table.md': tasksFile(added) },
      });
      pushed.modified = ['notes/docs/task-table.md'];

      const { sent } = await harness.push(world, [pushed], {
        watchedPath: 'docs/task-table.md',
      });

      expect(sent).toHaveLength(1);
    });

    it('does not match a file whose name only ends the same way', async () => {
      const harness = makeHarness();
      const world = createPushWorld();
      world.commit({ files: { 'task-table.md': tasksFile([]) } });
      const pushed = world.commit({
        files: { 'task-table.md': tasksFile(added) },
      });
      pushed.modified = ['old-task-table.md'];

      const { sent } = await harness.push(world, [pushed], {
        watchedPath: 'task-table.md',
      });

      expect(sent).toEqual([]);
      expect(world.requests).toEqual([]);
    });

    it('does not match a shorter path that the watched path happens to end with', async () => {
      const harness = makeHarness();
      const world = createPushWorld();
      world.commit({ files: { 'docs/task-table.md': tasksFile([]) } });
      const pushed = world.commit({
        files: { 'docs/task-table.md': tasksFile(added) },
      });
      pushed.modified = ['table.md'];

      const { sent } = await harness.push(world, [pushed], {
        watchedPath: 'docs/task-table.md',
      });

      expect(sent).toEqual([]);
    });

    it('does not count a path that the push removed', async () => {
      const harness = makeHarness();
      const world = createPushWorld();
      world.commit({ files: { [TASK_PATH]: tasksFile([]) } });
      const pushed = world.commit({
        files: { [TASK_PATH]: tasksFile(added) },
      });
      pushed.modified = [];
      pushed.removed = [TASK_PATH];

      const { sent } = await harness.push(world, [pushed]);

      expect(sent).toEqual([]);
    });
  });
};
