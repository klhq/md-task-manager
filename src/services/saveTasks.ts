import type { Metadata, TaskData } from '../core/types.js';
import { getTaskStore } from './storage/factory.js';

export const saveTasks = async (
  tasks: TaskData,
  metadata: Metadata,
): Promise<boolean> => {
  const provider = getTaskStore();
  return provider.saveTasks(tasks, metadata);
};
