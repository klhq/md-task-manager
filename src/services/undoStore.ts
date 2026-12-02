import type { Metadata, TaskData } from '../core/types.js';

/** The task list as it was before a save, enough to put it back. */
export interface UndoSnapshot {
  taskData: TaskData;
  metadata: Metadata;
}

/**
 * Keeps one snapshot per user. Setting a snapshot replaces the earlier one, so
 * undo is single level. A store may drop a snapshot after a time to live.
 */
export interface UndoStore {
  set(userId: number, snapshot: UndoSnapshot): Promise<void>;
  get(userId: number): Promise<UndoSnapshot | undefined>;
  clear(userId: number): Promise<void>;
}

const DEFAULT_TTL_SECONDS = 300;

/**
 * In-process store for the OSS bot. Snapshots are copied on the way in and on
 * the way out, so neither the caller nor the store can change the other's
 * data. They are lost on restart, which is fine for a five-minute undo.
 */
export const createInMemoryUndoStore = ({
  ttlSeconds = DEFAULT_TTL_SECONDS,
}: {
  ttlSeconds?: number;
} = {}): UndoStore => {
  const entries = new Map<
    number,
    { snapshot: UndoSnapshot; expiresAt: number }
  >();

  return {
    set: async (userId, snapshot) => {
      entries.set(userId, {
        snapshot: structuredClone(snapshot),
        expiresAt: Date.now() + ttlSeconds * 1000,
      });
    },
    get: async (userId) => {
      const entry = entries.get(userId);
      if (!entry) return undefined;
      if (Date.now() >= entry.expiresAt) {
        entries.delete(userId);
        return undefined;
      }
      return structuredClone(entry.snapshot);
    },
    clear: async (userId) => {
      entries.delete(userId);
    },
  };
};
