import type { TaskService } from './taskService.js';
import type { UndoStore } from './undoStore.js';

/**
 * Wraps a TaskService so every save first keeps the state it is about to
 * replace. Keeping the snapshot is best effort: if the current state cannot be
 * read or the store fails, the save still goes ahead and there is nothing to
 * undo. A save with `skipUndo` (the undo itself) keeps nothing.
 */
export const createUndoTaskService = (
  inner: TaskService,
  store: UndoStore,
): TaskService => ({
  query: (userId) => inner.query(userId),
  save: async (userId, tasks, metadata, options) => {
    if (!options?.skipUndo) {
      try {
        await store.set(userId, await inner.query(userId));
      } catch {
        // Not being able to undo must not stop the user from saving.
      }
    }
    return inner.save(userId, tasks, metadata, options);
  },
});
