import {
  archivePage,
  createPage,
  fetchAllDatabasePages,
  type NotionDatabasePropertySchema,
  type NotionPageResponse,
  retrieveDatabase,
  updateDatabaseSchema,
  updatePageProperties,
} from '../../clients/notion.js';
import logger from '../../core/logger.js';
import type { Metadata, Priority, Task, TaskData } from '../../core/types.js';
import { validateTask } from '../../utils/validators.js';
import { envMetadataStore, type MetadataStore } from './metadataStore.js';
import { activeTags, assertSavable, stampMetadata } from './saveRules.js';
import type { IStorageProvider } from './types.js';

export interface NotionStoreParams {
  databaseId: string;
  accessToken: string;
  /** Where the metadata is kept. Left out, the environment supplies it. */
  metadata?: MetadataStore;
  /** Named in the log lines. */
  userId?: number | string;
  /**
   * The key of the title property when the database schema has none. A real
   * Notion database always has one, so only fakes reach this.
   */
  defaultTitleKey?: string;
}

export const REQUIRED_NOTION_PROPERTIES: Record<
  string,
  NotionDatabasePropertySchema
> = {
  Completed: { checkbox: {} },
  Date: { date: {} },
  Time: { rich_text: {} },
  Duration: { rich_text: {} },
  Priority: {
    select: {
      options: [
        { name: 'low', color: 'blue' },
        { name: 'medium', color: 'yellow' },
        { name: 'high', color: 'orange' },
        { name: 'urgent', color: 'red' },
      ],
    },
  },
  Tags: { multi_select: {} },
  Description: { rich_text: {} },
  Link: { url: {} },
  'Calendar Event ID': { rich_text: {} },
  Log: { rich_text: {} },
  'Recurrence Rule': { rich_text: {} },
};

export const parseNotionPageToTask = (
  page: NotionPageResponse,
): Task | null => {
  const props = page.properties;
  if (!props) return null;

  const titleProp =
    Object.values(props).find((p) => p.type === 'title') ||
    props['Task Name'] ||
    props.Task ||
    props.Name ||
    props.name ||
    props.title;

  const name =
    titleProp?.title
      ?.map((t) => t.plain_text || t.text?.content || '')
      .join('')
      .trim() || '';

  if (!name) {
    return null;
  }

  // Check checkbox Completed or Status property (e.g. 'Done', 'Complete')
  const statusName = (
    props.Status?.select?.name ||
    (props.Status as unknown as { status?: { name?: string } })?.status?.name ||
    ''
  ).toLowerCase();
  const isStatusDone =
    statusName === 'done' ||
    statusName === 'completed' ||
    statusName === 'complete';
  const completed = Boolean(props.Completed?.checkbox || isStatusDone);

  const dateRaw = props.Date?.date?.start;
  const date = dateRaw ? dateRaw.split('T')[0] : undefined;

  const time =
    props.Time?.rich_text
      ?.map((t) => t.plain_text || t.text?.content || '')
      .join('')
      .trim() || undefined;

  const duration =
    props.Duration?.rich_text
      ?.map((t) => t.plain_text || t.text?.content || '')
      .join('')
      .trim() || undefined;

  const rawPriority =
    props.Priority?.select?.name?.toLowerCase().trim() || undefined;
  const priority =
    rawPriority && ['urgent', 'high', 'medium', 'low'].includes(rawPriority)
      ? (rawPriority as Priority)
      : undefined;

  const tags =
    props.Tags?.multi_select && props.Tags.multi_select.length > 0
      ? props.Tags.multi_select.map((opt) => opt.name)
      : [];

  const description =
    props.Description?.rich_text
      ?.map((t) => t.plain_text || t.text?.content || '')
      .join('')
      .trim() || undefined;

  const link =
    props.Link?.url ||
    (props.Link?.rich_text
      ? props.Link.rich_text
          .map((t) => t.plain_text || t.text?.content || '')
          .join('')
          .trim()
      : undefined) ||
    undefined;

  const calendarEventId =
    props['Calendar Event ID']?.rich_text
      ?.map((t) => t.plain_text || t.text?.content || '')
      .join('')
      .trim() || undefined;

  const log =
    props.Log?.rich_text
      ?.map((t) => t.plain_text || t.text?.content || '')
      .join('')
      .trim() || undefined;

  const recurrenceRule =
    props['Recurrence Rule']?.rich_text
      ?.map((t) => t.plain_text || t.text?.content || '')
      .join('')
      .trim() || undefined;

  return {
    name,
    completed,
    date,
    time,
    duration,
    priority,
    tags,
    description,
    link,
    calendarEventId,
    log,
    recurrenceRule,
  };
};

