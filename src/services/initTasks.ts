import { getTaskStore } from './storage/factory.js';

export async function initTasks(): Promise<string | undefined> {
  const provider = getTaskStore();
  return provider.initTasks();
}
