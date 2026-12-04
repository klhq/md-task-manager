import { ALLOWED_USERS } from './core/config.js';
import { createInMemoryCalendarOpsStore } from './services/calendarOpsStore.js';
import { createSingleUserCalendarProviders } from './services/calendarProviders.js';
import { createSingleUserDueUsers } from './services/dueUsers.js';
import { createPushProcessor } from './services/pushProcessor.js';
import { createEnvPushSubscribers } from './services/pushSubscribers.js';
import { createSingleUserTaskService } from './services/taskService.js';
import { createInMemoryUndoStore } from './services/undoStore.js';
import { createUndoTaskService } from './services/undoTaskService.js';

/**
 * Composition root for the OSS bot. The bot, the HTTP routes and any other
 * entry point share this one TaskService, this one CalendarOpsStore and this
 * one UndoStore. Every save made through `tasks` keeps the state it replaces
 * in `undo`, and the /undo command reads it back from there.
 */
export const undo = createInMemoryUndoStore();
export const tasks = createUndoTaskService(createSingleUserTaskService(), undo);
export const calendarOps = createInMemoryCalendarOpsStore();
export const calendarProviders = createSingleUserCalendarProviders();
export const dueUsers = createSingleUserDueUsers(ALLOWED_USERS);

/** Turns a push to the task file into a message for the owner. */
export const pushProcessor = createPushProcessor({
  subscribers: createEnvPushSubscribers(),
  calendarOps,
});
