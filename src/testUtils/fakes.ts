import { mock } from 'bun:test';
import type { Composer } from 'grammy';
import type { Metadata, Task, TaskData } from '../core/types.js';
import type { BotContext } from '../middlewares/session.js';
import type {
  CalendarEvent,
  CalendarProviders,
} from '../services/calendarProviders.js';
import type { IStorageProvider } from '../services/storage/types.js';
import type { SaveOptions, TaskService } from '../services/taskService.js';

export interface FakeReply {
  text: string;
  options?: {
    parse_mode?: string;
    reply_markup?: unknown;
  };
}

interface FakeCtxInit {
  text?: string;
  callbackData?: string;
  userId?: number;
  session?: Record<string, unknown>;
  /**
   * Makes a reply fail, as when Telegram rejects a message (for example one
   * with broken MarkdownV2). A failed reply is not recorded in `replies`.
   */
  failReplyWhen?: (text: string, options?: FakeReply['options']) => boolean;
  /**
   * Makes a reply take this many milliseconds to reach Telegram. It is only
   * recorded in `replies` once that time has passed. A handler that does not
   * wait for its reply returns first and leaves `replies` empty, which is what
   * happens on Vercel when the function ends before the reply is sent.
   */
  replyDelayMs?: number;
}

/**
 * Minimal grammY context. `text: undefined` models an update with no text
 * message. `callbackData` models a callback query. Every reply, callback
 * answer and message edit is recorded in order so tests can assert on it.
 */
export const createFakeCtx = ({
  text,
  callbackData,
  userId = 1,
  session = {},
  failReplyWhen,
  replyDelayMs = 0,
}: FakeCtxInit = {}) => {
  const replies: FakeReply[] = [];
  const edits: string[] = [];
  const markupEdits: unknown[] = [];
  const deletions: number[] = [];
  const answers: number[] = [];
  const fakeSession: Record<string, unknown> = { ...session };
  const update =
    callbackData !== undefined
      ? { update_id: 1, callback_query: { data: callbackData } }
      : text !== undefined
        ? { update_id: 1, message: { text } }
        : { update_id: 1 };
  const ctx = {
    from: { id: userId },
    update,
    message: text === undefined ? undefined : { text },
    callbackQuery:
      callbackData === undefined ? undefined : { data: callbackData },
    session: fakeSession,
    chatAction: undefined as unknown,
    reply: async (replyText: string, options?: FakeReply['options']) => {
      if (failReplyWhen?.(replyText, options)) {
        throw new Error("Bad Request: can't parse entities");
      }
      if (replyDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, replyDelayMs));
      }
      replies.push({ text: replyText, options });
      return {};
    },
    editMessageText: async (editText: string) => {
      edits.push(editText);
      return {};
    },
    editMessageReplyMarkup: async (markup: unknown) => {
      markupEdits.push(markup);
      return {};
    },
    deleteMessage: async () => {
      deletions.push(1);
      return true;
    },
    answerCallbackQuery: async () => {
      answers.push(1);
      return true;
    },
  };
  return {
    ctx: ctx as unknown as BotContext,
    replies,
    edits,
    markupEdits,
    deletions,
    answers,
    session: fakeSession,
  };
};

export const createTask = (overrides: Partial<Task> = {}): Task => ({
  name: 'Buy milk',
  completed: false,
  tags: [],
  ...overrides,
});

interface FakeStorageState {
  metadata: Metadata;
  taskData: TaskData;
}

/**
 * In-memory storage provider. Reads return copies, so a command only changes
 * stored state when it calls saveTasks, as with a real provider.
 */
