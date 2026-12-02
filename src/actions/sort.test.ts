import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import { Composer } from 'grammy';
import { Priority } from '../core/types.js';
import type { BotContext } from '../middlewares/session.js';
import {
  createFakeCtx,
  createRecordingTaskService,
  createTask,
  installFakeStorage,
  restoreStorageFactory,
  runComposer,
} from '../testUtils/fakes.js';

const storage = await installFakeStorage();
const { registerSortAction } = await import('./sort.js');
const { createSingleUserTaskService } = await import(
  '../services/taskService.js'
);

const buildComposer = (tasks = createSingleUserTaskService()) => {
  const composer = new Composer<BotContext>();
  registerSortAction(composer, { tasks });
  return composer;
};

beforeEach(() => storage.reset());
afterAll(() => restoreStorageFactory());

describe('sort action (characterization)', () => {
  it('cancels without touching storage', async () => {
    const { ctx, edits, answers } = createFakeCtx({
      callbackData: 'sort_cancel',
    });

    await runComposer(buildComposer(), ctx);

    expect(edits).toEqual(['❌ Sort cancelled.']);
    expect(answers).toHaveLength(1);
    expect(storage.saves).toHaveLength(0);
  });

  it('sorts pending tasks by priority, urgent first and unset last', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'Low', priority: Priority.LOW }),
        createTask({ name: 'Urgent', priority: Priority.URGENT }),
        createTask({ name: 'None' }),
        createTask({ name: 'High', priority: Priority.HIGH }),
      ],
    });
    const { ctx, edits } = createFakeCtx({ callbackData: 'sort_priority' });

    await runComposer(buildComposer(), ctx);

    expect(storage.saves[0].taskData.uncompleted.map((t) => t.name)).toEqual([
      'Urgent',
      'High',
      'Low',
      'None',
    ]);
    expect(edits).toEqual(['✅ Tasks sorted by priority. (4 tasks)']);
  });

  it('sorts pending tasks by date then time, with undated tasks last', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'B', date: '2026-06-16', time: '09:00' }),
        createTask({ name: 'Undated' }),
        createTask({ name: 'A', date: '2026-06-15' }),
        createTask({ name: 'C', date: '2026-06-16', time: '08:00' }),
      ],
    });
    const { ctx, edits } = createFakeCtx({ callbackData: 'sort_time' });

    await runComposer(buildComposer(), ctx);

    expect(storage.saves[0].taskData.uncompleted.map((t) => t.name)).toEqual([
      'A',
      'C',
      'B',
      'Undated',
    ]);
    expect(edits).toEqual(['✅ Tasks sorted by time. (4 tasks)']);
  });

  it('leaves completed tasks alone', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Pending' })],
      completed: [createTask({ name: 'Done', completed: true })],
    });
    const { ctx } = createFakeCtx({ callbackData: 'sort_priority' });

    await runComposer(buildComposer(), ctx);

    expect(storage.saves[0].taskData.completed.map((t) => t.name)).toEqual([
      'Done',
    ]);
  });

  it('ignores an unknown sort type', async () => {
    storage.seed({ uncompleted: [createTask()] });
    const { ctx, edits } = createFakeCtx({ callbackData: 'sort_banana' });

    await runComposer(buildComposer(), ctx);

    expect(storage.saves).toHaveLength(0);
    expect(edits).toEqual([]);
  });

  it('reports a failure when storage fails', async () => {
    storage.failWith(new Error('storage down'));
    const { ctx, edits } = createFakeCtx({ callbackData: 'sort_priority' });

    await runComposer(buildComposer(), ctx);

    expect(edits).toEqual(['❌ Failed to sort tasks. Please try again.']);
  });
});

describe('registerSortAction', () => {
  it('queries and saves for the user who pressed the button', async () => {
    const { service, queries, saves } = createRecordingTaskService({
      uncompleted: [createTask()],
    });
    const { ctx } = createFakeCtx({
      callbackData: 'sort_priority',
      userId: 42,
    });

    await runComposer(buildComposer(service), ctx);

    expect(queries).toEqual([42]);
    expect(saves.map((save) => save.userId)).toEqual([42]);
  });
});
