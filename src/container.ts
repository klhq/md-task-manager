import { createSingleUserTaskService } from './services/taskService.js';

/**
 * Composition root for the OSS bot. The bot, the HTTP routes and any other
 * entry point share this one TaskService.
 */
export const tasks = createSingleUserTaskService();
