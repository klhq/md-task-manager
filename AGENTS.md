# Agent Guide: MD Task Manager

A Telegram bot that keeps tasks in a Markdown table on GitHub (or in Notion or Google Sheets), parses them with an AI model and syncs them with Google Calendar.

**Stack**: TypeScript, Bun, Hono, grammY, Vercel AI SDK. **Deployment**: Vercel (serverless). **License**: BUSL-1.1.

## Commands

| Command | What it does |
| :-- | :-- |
| `bun run dev` | Local dev server with hot reload |
| `bun run test` | `bun test`, with the test files next to the code as `*.test.ts` |
| `bun run build` | Type-check (`tsc --noEmit`) |
| `bun run build:dist` | Compile `src` to `dist` with `tsconfig.build.json`, the files Node loads |
| `bun run lint`, `lint:fix`, `format` | Biome |

Before you finish a change, run `bun test`, `bun run lint` and `bun run build`.

## Tests

- Write the test first, check that it fails for the reason you expect, and check each new test by breaking the code it protects.
- `src/testUtils/fakes.ts` has a fake grammY context, a fake store and a recording `TaskService`. A command test runs the real command and `TaskService` on top of the fake storage.
- `mock.module` stays active after the file that calls it. Restore the real module in `afterAll`.
- `recordRegistrations` (in `testUtils`) reads which commands, callbacks and mounts a bot registers, and `src/botRegistrations.test.ts` pins them.

## Code standards

- Strict TypeScript with `NodeNext` resolution. Local imports **must** end in `.js`. Avoid `any`.
- Biome sets the format: single quotes, semicolons, 2 spaces, 80 columns.
- Files and directories are `camelCase`, types `PascalCase`, constants `UPPER_SNAKE_CASE`.
- Never `console.log`. Use `logger` from `core/logger.js`, for example `logger.infoWithContext({ op: 'OP_NAME', message })`.
- Catch errors in a command and answer the user with a short message (`logAndReplyError` in `utils/index.ts`).

## Structure

```
src/
├── app.ts, dev.ts   # HTTP entry points
├── bot.ts           # grammY bot: middleware, scenes, commands
├── container.ts     # builds the services once
├── actions/         # callback query handlers
├── clients/         # GitHub, Notion, Google and AI wrappers
├── commands/        # one factory per command
├── core/            # config, types, logger
├── middlewares/     # allowlist, session, webhook and cron checks
├── routes/          # HTTP routes
├── scenes/          # multi-step conversations
├── services/        # task service, stores, push processing, undo, calendar
├── utils/           # helpers and validators
└── views/           # formatted replies (MarkdownV2)
```

### Services are injected

Commands, actions and scenes are factories that take what they use, for example `createListCommand({ tasks })`. `container.ts` builds the services once. `createTaskCommands` (`commands/registerTaskCommands.ts`) builds the shared commands and returns the scenes and a `register(composer)` function that `bot.ts` calls. Do not import `queryTasks` or `saveTasks` from a command.

- `TaskService` (`services/taskService.ts`): `query(userId)` and `save(userId, tasks, metadata, options?)`. It asks the store that a `StoreResolver` returns. `createSingleUserTaskService()` ignores `userId`, because this bot has one owner.
- Stores (`services/storage/`): `GitHubTaskStore`, `NotionTaskStore` and `GoogleSheetsTaskStore` implement `TaskStore`. `saveRules.ts` holds the rules every store applies before it saves.
- `CalendarOpsStore`, `CalendarProviders`, `DueUsers`: the pending calendar operations, the calendar a user writes to, and who gets the daily reminder.
- `UndoStore` and `createUndoTaskService`: before each save the decorator keeps the state it replaces, and `/undo` restores it.
- Optional hooks (`recordCompletion` on `createCompleteCommand`, `onTimezoneSet` on `createTimezoneCommands`) are for a host that needs more. This bot passes none.

A package `exports` map in `package.json` lets other code import `core`, `clients`, `services`, `views`, `commands`, `actions`, `scenes`, `routes`, `middlewares`, `utils` and `testUtils` by name. Each entry names the `.ts` source for `types` and `bun`, and the compiled file under `dist/` for `default`, which Node follows. `src/exports.test.ts` checks it.

## Adding a command

1. Write the factory in `src/commands/` and its test next to it.
2. Add it to the `Command` object and the `COMMANDS` record in `src/core/config.ts`.
3. Register it in `createTaskCommands`, and add its name to `src/botRegistrations.test.ts`.
4. Put its text in `src/views/`.
5. Update `README.md` if an environment variable changes, and this file if the structure changes.
