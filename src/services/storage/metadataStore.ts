import type { Metadata } from '../../core/types.js';

/**
 * Where a task store keeps the metadata it has no place for in its own
 * format. A store is built for one user, so none of these take a user id.
 * oss keeps nothing (`envMetadataStore`). Pro keeps it in the `users` table.
 */
export interface MetadataStore {
  /** The stored metadata. A store overrides the fields it can read itself. */
  get(): Promise<Metadata>;
  /** Called after the tasks were written. */
  set(metadata: Metadata): Promise<void>;
  /** Called after a store set up its target for the first time. */
  init(): Promise<void>;
}

/** The single-user default: the timezone comes from `TIMEZONE`, nothing is kept. */
export const envMetadataStore: MetadataStore = {
  get: async () => ({
    timezone: process.env.TIMEZONE || 'UTC',
    last_synced: new Date().toISOString(),
  }),
  set: async () => {},
  init: async () => {},
};
