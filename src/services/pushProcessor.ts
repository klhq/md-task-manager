import { type Api, InlineKeyboard } from 'grammy';
import {
  fetchFileAtRef,
  fetchParentSha,
  type GitHubFileAccess,
} from '../clients/githubFile.js';
import logger from '../core/logger.js';
import type {
  CalendarOpSession,
  GitHubCommit,
  GitHubPushPayload,
} from '../core/types.js';
import { formatGitHubSyncMessage } from '../views/syncView.js';
import type { CalendarOpsStore } from './calendarOpsStore.js';
import { filterExternalCommits } from './commitFilter.js';
import { analyzeTaskDiff, hasChanges } from './diffAnalyzer.js';

/** One watched file, and the users who are told when a push changes it. */
export interface PushSubscription {
  access: GitHubFileAccess;
  userIds: number[];
}

/**
 * Which files a push is watched for, and for whom. The oss bot returns its one
 * file and its one owner. A multi-tenant host looks up the users of the
 * repository that was pushed to.
 */
export type PushSubscribers<P extends GitHubPushPayload = GitHubPushPayload> = (
  payload: P,
) => Promise<PushSubscription[]>;

export interface PushProcessorDeps<
  P extends GitHubPushPayload = GitHubPushPayload,
> {
  subscribers: PushSubscribers<P>;
  /** Holds the calendar operations that a message offers to carry out. */
  calendarOps: CalendarOpsStore;
  /**
   * Called for each user of a file when a commit changes its timezone to
   * another valid one, so that a host that keeps a copy of the timezone beside
   * the file can update it.
   */
  onTimezoneChanged?: (userId: number, timezone: string) => Promise<void>;
}

/** The part of a grammY bot that the processor needs. */
export interface PushBot {
  api: Pick<Api, 'sendMessage'>;
}

/**
 * A pushed path is the watched file when it is that path, or a path inside a
 * folder that ends with it. A file with a longer name that merely ends the
 * same way is not.
 */
const isWatchedPath = (pushed: string, watched: string): boolean =>
  pushed === watched || pushed.endsWith(`/${watched}`);

const touchesFile = (commit: GitHubCommit, filePath: string): boolean =>
  commit.added.some((file) => isWatchedPath(file, filePath)) ||
  commit.modified.some((file) => isWatchedPath(file, filePath));

const isKnownTimezone = (timezone: string): boolean => {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
};

/**
 * Turns a push to a watched task file into a Telegram message for each user
 * of the file. The commits the bot made itself are ignored. For each other
 * commit that touches the file it reads the file at the commit and at its
 * parent, and sends what changed, with a button to update the calendar when a
 * task that has an event was modified.
 */
export const createPushProcessor = <P extends GitHubPushPayload>(
  deps: PushProcessorDeps<P>,
) => {
  const { subscribers, calendarOps, onTimezoneChanged } = deps;

  const readBefore = async (
    access: GitHubFileAccess,
    commit: GitHubCommit,
  ): Promise<string> => {
    try {
      const parentSha = await fetchParentSha(access, commit.id);
      if (!parentSha) return '';
      return (await fetchFileAtRef(access, parentSha)) ?? '';
    } catch (error) {
      logger.warnWithContext({
        op: 'GITHUB_WEBHOOK',
        message: `Could not fetch previous content for commit ${commit.id}: ${error instanceof Error ? error.message : 'Unknown error'}`,
      });
      return '';
    }
  };

  const copyTimezone = async (
    userIds: number[],
    before: string | undefined,
    after: string | undefined,
  ) => {
    if (!onTimezoneChanged || !after || after === before) return;
    if (!isKnownTimezone(after)) return;

    for (const userId of userIds) {
      try {
        await onTimezoneChanged(userId, after);
      } catch (error) {
        logger.errorWithContext({
          userId,
          op: 'GITHUB_WEBHOOK',
          message: 'Failed to copy the timezone of the file',
          error,
        });
      }
    }
  };

  const processCommit = async (
    commit: GitHubCommit,
    { access, userIds }: PushSubscription,
    bot: PushBot,
  ) => {
    const after = await fetchFileAtRef(access, commit.id);
    if (after === null) {
      logger.warnWithContext({
        op: 'GITHUB_WEBHOOK',
        message: `Path ${access.target.filePath} is not a file at commit ${commit.id}`,
      });
      return;
    }

    const before = await readBefore(access, commit);
    const diff = analyzeTaskDiff(before, after);
    if (!hasChanges(diff)) {
      logger.infoWithContext({
        op: 'GITHUB_WEBHOOK',
        message: `No task changes detected in commit ${commit.id}`,
      });
      return;
    }

    await copyTimezone(
      userIds,
      diff.metadata?.before.timezone,
      diff.metadata?.after.timezone,
    );

    const message = formatGitHubSyncMessage(diff, {
      sha: commit.id,
      message: commit.message,
      author: commit.author.name,
      url: commit.url,
    });

    const calendarUpdates: CalendarOpSession[] = [];
    for (const change of diff.modified) {
      const task = change.after;
      if (task.calendarEventId) {
        calendarUpdates.push({
          type: 'update',
          taskName: task.name,
          calendarEventId: task.calendarEventId,
        });
      }
    }

    for (const userId of userIds) {
      try {
        if (calendarUpdates.length > 0) {
          await calendarOps.set(userId, calendarUpdates);
          await bot.api.sendMessage(userId, message, {
            parse_mode: 'MarkdownV2',
            link_preview_options: { is_disabled: true },
            reply_markup: new InlineKeyboard()
              .text(
                `Update ${calendarUpdates.length} Calendar Events?`,
                'cal_yes',
              )
              .text('No', 'cal_no'),
          });
        } else {
          await bot.api.sendMessage(userId, message, {
            parse_mode: 'MarkdownV2',
            link_preview_options: { is_disabled: true },
          });
        }

        logger.infoWithContext({
          userId,
          op: 'GITHUB_WEBHOOK',
          message: `Sent notification for commit ${commit.id}`,
        });
      } catch (error) {
        logger.errorWithContext({
          userId,
          op: 'GITHUB_WEBHOOK',
          message: 'Failed to send notification',
          error,
        });
      }
    }
  };

  return async (payload: P, bot: PushBot): Promise<void> => {
    const externalCommits = filterExternalCommits(payload.commits);
    if (externalCommits.length === 0) {
      logger.infoWithContext({
        op: 'GITHUB_WEBHOOK',
        message: 'No external commits found, skipping',
      });
      return;
    }

    for (const subscription of await subscribers(payload)) {
      if (subscription.userIds.length === 0) continue;

      const { filePath } = subscription.access.target;
      for (const commit of externalCommits) {
        if (!touchesFile(commit, filePath)) continue;

        try {
          await processCommit(commit, subscription, bot);
        } catch (error) {
          logger.errorWithContext({
            op: 'GITHUB_WEBHOOK',
            message: `Error processing commit ${commit.id} for file ${filePath}`,
            error,
          });
        }
      }
    }
  };
};
