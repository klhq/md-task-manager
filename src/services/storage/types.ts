import type { Metadata, TaskData } from '../../core/types.js';

export interface TaskStore {
  queryTasks(): Promise<{ metadata: Metadata; taskData: TaskData }>;
  saveTasks(tasks: TaskData, metadata: Metadata): Promise<boolean>;
  initTasks(): Promise<string | undefined>;
}