export interface NotionPagePropertyInput {
  [key: string]: unknown;
  'Task Name'?: { title: { text: { content: string } }[] };
  Task?: { title: { text: { content: string } }[] };
  Completed: { checkbox: boolean };
  Date: { date: { start: string } | null };
  Time: { rich_text: { text: { content: string } }[] };
  Duration: { rich_text: { text: { content: string } }[] };
  Priority: { select: { name: string } | null };
  Tags: { multi_select: { name: string }[] };
  Description: { rich_text: { text: { content: string } }[] };
  Link: { url: string | null };
  'Calendar Event ID': { rich_text: { text: { content: string } }[] };
  Log: { rich_text: { text: { content: string } }[] };
  'Recurrence Rule': { rich_text: { text: { content: string } }[] };
}

export const buildNotionProperties = (
  task: Task,
  titleKey = 'Task Name',
): NotionPagePropertyInput => {
  return {
    [titleKey]: {
      title: [{ text: { content: task.name } }],
    },
    Completed: {
      checkbox: Boolean(task.completed),
    },
    Date: task.date ? { date: { start: task.date } } : { date: null },
    Time: {
      rich_text: task.time ? [{ text: { content: task.time } }] : [],
    },
    Duration: {
      rich_text: task.duration ? [{ text: { content: task.duration } }] : [],
    },
    Priority: task.priority
      ? { select: { name: task.priority } }
      : { select: null },
    Tags: {
      multi_select: (task.tags || [])
        .filter((t) => Boolean(t?.trim()))
        .map((name) => ({ name: name.trim() })),
    },
    Description: {
      rich_text: task.description
        ? [{ text: { content: task.description } }]
        : [],
    },
    Link: {
      url: task.link || null,
    },
    'Calendar Event ID': {
      rich_text: task.calendarEventId
        ? [{ text: { content: task.calendarEventId } }]
        : [],
    },
    Log: {
      rich_text: task.log ? [{ text: { content: task.log } }] : [],
    },
    'Recurrence Rule': {
      rich_text: task.recurrenceRule
        ? [{ text: { content: task.recurrenceRule } }]
        : [],
    },
  };
};

export class NotionTaskStore implements IStorageProvider {
  private databaseId: string;
  private accessToken: string;
  private metadata: MetadataStore;
  private userId: number | string | undefined;
  private defaultTitleKey: string;

  constructor(params: NotionStoreParams) {
    this.databaseId = params.databaseId;
    this.accessToken = params.accessToken;
    this.metadata = params.metadata ?? envMetadataStore;
    this.userId = params.userId;
    this.defaultTitleKey = params.defaultTitleKey ?? 'Task Name';
  }

