import type { Metadata, TaskData } from '../core/types.js';
import { getTaskStore } from './storage/factory.js';
import type { StoreResolver } from './storage/types.js';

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
 * A TaskService that reads and writes through the store the resolver returns
 * for each user. It adds nothing of its own. A host layers a cache or the undo
 * decorator around it.
 */
export const createStoreTaskService = (
  resolve: StoreResolver,
): TaskService => ({
  query: async (userId) => (await resolve(userId)).queryTasks(),
  save: async (userId, tasks, metadata) =>
    (await resolve(userId)).saveTasks(tasks, metadata),
});

/**
 * One shared task list for the whole bot. The OSS bot has a single owner, so
 * `userId` is accepted to satisfy the interface and ignored.
 */
export const createSingleUserTaskService = (): TaskService =>
  createStoreTaskService(async () => getTaskStore());
