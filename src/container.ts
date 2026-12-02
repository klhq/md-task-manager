import { createInMemoryCalendarOpsStore } from './services/calendarOpsStore.js';
import { createSingleUserTaskService } from './services/taskService.js';

/**
 * Composition root for the OSS bot. The bot, the HTTP routes and any other
 * entry point share this one TaskService and this one CalendarOpsStore.
 */
export const tasks = createSingleUserTaskService();
export const calendarOps = createInMemoryCalendarOpsStore();
