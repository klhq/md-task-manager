import logger from '../../core/logger.js';
import type { Metadata, TaskData } from '../../core/types.js';
import { validateTask } from '../../utils/validators.js';

/**
 * The rules every task store applies before it saves. A store calls
 * `assertSavable` before its first request, so a refused save sends nothing,
 * and a store that keeps the metadata also calls `stampMetadata`.
 */

/** The distinct tags of the open tasks, sorted. */
export const activeTags = (taskData: TaskData): string[] => {
  const tags = new Set<string>();
  for (const task of taskData.uncompleted) {
    for (const tag of task.tags ?? []) {
      tags.add(tag);
    }
  }
  return Array.from(tags).sort();
};

/**
 * Throws when an open task is invalid, or when the metadata has no timezone.
 * Each invalid task is logged with the index it has in the list. The log line
 * carries the `op` and the `userId` of `context`.
 */
export const assertSavable = (
  tasks: TaskData,
  metadata: Metadata,
  context: { op?: string; userId?: number | string } = {},
): void => {
  const invalidTasks = tasks.uncompleted
    .map((task, index) => ({ index, result: validateTask(task) }))
    .filter(({ result }) => !result.valid);

  if (invalidTasks.length > 0) {
    for (const { index, result } of invalidTasks) {
      logger.errorWithContext({
        ...context,
        message: `Task at index ${index} is invalid: ${result.errors.join(', ')}`,
      });
    }
    throw new Error(
      `Cannot save tasks: ${invalidTasks.length} tasks are invalid. Check logs for details.`,
    );
  }

  if (!metadata.timezone) {
    throw new Error('User timezone is not set in metadata.');
  }
};

/** Sets the tags of the open tasks and the sync time on the metadata. */
export const stampMetadata = (
  tasks: TaskData,
  metadata: Metadata,
  now: Date = new Date(),
): void => {
  metadata.tags = activeTags(tasks);
  metadata.last_synced = now.toISOString();
};
