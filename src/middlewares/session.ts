import type { AutoChatActionFlavor } from '@grammyjs/auto-chat-action';
import { type Context, type SessionFlavor, session } from 'grammy';
import type { EditableField } from '../core/types.js';

export type { CalendarOpSession } from '../core/types.js';

// --- EditScene state ---

export interface EditSceneState {
  active: boolean;
  taskIdx: number;
  field?: EditableField;
}

// --- Session types ---

export interface SessionData {
  editScene?: EditSceneState;
  awaitingAdd?: boolean;
}

export type BotContext = Context &
  SessionFlavor<SessionData> &
  AutoChatActionFlavor;

// --- grammy session middleware ---

export const sessionMiddleware = session<SessionData, BotContext>({
  initial: () => ({}),
});
