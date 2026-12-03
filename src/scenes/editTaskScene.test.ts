import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import { createInMemoryCalendarOpsStore } from '../services/calendarOpsStore.js';
import type { CalendarProviders } from '../services/calendarProviders.js';
import {
  createFakeCalendarProviders,
  createFakeCtx,
  createRecordingTaskService,
  createTask,
  installFakeStorage,
  restoreStorageFactory,
  runComposer,
} from '../testUtils/fakes.js';

const storage = await installFakeStorage();
const { createEditScene } = await import('./editTaskScene.js');
const { createSingleUserTaskService } = await import(
  '../services/taskService.js'
);

const buildScene = (
  tasks = createSingleUserTaskService(),
  calendarOps = createInMemoryCalendarOpsStore(),
  calendarProviders: CalendarProviders = createFakeCalendarProviders()
    .providers,
) => createEditScene({ tasks, calendarOps, calendarProviders });

const activeScene = (field?: string, taskIdx = 0) => ({
  editScene: { active: true, taskIdx, field },
});

beforeEach(() => storage.reset());
afterAll(() => restoreStorageFactory());

describe('enterEditScene (characterization)', () => {
  it('starts the scene and offers the editable fields', async () => {
    storage.seed({ uncompleted: [createTask({ name: 'Buy milk' })] });
    const { ctx, replies, session } = createFakeCtx();

    await buildScene().enterEditScene(ctx, 0);

    expect(session.editScene).toEqual({ active: true, taskIdx: 0 });
    expect(replies).toHaveLength(1);
    expect(replies[0].text).toBe('Select a field to edit for *Buy milk*:');
    expect(replies[0].options?.parse_mode).toBe('MarkdownV2');
    expect(replies[0].options?.reply_markup).toBeDefined();
  });

  it('only offers time and duration when the task has a date and time', async () => {
    storage.seed({ uncompleted: [createTask({ name: 'No date' })] });
    const { ctx, replies } = createFakeCtx();

    await buildScene().enterEditScene(ctx, 0);

    const buttons = (
      replies[0].options?.reply_markup as
        | { inline_keyboard: { text: string }[][] }
        | undefined
    )?.inline_keyboard
      .flat()
      .map((button) => button.text);
    expect(buttons).toContain('Date');
    expect(buttons).not.toContain('Time');
    expect(buttons).not.toContain('Duration');
  });

  it('says the task was not found for an unknown index', async () => {
    const { ctx, replies, session } = createFakeCtx();

    await buildScene().enterEditScene(ctx, 3);

    expect(replies).toEqual([
      { text: '❌ Task not found.', options: undefined },
    ]);
    expect(session.editScene).toBeUndefined();
  });
});

describe('edit scene field buttons (characterization)', () => {
  it('remembers the chosen field and asks for a value', async () => {
    const { ctx, session, edits, answers } = createFakeCtx({
      callbackData: 'edit_description',
      session: activeScene(),
    });

    await runComposer(buildScene().editSceneComposer, ctx);

    expect((session.editScene as { field?: string }).field).toBe('description');
    expect(edits).toEqual(['✏️ Please enter the new value for *description*:']);
    expect(answers).toHaveLength(1);
  });

  it('cancels and clears the scene', async () => {
    const { ctx, session, edits } = createFakeCtx({
      callbackData: 'edit_cancel',
      session: activeScene(),
    });

    await runComposer(buildScene().editSceneComposer, ctx);

    expect(session.editScene).toBeUndefined();
    expect(edits).toEqual(['❌ Edit cancelled.']);
  });

  it('ignores a button press when no edit is active', async () => {
    const { ctx, edits, answers } = createFakeCtx({
      callbackData: 'edit_description',
    });

    await runComposer(buildScene().editSceneComposer, ctx);

    expect(edits).toEqual([]);
    expect(answers).toHaveLength(0);
  });
});

