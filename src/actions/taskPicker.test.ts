import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import { Composer } from 'grammy';
import type { BotContext } from '../middlewares/session.js';
import { createInMemoryCalendarOpsStore } from '../services/calendarOpsStore.js';
import {
  createFakeCtx,
  createRecordingTaskService,
  createTask,
  installFakeStorage,
  restoreStorageFactory,
  runComposer,
} from '../testUtils/fakes.js';

const storage = await installFakeStorage();
const { registerTaskPickerAction } = await import('./taskPicker.js');
const { createSingleUserTaskService } = await import(
  '../services/taskService.js'
);

type EnterEditScene = (ctx: BotContext, taskIdx: number) => Promise<void>;

const createEnterSpy = () => {
  const calls: number[] = [];
  const enterEditScene: EnterEditScene = async (_ctx, taskIdx) => {
    calls.push(taskIdx);
  };
  return { calls, enterEditScene };
};

const buildComposer = (
  options: {
    tasks?: ReturnType<typeof createSingleUserTaskService>;
    calendarOps?: ReturnType<typeof createInMemoryCalendarOpsStore>;
    enterEditScene?: EnterEditScene;
  } = {},
) => {
  const composer = new Composer<BotContext>();
  registerTaskPickerAction(composer, {
    tasks: options.tasks ?? createSingleUserTaskService(),
    calendarOps: options.calendarOps ?? createInMemoryCalendarOpsStore(),
    enterEditScene: options.enterEditScene ?? createEnterSpy().enterEditScene,
  });
  return composer;
};

beforeEach(() => storage.reset());
afterAll(() => restoreStorageFactory());

describe('task picker action (characterization)', () => {
  it('cancels without touching storage', async () => {
    const { ctx, edits } = createFakeCtx({
      callbackData: 'pick_complete_cancel',
    });

    await runComposer(buildComposer(), ctx);

    expect(edits).toEqual(['❌ Complete cancelled.']);
    expect(storage.saves).toHaveLength(0);
  });

  it('completes the picked pending task', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'Walk dog' }),
        createTask({ name: 'Buy milk' }),
      ],
      metadata: { timezone: 'UTC' },
    });
    const { ctx, edits } = createFakeCtx({
      callbackData: 'pick_complete_u_1',
    });

    await runComposer(buildComposer(), ctx);

    const saved = storage.saves[0].taskData.uncompleted;
    expect(saved[1].completed).toBe(true);
    expect(saved[0].completed).toBe(false);
    expect(edits).toEqual(['✅ Completed: Buy milk']);
  });

  it('removes the picked completed task', async () => {
    storage.seed({
      completed: [createTask({ name: 'Old', completed: true })],
    });
    const { ctx, edits, replies } = createFakeCtx({
      callbackData: 'pick_remove_c_0',
    });

    await runComposer(buildComposer(), ctx);

    expect(storage.saves[0].taskData.completed).toEqual([]);
    expect(edits).toEqual(['🗑️ Removed: Old']);
    expect(replies).toEqual([]);
  });

  it('offers to remove the linked calendar event after removing a task', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Standup', calendarEventId: 'evt-1' })],
    });
    const { ctx, replies } = createFakeCtx({
      callbackData: 'pick_remove_u_0',
    });

    await runComposer(buildComposer(), ctx);

    expect(replies).toHaveLength(1);
    expect(replies[0].text).toBe('Remove corresponding Google Calendar Event?');
  });

  it('keeps the remove operation for the user in the calendar store while it waits for a reply', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Standup', calendarEventId: 'evt-1' })],
    });
    const calendarOps = createInMemoryCalendarOpsStore();
    const { ctx } = createFakeCtx({
      callbackData: 'pick_remove_u_0',
      userId: 42,
    });

    await runComposer(buildComposer({ calendarOps }), ctx);

    expect(await calendarOps.get(42)).toEqual([
      { type: 'remove', taskName: 'Standup', calendarEventId: 'evt-1' },
    ]);
  });

  it('opens the edit scene for the picked task', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'Walk dog' }),
        createTask({ name: 'Buy milk' }),
      ],
    });
    const { ctx, edits } = createFakeCtx({ callbackData: 'pick_edit_u_1' });
    const { calls, enterEditScene } = createEnterSpy();

    await runComposer(buildComposer({ enterEditScene }), ctx);

    expect(edits).toEqual(['✏️ Editing: Buy milk']);
    expect(calls).toEqual([1]);
    expect(storage.saves).toHaveLength(0);
  });

  it('tells the user when the picked index no longer exists', async () => {
    storage.seed({ uncompleted: [createTask()] });
    const { ctx, edits } = createFakeCtx({ callbackData: 'pick_complete_u_5' });

    await runComposer(buildComposer(), ctx);

    expect(edits).toEqual([
      '⚠️ Task list has changed. Please try the command again.',
    ]);
    expect(storage.saves).toHaveLength(0);
  });

  it('shows the requested page of tasks', async () => {
    storage.seed({
      uncompleted: Array.from({ length: 10 }, (_, i) =>
        createTask({ name: `Task ${i + 1}` }),
      ),
    });
    const { ctx, markupEdits } = createFakeCtx({
      callbackData: 'pick_complete_page_1',
    });

    await runComposer(buildComposer(), ctx);

    expect(markupEdits).toHaveLength(1);
    const keyboard = (
      markupEdits[0] as {
        reply_markup: { inline_keyboard: { text: string }[][] };
      }
    ).reply_markup.inline_keyboard;
    const labels = keyboard.flat().map((button) => button.text);
    expect(labels).toContain('Task 9');
    expect(labels).toContain('Task 10');
    expect(labels).not.toContain('Task 1');
    expect(labels).toContain('◀ Prev');
  });
});

describe('registerTaskPickerAction', () => {
  it('queries and saves for the user who pressed the button', async () => {
    const { service, queries, saves } = createRecordingTaskService({
      uncompleted: [createTask({ name: 'Buy milk' })],
    });
    const { ctx } = createFakeCtx({
      callbackData: 'pick_complete_u_0',
      userId: 42,
    });

    await runComposer(buildComposer({ tasks: service }), ctx);

    expect(queries).toEqual([42]);
    expect(saves.map((save) => save.userId)).toEqual([42]);
  });

  it('saves for the user who pressed a remove button', async () => {
    const { service, saves } = createRecordingTaskService({
      uncompleted: [createTask({ name: 'Buy milk' })],
    });
    const { ctx } = createFakeCtx({
      callbackData: 'pick_remove_u_0',
      userId: 42,
    });

    await runComposer(buildComposer({ tasks: service }), ctx);

    expect(saves.map((save) => save.userId)).toEqual([42]);
  });

  it('queries for the user who pressed a pagination button', async () => {
    const { service, queries } = createRecordingTaskService({
      uncompleted: [createTask()],
    });
    const { ctx } = createFakeCtx({
      callbackData: 'pick_complete_page_0',
      userId: 42,
    });

    await runComposer(buildComposer({ tasks: service }), ctx);

    expect(queries).toEqual([42]);
  });
});