  async queryTasks(): Promise<{
    metadata: Metadata;
    taskData: TaskData;
  }> {
    try {
      const stored = await this.metadata.get();
      const pages = await fetchAllDatabasePages(
        this.databaseId,
        this.accessToken,
      );

      const activePages = pages.filter((p) => !p.archived);
      const allTasks: Task[] = [];

      for (const page of activePages) {
        const task = parseNotionPageToTask(page);
        if (task) {
          allTasks.push(task);
        }
      }

      allTasks.forEach((task, index) => {
        const result = validateTask(task);
        if (!result.valid) {
          logger.warnWithContext({
            userId: this.userId,
            op: 'VALIDATE_TASKS_NOTION',
            message: `Task at index ${index} ("${task.name}") has validation warnings: ${result.errors.join(', ')}`,
          });
        }
      });

      const completed = allTasks.filter((t) => t.completed);
      const uncompleted = allTasks.filter((t) => !t.completed);

      const metadata: Metadata = {
        ...stored,
        tags: activeTags({ uncompleted, completed }),
      };

      return {
        metadata,
        taskData: {
          completed,
          uncompleted,
        },
      };
    } catch (error) {
      logger.errorWithContext({
        userId: this.userId,
        op: 'NOTION_QUERY_TASKS',
        error,
      });
      throw new Error(
        `Failed to retrieve tasks from Notion: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  async saveTasks(tasks: TaskData, metadata: Metadata): Promise<boolean> {
    try {
      assertSavable(tasks, metadata, {
        userId: this.userId,
        op: 'VALIDATE_TASKS_NOTION',
      });
      stampMetadata(tasks, metadata);

      // 1. Fetch database schema to detect title property key and ensure schema exists
      const db = await retrieveDatabase(this.databaseId, this.accessToken);
      const existingProps = db.properties || {};

      const titleEntry = Object.entries(existingProps).find(
        ([, schema]) => schema.type === 'title',
      );
      const titleKey = titleEntry ? titleEntry[0] : this.defaultTitleKey;

      const missingProps: Record<string, NotionDatabasePropertySchema> = {};
      for (const [key, schema] of Object.entries(REQUIRED_NOTION_PROPERTIES)) {
        if (!existingProps[key]) {
          missingProps[key] = schema;
        }
      }

      if (Object.keys(missingProps).length > 0) {
        await updateDatabaseSchema(
          this.databaseId,
          missingProps,
          this.accessToken,
        );
        logger.infoWithContext({
          userId: this.userId,
          op: 'NOTION_SAVE_AUTO_SCHEMA',
          message: `Auto-provisioned ${Object.keys(missingProps).length} missing properties to Notion database`,
        });
      }

      // 2. Fetch remote active pages to sync minimal updates
      const remotePages = await fetchAllDatabasePages(
        this.databaseId,
        this.accessToken,
      );
      const remotePageMap = new Map<string, NotionPageResponse>();

      for (const page of remotePages) {
        if (page.archived) continue;
        const task = parseNotionPageToTask(page);
        if (task) {
          remotePageMap.set(task.name, page);
        }
      }

      const allTasks = [...tasks.uncompleted, ...tasks.completed];

      for (const task of allTasks) {
        const existingPage = remotePageMap.get(task.name);
        const properties = buildNotionProperties(task, titleKey);

        if (existingPage) {
          await updatePageProperties(
            existingPage.id,
            properties,
            this.accessToken,
          );
          remotePageMap.delete(task.name);
        } else {
          await createPage(
            {
              databaseId: this.databaseId,
              properties,
            },
            this.accessToken,
          );
        }
      }

      // Archive pages that are no longer in the task list
      for (const [_, removedPage] of remotePageMap) {
        await archivePage(removedPage.id, this.accessToken);
      }

      await this.metadata.set(metadata);

      logger.infoWithContext({
        userId: this.userId,
        op: 'NOTION_SAVE_TASKS',
        message: `Saved ${allTasks.length} tasks to Notion`,
      });

      return true;
    } catch (error) {
      logger.errorWithContext({
        userId: this.userId,
        op: 'NOTION_SAVE_TASKS',
        error,
      });
      throw new Error(
        `Failed to save tasks to Notion: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  async initTasks(): Promise<string | undefined> {
    try {
      const db = await retrieveDatabase(this.databaseId, this.accessToken);

      const existingProps = db.properties || {};
      const missingProps: Record<string, NotionDatabasePropertySchema> = {};

      for (const [key, schema] of Object.entries(REQUIRED_NOTION_PROPERTIES)) {
        if (!existingProps[key]) {
          missingProps[key] = schema;
        }
      }

      if (Object.keys(missingProps).length > 0) {
        await updateDatabaseSchema(
          this.databaseId,
          missingProps,
          this.accessToken,
        );
        logger.infoWithContext({
          userId: this.userId,
          op: 'NOTION_INIT_SCHEMA',
          message: `Added ${Object.keys(missingProps).length} missing properties to Notion database`,
        });
      }

      await this.metadata.init();

      logger.infoWithContext({
        userId: this.userId,
        op: 'NOTION_INIT_TASKS',
        message: 'Initialized Notion database schema',
      });
      return undefined;
    } catch (error) {
      logger.errorWithContext({
        userId: this.userId,
        op: 'NOTION_INIT_TASKS',
        error,
      });
      throw new Error(
        `Failed to initialize Notion storage: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }
}
