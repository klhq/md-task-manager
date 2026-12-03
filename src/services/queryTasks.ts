import type { Metadata, TaskData } from '../core/types.js';
import { getTaskStore } from './storage/factory.js';

export const queryTasks = async (): Promise<{
  metadata: Metadata;
  taskData: TaskData;
}> => {
  const provider = getTaskStore();
  return provider.queryTasks();
};
