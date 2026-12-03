import { getGitHubFileAccess } from '../../clients/github.js';
import {
  fetchFileContent,
  type GitHubFileAccess,
  saveFileContent,
} from '../../clients/githubFile.js';
import { getInitialContent } from '../../core/config.js';
import logger from '../../core/logger.js';
import type { Metadata, TaskData } from '../../core/types.js';
import {
  deserializeTaskMarkdown,
  serializeTaskMarkdown,
} from '../markdownParser.js';
import { envMetadataStore, type MetadataStore } from './metadataStore.js';
import { assertSavable, stampMetadata } from './saveRules.js';
import type { IStorageProvider } from './types.js';

export interface GitHubStoreOptions {
  /**
   * A copy of the metadata for a host that keeps one beside the file. The file
   * stays the source: it is never read from here, and a failed copy does not
   * fail a save. Left out, nothing is kept.
   */
  metadata?: MetadataStore;
  /** Named in the log lines. */
  userId?: number | string;
}

export class GitHubTaskStore implements IStorageProvider {
  private readonly metadata: MetadataStore;
  private readonly userId: number | string | undefined;

  /**
   * The file to use. Without one, the file in FILE_PATH is looked up when it is
   * first needed, so a missing FILE_PATH fails where it always did.
   */
  constructor(
    private readonly access?: GitHubFileAccess,
    options: GitHubStoreOptions = {},
  ) {
    this.metadata = options.metadata ?? envMetadataStore;
    this.userId = options.userId;
  }

  private fileAccess(): GitHubFileAccess {
    return this.access ?? getGitHubFileAccess();
  }

  async queryTasks(): Promise<{ metadata: Metadata; taskData: TaskData }> {
    let content: string;
    try {
      content = await fetchFileContent(this.fileAccess());
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes('Tasks file not found')
      ) {
        content = (await this.initTasks()) as string;
      } else {
        throw error;
      }
    }
    return deserializeTaskMarkdown(content);
  }

  async saveTasks(tasks: TaskData, metadata: Metadata): Promise<boolean> {
    assertSavable(tasks, metadata);

    const now = new Date();
    stampMetadata(tasks, metadata, now);
    const content = serializeTaskMarkdown(tasks, metadata);
    const commitMessage = `[bot] update - ${now.toISOString()}`;
    const saved = await saveFileContent(
      this.fileAccess(),
      content,
      commitMessage,
    );

    // The file is committed. A failed copy must not turn that into a failure.
    try {
      await this.metadata.set(metadata);
    } catch (error) {
      logger.warnWithContext({
        userId: this.userId,
        op: 'GITHUB_METADATA_COPY',
        error,
        message: 'The file was saved, but its metadata could not be copied',
      });
    }
    return saved;
  }

  async initTasks(): Promise<string> {
    const content = getInitialContent(new Date());
    try {
      await saveFileContent(this.fileAccess(), content, '[bot] init');
      logger.infoWithContext({
        userId: this.userId,
        op: 'INIT_TASKS_FILE',
        message: 'Created initial tasks file on GitHub',
      });
    } catch (saveError) {
      logger.warnWithContext({
        userId: this.userId,
        op: 'INIT_TASKS_FILE',
        error: saveError,
        message: 'Failed to save initial tasks file',
      });
    }
    return content;
  }
}
