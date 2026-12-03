import { Command } from '../core/config.js';
import type { BotContext } from '../middlewares/session.js';
import type { TaskService } from '../services/taskService.js';
import type { UndoStore } from '../services/undoStore.js';
import { logAndReplyError } from '../utils/index.js';

const FAILED_MESSAGE = '❌ Failed to undo. Please try again.';

/**
 * Puts back the state that was kept before the sender's last change. The
 * restore is saved with `skipUndo`, so it does not record a snapshot of its
 * own, and the snapshot is only dropped once the restore has been saved. A
 * failed restore can therefore be tried again.
 */
export const createUndoCommand =
  ({ tasks, undo }: { tasks: TaskService; undo: UndoStore }) =>
  async (ctx: BotContext) => {
    try {
      ctx.chatAction = 'typing';
      const userId = ctx.from!.id;

      const snapshot = await undo.get(userId);
      if (!snapshot) {
        return ctx.reply('🔄 Nothing to undo.');
      }

      const saved = await tasks.save(
        userId,
        snapshot.taskData,
        snapshot.metadata,
        { skipUndo: true },
      );
      if (!saved) {
        return ctx.reply(FAILED_MESSAGE);
      }

      await undo.clear(userId);
      await ctx.reply('✅ Last action undone.');
    } catch (error) {
      await logAndReplyError(ctx, Command.UNDO, error, FAILED_MESSAGE);
    }
  };