export const createFakeStorage = () => {
  let state: FakeStorageState = emptyState();
  let failure: Error | undefined;
  const saves: FakeStorageState[] = [];

  const provider: IStorageProvider = {
    queryTasks: async () => {
      if (failure) throw failure;
      return structuredClone(state);
    },
    saveTasks: async (taskData, metadata) => {
      if (failure) throw failure;
      saves.push(structuredClone({ taskData, metadata }));
      state = structuredClone({ taskData, metadata });
      return true;
    },
    initTasks: async () => undefined,
  };

  return {
    provider,
    saves,
    seed: (seed: {
      uncompleted?: Task[];
      completed?: Task[];
      metadata?: Metadata;
    }) => {
      state = {
        taskData: {
          uncompleted: seed.uncompleted ?? [],
          completed: seed.completed ?? [],
        },
        metadata: seed.metadata ?? {},
      };
    },
    failWith: (error: Error) => {
      failure = error;
    },
    reset: () => {
      state = emptyState();
      failure = undefined;
      saves.length = 0;
    },
  };
};

function emptyState(): FakeStorageState {
  return { metadata: {}, taskData: { uncompleted: [], completed: [] } };
}

type FakeStorage = ReturnType<typeof createFakeStorage>;

const FACTORY_MODULE = '../services/storage/factory.js';

/**
 * Replace the storage factory so the real queryTasks/saveTasks run against a
 * fake provider. mock.module outlives the test file that calls it, so the
 * caller must run restoreStorageFactory in afterAll. Import the command under
 * test with `await import(...)` after this call.
 */
export const installFakeStorage = async (): Promise<FakeStorage> => {
  const fake = createFakeStorage();
  const real = { ...(await import(FACTORY_MODULE)) };
  realFactory = real;
  mock.module(FACTORY_MODULE, () => ({
    ...real,
    getStorageProvider: () => fake.provider,
  }));
  return fake;
};

let realFactory: Record<string, unknown> | undefined;

export const restoreStorageFactory = () => {
  if (!realFactory) return;
  const real = realFactory;
  mock.module(FACTORY_MODULE, () => real);
  realFactory = undefined;
};

interface RecordedSave {
  userId: number;
  taskData: TaskData;
  metadata: Metadata;
  options?: SaveOptions;
}

/**
 * TaskService that keeps state in memory and records which userId each call
 * used. Use it to check that a command forwards ctx.from.id.
 */
export const createRecordingTaskService = (
  seed: { uncompleted?: Task[]; completed?: Task[]; metadata?: Metadata } = {},
) => {
  let state: FakeStorageState = {
    taskData: {
      uncompleted: seed.uncompleted ?? [],
      completed: seed.completed ?? [],
    },
    metadata: seed.metadata ?? {},
  };
  const queries: number[] = [];
  const saves: RecordedSave[] = [];

  const service: TaskService = {
    query: async (userId) => {
      queries.push(userId);
      return structuredClone(state);
    },
    save: async (userId, taskData, metadata, options) => {
      saves.push(structuredClone({ userId, taskData, metadata, options }));
      state = structuredClone({ taskData, metadata });
      return true;
    },
  };

  return { service, queries, saves };
};

/**
 * CalendarProviders whose calendar holds `events` (or the events of each user,
 * when it is a function). It records every window the bot asked about, and a
 * calendar that cannot be read when `error` is set. `connected: false` gives
 * a user with no calendar.
 */
export const createFakeCalendarProviders = ({
  events = [],
  error,
  connected = true,
}: {
  events?: CalendarEvent[] | ((userId: number) => CalendarEvent[]);
  error?: Error;
  connected?: boolean;
} = {}) => {
  const listCalls: Array<{ userId: number; start: Date; end: Date }> = [];
  const providers: CalendarProviders = {
    get: async (userId) =>
      connected
        ? {
            createEvent: async () => 'evt-new',
            updateEvent: async (eventId) => eventId,
            deleteEvent: async () => true,
            listEvents: async (start, end) => {
              listCalls.push({ userId, start, end });
              if (error) throw error;
              return typeof events === 'function' ? events(userId) : events;
            },
          }
        : undefined,
  };
  return { providers, listCalls };
};

/** Run a grammY composer against a fake ctx. Returns whether next() was called. */
export const runComposer = async (
  composer: Composer<BotContext>,
  ctx: BotContext,
) => {
  let nextCalled = false;
  await composer.middleware()(ctx, async () => {
    nextCalled = true;
  });
  return nextCalled;
};
