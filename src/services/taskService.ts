import type { Metadata, TaskData } from '../core/types.js';
import { queryTasks } from './queryTasks.js';
import { saveTasks } from './saveTasks.js';

export interface SaveOptions {
  /** Set by the undo itself, so that undoing does not record a new snapshot. */
  skipUndo?: boolean;
}

export interface TaskService {
  query(userId: number): Promise<{ metadata: Metadata; taskData: TaskData }>;
  save(
    userId: number,
    tasks: TaskData,
    metadata: Metadata,
    options?: SaveOptions,
  ): Promise<boolean>;
}

/**
 * One shared task list for the whole bot. The OSS bot has a single owner, so
 * `userId` is accepted to satisfy the interface and ignored.
 */
export const createSingleUserTaskService = (): TaskService => ({
  query: () => queryTasks(),
  save: (_userId, tasks, metadata) => saveTasks(tasks, metadata),
});
