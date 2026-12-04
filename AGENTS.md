# Agent Guide: MD Task Manager

This document serves as the primary instruction manual for AI agents and developers working on the `md-task-manager` repository. It outlines the project structure, development workflows, code standards, and architectural constraints.

## 1. Project Overview

**Stack**: TypeScript, Bun, Hono, grammY (Telegram Bot).
**Deployment**: Vercel (Serverless).
**Database**: GitHub Markdown File (No SQL/NoSQL DB).
**AI**: Google Gemini (via `@google/genai`).

## 2. Environment & Setup

- **Runtime & Package Manager**: Bun.
- **Module System**: ESM (`type: "module"`).

### Installation

```bash
bun install
```

## 3. Development Commands

| Command             | Description                            | Notes                                          |
| :------------------ | :------------------------------------- | :--------------------------------------------- |
| `bun run dev`       | Start local dev server with hot-reload | Uses `bun --watch`. Best for active development. |
| `bun run build`     | Type-check the project                 | Uses `tsc --noEmit`. No output emitted.        |
| `bun run build:dist` | Compile `src` to `dist`               | Uses `tsconfig.build.json`. Node loads these files. |
| `bun run start`     | Run the app directly                   | Runs `bun run src/app.ts`.                     |
| `bun run test`      | Run the test suite                     | Uses `bun test`.                               |
| `bun run lint`      | Run Biome                              | Checks for code quality issues.                |
| `bun run lint:fix`  | Fix Biome errors                       | Automatically fixes fixable issues.            |
| `bun run format`    | Format with Biome                      | Formats all source files.                      |

### Testing

**Status**: Automated tests run with `bun test`. Test files sit next to the code as `*.test.ts`.

- **Verification**: Run `bun test`, `bun run lint` and `bun run build`.
- **Single Test**: `bun test src/commands/list.test.ts`.
- **Fakes**: `src/testUtils/fakes.ts` has a fake grammY context, a fake store and a recording `TaskService`. Command tests run the real command, `TaskService` and `queryTasks` on top of the fake storage.
- **Module mocks**: `mock.module` stays active after the test file that calls it. Restore the real module in `afterAll`.
- **Agent Action**: Write the test first, make sure it fails for the reason you expect, and check each new test by breaking the code it protects.

## 4. Code Standards & Style

### TypeScript Configuration

- **Strict Mode**: Enabled. No implicit `any`.
- **Module Resolution**: `NodeNext`.
- **Extensions**: **MUST** use `.js` extension for local imports (e.g., `import { x } from './utils.js'`).
- **Type Safety**: Avoid `as any`. Use strict typing for all interfaces.

### Formatting (Prettier)

- **Quotes**: Single quotes (`'`).
- **Semi**: Yes.
- **Trailing Comma**: All (ES5+).
- **Width**: 80 characters.
- **Indentation**: 2 spaces.

### Naming Conventions

- **Files**: `camelCase.ts` (e.g., `markdownParser.ts`, `syncView.ts`).
- **Directories**: `camelCase` (e.g., `src/services`, `src/views`).
- **Variables/Functions**: `camelCase`.
- **Types/Interfaces**: `PascalCase` (e.g., `Task`, `Metadata`).
- **Constants**: `UPPER_SNAKE_CASE` (e.g., `TABLE_COLUMNS`).

### Error Handling

- **Logging**: **NEVER** use `console.log` or `console.error`.
  - **Use**: `import logger from '../core/logger.js';`
  - **Pattern**: `logger.infoWithContext({ op: 'OP_NAME', message: '...' })`.
- **User Feedback**: Catch errors and reply to the user with a friendly message.
- **Exceptions**: Custom errors should be typed or handled explicitly.

## 5. Architecture & Structure

The codebase is organized into modular layers to separate concerns:

```
src/
├── app.ts          # Application entry point & Middleware setup
├── clients/        # External API Wrappers (GitHub, Gemini, Google Calendar)
├── commands/       # Telegram Command Handlers (/add, /list, etc.)
├── core/           # Core Configuration, Types, Logger
├── middlewares/    # Express/Telegraf Middlewares (Auth, Webhooks)
├── services/       # Business Logic (Markdown Parsing, Task Querying)
├── utils/          # Shared Helpers & Validators
└── views/          # Presentation Layer (Response Formatting)
```

