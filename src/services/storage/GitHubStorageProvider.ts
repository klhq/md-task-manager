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
import { assertSavable, stampMetadata } from './saveRules.js';
import type { IStorageProvider } from './types.js';

export class GitHubStorageProvider implements IStorageProvider {
  /**
   * The file to use. Without one, the file in FILE_PATH is looked up when it is
   * first needed, so a missing FILE_PATH fails where it always did.
   */
  constructor(private readonly access?: GitHubFileAccess) {}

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
    return saveFileContent(this.fileAccess(), content, commitMessage);
  }

  async initTasks(): Promise<string> {
    const content = getInitialContent(new Date());
    try {
      await saveFileContent(this.fileAccess(), content, '[bot] init');
      logger.infoWithContext({
        op: 'INIT_TASKS_FILE',
        message: 'Created initial tasks file on GitHub',
      });
    } catch (saveError) {
      logger.warnWithContext({
        op: 'INIT_TASKS_FILE',
        error: saveError,
        message: 'Failed to save initial tasks file',
      });
    }
    return content;
  }
}
