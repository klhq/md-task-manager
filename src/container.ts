import { createAboutCommand } from './commands/about.js';
import { createWhatsnewCommand } from './commands/whatsnew.js';
import { ALLOWED_USERS } from './core/config.js';
import type { GitHubPushPayload } from './core/types.js';
import { LATEST_CHANGELOG, VERSION } from './generated/changelog.js';
import { createVerifyCron } from './middlewares/verifyCron.js';
import { createVerifyGithubWebhook } from './middlewares/verifyGithubWebhook.js';
import type { GitHubWebhookEventHandler } from './routes/githubWebhook.js';
import { createInMemoryCalendarOpsStore } from './services/calendarOpsStore.js';
import { createSingleUserCalendarProviders } from './services/calendarProviders.js';
import { createSingleUserDueUsers } from './services/dueUsers.js';
import { createPushProcessor, type PushBot } from './services/pushProcessor.js';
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

/** The oss bot takes pushes to its task file and no other event. */
export const verifyGithubWebhook = createVerifyGithubWebhook({
  events: ['push'],
});
export const githubWebhook: GitHubWebhookEventHandler<
  GitHubPushPayload,
  PushBot
> = (payload, _event, bot) => pushProcessor(payload, bot);

/** The check on /api/cron: the bearer token is CRON_SECRET. */
export const verifyCron = createVerifyCron();

/** /about and /whatsnew, with the version and the changelog of this package. */
export const aboutCommand = createAboutCommand({ version: VERSION });
export const whatsnewCommand = createWhatsnewCommand({
  latestChangelog: LATEST_CHANGELOG,
});