### Services are injected

Commands, actions and scenes are factories that take the services they use, for example `createListCommand({ tasks })` and `createRemoveCommand({ tasks, calendarOps })`. `src/container.ts` builds the services once and `src/bot.ts` passes them in. Do not import `queryTasks` or `saveTasks` from a command.

- `TaskService` (`services/taskService.ts`): `query(userId)` and `save(userId, tasks, metadata, options?)`. `createSingleUserTaskService()` ignores `userId`, because this bot has one owner.
- `CalendarOpsStore` (`services/calendarOpsStore.ts`): the calendar operations waiting for the user to confirm.
- `CalendarProviders` (`services/calendarProviders.ts`): `get(userId)` returns the calendar the confirmation action writes to, or `undefined` when none is connected. `createSingleUserCalendarProviders()` returns the one Google calendar for every user.
- `DueUsers` (`services/dueUsers.ts`): `(now) => Promise<number[]>`, the users the daily reminder goes to. `createSingleUserDueUsers(ALLOWED_USERS)` returns the first allowed user.
- Hooks that only another bot needs are optional factory arguments: `recordCompletion` on `createCompleteCommand` and `onTimezoneSet` on `createTimezoneCommands`. This bot passes none.
- `UndoStore` (`services/undoStore.ts`) and `createUndoTaskService` (`services/undoTaskService.ts`): before each save the decorator keeps the state it replaces, and `/undo` restores it. The in-memory store keeps one snapshot per user for 300 seconds.

A package `exports` map in `package.json` lets other code import `core`, `clients`, `services`, `views`, `commands`, `actions`, `scenes`, `routes` and `testUtils` by name. Test files are excluded (`./<dir>/*.test` is `null`). Each entry names the `.ts` source for `types` and `bun`, and the compiled file under `dist/` for `default`, which is what Node follows. Run `bun run build:dist` before importing a package entry from Node. `src/exports.test.ts` checks it.

### Key Components

- **Views**: Located in `src/views/`. Contains pure functions that return formatted strings (MarkdownV2).
  - `generalView.ts`: General bot messages.
  - `syncView.ts`: GitHub Sync notifications.
- **Services**: Located in `src/services/`. Contains the core logic.
  - `markdownParser.ts`: Parses the task table.
  - `storage/`: The stores, one per format (`GitHubTaskStore`, `NotionTaskStore`, `GoogleSheetsTaskStore`), the `TaskStore` interface, and `factory.ts`, which builds the store that the environment describes.
  - `taskService.ts`: The `TaskService` that the commands use. It asks the store that a `StoreResolver` returns.
  - `pushProcessor.ts` & `pushSubscribers.ts`: Turn a push to the task file into a message for the owner.

## 6. Development Rules for Agents

1.  **Imports**: Always check for the `.js` extension in imports. The build will fail without it.
2.  **Linting**: Run `bun run lint` after making changes to ensure no regressions.
3.  **Refactoring**:
    - If moving files, update imports using `sed` or `ast-grep`.
    - Ensure file naming follows `camelCase`.
4.  **New Features**:
    - Add new commands to `src/commands/` as a factory that takes its services.
    - Register them in `src/bot.ts` with the services from `src/container.ts`.
    - Add localized strings to `src/views/`.
5.  **Documentation**:
    - Update `README.md` if environment variables change.
    - Update this file (`AGENTS.md`) if architecture changes.

## 7. Configuration Reference

| File            | Purpose                                 |
| :-------------- | :-------------------------------------- |
| `package.json`  | Scripts and dependencies.               |
| `tsconfig.json` | TS compiler options (ES2020, NodeNext). |
| `eslint.config.mjs` | Linting rules (TS + Prettier).     |
| `.prettierrc`   | Formatting rules.                       |
| `.env.example`  | Template for environment variables.     |

---

**Note**: This project follows the **Business Source License (BUSL-1.1)**.