describe('edit scene text input (characterization)', () => {
  it('passes the message on when no edit is active', async () => {
    const { ctx, replies } = createFakeCtx({ text: 'hello' });

    const nextCalled = await runComposer(buildScene().editSceneComposer, ctx);

    expect(nextCalled).toBe(true);
    expect(replies).toEqual([]);
  });

  it('asks the user to pick a field first', async () => {
    const { ctx, replies } = createFakeCtx({
      text: 'new text',
      session: activeScene(),
    });

    await runComposer(buildScene().editSceneComposer, ctx);

    expect(replies).toEqual([
      { text: '⚠️ Please select a field first.', options: undefined },
    ]);
  });

  it('saves the new value, confirms, and ends the scene', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Buy milk', description: 'old' })],
      metadata: { timezone: 'UTC' },
    });
    const { ctx, replies, session } = createFakeCtx({
      text: 'new text',
      session: activeScene('description'),
    });

    await runComposer(buildScene().editSceneComposer, ctx);

    expect(storage.saves[0].taskData.uncompleted[0].description).toBe(
      'new text',
    );
    expect(replies).toHaveLength(1);
    expect(replies[0].text).toContain('✅ *description* in ');
    expect(replies[0].options?.parse_mode).toBe('MarkdownV2');
    expect(session.editScene).toBeUndefined();
  });

  it('says nothing changed when the value is the same', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Buy milk', description: 'old' })],
      metadata: { timezone: 'UTC' },
    });
    const { ctx, replies, session } = createFakeCtx({
      text: 'old',
      session: activeScene('description'),
    });

    await runComposer(buildScene().editSceneComposer, ctx);

    expect(replies[0].text).toContain('The new value is the same');
    expect(storage.saves).toHaveLength(0);
    expect(session.editScene).toBeUndefined();
  });

  it('shows the validation error and ends the scene for a bad value', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Buy milk' })],
      metadata: { timezone: 'UTC' },
    });
    const { ctx, replies, session } = createFakeCtx({
      text: 'work',
      session: activeScene('tags'),
    });

    await runComposer(buildScene().editSceneComposer, ctx);

    expect(replies).toEqual([
      {
        text: '❌ Failed to update: Tags must be prefixed with # (e.g., #work #sports)',
        options: undefined,
      },
    ]);
    expect(storage.saves).toHaveLength(0);
    expect(session.editScene).toBeUndefined();
  });

  it('asks for a timezone first and ends the scene', async () => {
    storage.seed({ uncompleted: [createTask()], metadata: {} });
    const { ctx, replies, session } = createFakeCtx({
      text: 'new text',
      session: activeScene('description'),
    });

    await runComposer(buildScene().editSceneComposer, ctx);

    expect(replies[0].text).toContain('Timezone not set');
    expect(session.editScene).toBeUndefined();
  });

  it('says the task was not found when the stored index is stale', async () => {
    storage.seed({ metadata: { timezone: 'UTC' } });
    const { ctx, replies, session } = createFakeCtx({
      text: 'new text',
      session: activeScene('description', 4),
    });

    await runComposer(buildScene().editSceneComposer, ctx);

    expect(replies).toEqual([
      { text: '❌ Task not found.', options: undefined },
    ]);
    expect(session.editScene).toBeUndefined();
  });

  it('offers to update the linked calendar event after editing a task that has one', async () => {
    storage.seed({
      uncompleted: [
        createTask({
          name: 'Standup',
          description: 'old',
          calendarEventId: 'evt-1',
        }),
      ],
      metadata: { timezone: 'UTC' },
    });
    const { ctx, replies } = createFakeCtx({
      text: 'new text',
      session: activeScene('description'),
    });

    await runComposer(buildScene().editSceneComposer, ctx);

    expect(replies).toHaveLength(2);
    expect(replies[1].text).toBe('Update Google Calendar Event?');
  });

  it('keeps the update operation for the user in the calendar store while it waits for a reply', async () => {
    storage.seed({
      uncompleted: [
        createTask({
          name: 'Standup',
          description: 'old',
          calendarEventId: 'evt-1',
        }),
      ],
      metadata: { timezone: 'UTC' },
    });
    const calendarOps = createInMemoryCalendarOpsStore();
    const { ctx } = createFakeCtx({
      text: 'new text',
      userId: 42,
      session: activeScene('description'),
    });

    await runComposer(
      buildScene(undefined, calendarOps).editSceneComposer,
      ctx,
    );

    expect(await calendarOps.get(42)).toEqual([
      { type: 'update', taskName: 'Standup', calendarEventId: 'evt-1' },
    ]);
  });

  it('offers to add the task to the calendar after a time edit gives it a date and time', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'Standup', date: '2026-06-16', time: '09:00' }),
      ],
      metadata: { timezone: 'UTC' },
    });
    const { ctx, replies } = createFakeCtx({
      text: '10:00',
      session: activeScene('time'),
    });

    await runComposer(buildScene().editSceneComposer, ctx);

    expect(replies).toHaveLength(2);
    expect(replies[1].text).toBe('Add this task to Google Calendar?');
  });

  it('keeps the add operation for the user in the calendar store after a time edit', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'Standup', date: '2026-06-16', time: '09:00' }),
      ],
      metadata: { timezone: 'UTC' },
    });
    const calendarOps = createInMemoryCalendarOpsStore();
    const { ctx } = createFakeCtx({
      text: '10:00',
      userId: 42,
      session: activeScene('time'),
    });

    await runComposer(
      buildScene(undefined, calendarOps).editSceneComposer,
      ctx,
    );

    expect(await calendarOps.get(42)).toEqual([
      { type: 'add', taskName: 'Standup' },
    ]);
  });
});

