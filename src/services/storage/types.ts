import type { Metadata, TaskData } from '../../core/types.js';

export interface TaskStore {
  queryTasks(): Promise<{ metadata: Metadata; taskData: TaskData }>;
  saveTasks(tasks: TaskData, metadata: Metadata): Promise<boolean>;
  initTasks(): Promise<string | undefined>;
}

/**
 * Finds the store of a user. The OSS bot always returns the store its
 * environment describes. A multi-tenant host reads the connection of the user
 * and builds the store with that user's credentials and metadata.
 */
export type StoreResolver = (userId: number) => Promise<TaskStore>;