describe('createEditScene', () => {
  it('enterEditScene queries for the user who sent the message', async () => {
    const { service, queries } = createRecordingTaskService({
      uncompleted: [createTask()],
    });
    const { ctx } = createFakeCtx({ userId: 42 });

    await createEditScene({
      tasks: service,
      calendarOps: createInMemoryCalendarOpsStore(),
      calendarProviders: createFakeCalendarProviders().providers,
    }).enterEditScene(ctx, 0);

    expect(queries).toEqual([42]);
  });

  it('the text handler queries and saves for the user who sent the message', async () => {
    const { service, queries, saves } = createRecordingTaskService({
      uncompleted: [createTask({ name: 'Buy milk', description: 'old' })],
      metadata: { timezone: 'UTC' },
    });
    const { ctx } = createFakeCtx({
      text: 'new text',
      userId: 42,
      session: activeScene('description'),
    });

    await runComposer(
      createEditScene({
        tasks: service,
        calendarOps: createInMemoryCalendarOpsStore(),
        calendarProviders: createFakeCalendarProviders().providers,
      }).editSceneComposer,
      ctx,
    );

    expect(queries).toEqual([42]);
    expect(saves.map((save) => save.userId)).toEqual([42]);
  });
});

describe('edit scene calendar conflict warning', () => {
  // 10:30-11:00 UTC on 2026-06-16.
  const lunch = {
    id: 'evt-lunch',
    title: 'Lunch',
    start: new Date('2026-06-16T10:30:00Z'),
    end: new Date('2026-06-16T11:00:00Z'),
  };
  // The task's own event, which sits on the new slot after the edit.
  const own = {
    id: 'evt-1',
    title: 'Standup',
    start: new Date('2026-06-16T10:00:00Z'),
    end: new Date('2026-06-16T11:00:00Z'),
  };
  const linkedTask = () =>
    createTask({
      name: 'Standup',
      date: '2026-06-16',
      time: '09:00',
      calendarEventId: 'evt-1',
    });

  const edit = async (
    field: string,
    text: string,
    calendar: ReturnType<typeof createFakeCalendarProviders>,
    task = linkedTask(),
  ) => {
    storage.seed({ uncompleted: [task], metadata: { timezone: 'UTC' } });
    const { ctx, replies } = createFakeCtx({
      text,
      session: activeScene(field),
    });
    await runComposer(
      buildScene(undefined, undefined, calendar.providers).editSceneComposer,
      ctx,
    );
    return replies;
  };

  it('warns about another event and ignores the task own event when the time changes', async () => {
    const replies = await edit(
      'time',
      '10:00',
      createFakeCalendarProviders({ events: [own, lunch] }),
    );

    expect(replies[1].text).toBe(
      [
        '⚠️ This overlaps with 1 event on your calendar:',
        '• Lunch (10:30-11:00)',
        '',
        'Update Google Calendar Event anyway?',
      ].join('\n'),
    );
  });

  it('keeps the plain question when only the task own event overlaps', async () => {
    const replies = await edit(
      'time',
      '10:00',
      createFakeCalendarProviders({ events: [own] }),
    );

    expect(replies[1].text).toBe('Update Google Calendar Event?');
  });

  it('does not look at the calendar when the edit does not change the time', async () => {
    const calendar = createFakeCalendarProviders({ events: [own, lunch] });

    const replies = await edit('description', 'new text', calendar);

    expect(replies[1].text).toBe('Update Google Calendar Event?');
    expect(calendar.listCalls).toEqual([]);
  });

  it('warns before adding a task that gets its first time slot', async () => {
    const replies = await edit(
      'time',
      '10:00',
      createFakeCalendarProviders({ events: [lunch] }),
      createTask({ name: 'Standup', date: '2026-06-16', time: '09:00' }),
    );

    expect(replies[1].text).toContain('• Lunch (10:30-11:00)');
    expect(replies[1].text).toEndWith(
      'Add this task to Google Calendar anyway?',
    );
  });

  it('looks at the calendar of the user who sent the edit', async () => {
    storage.seed({
      uncompleted: [linkedTask()],
      metadata: { timezone: 'UTC' },
    });
    const calendar = createFakeCalendarProviders({ events: [lunch] });
    const { ctx } = createFakeCtx({
      text: '10:00',
      userId: 42,
      session: activeScene('time'),
    });

    await runComposer(
      buildScene(undefined, undefined, calendar.providers).editSceneComposer,
      ctx,
    );

    expect(calendar.listCalls.map((call) => call.userId)).toEqual([42]);
  });

  it('keeps the plain question when the calendar cannot be read', async () => {
    const replies = await edit(
      'time',
      '10:00',
      createFakeCalendarProviders({ error: new Error('403') }),
    );

    expect(replies[1].text).toBe('Update Google Calendar Event?');
  });
});
