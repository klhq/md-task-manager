import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  mock,
} from 'bun:test';
import { Composer } from 'grammy';
import {
  type BotContext,
  clearPendingCalendarOps,
  getPendingCalendarOps,
  setPendingCalendarOps,
} from '../middlewares/session.js';
import {
  createFakeCtx,
  createRecordingTaskService,
  createTask,
  installFakeStorage,
  restoreStorageFactory,
  runComposer,
} from '../testUtils/fakes.js';

// The real Google client needs credentials, so the calendar service is a stub.
// Nothing else in the oss tests imports it.
const calendar = {
  createEvent: async (): Promise<string | undefined> => 'evt-new',
  deleteEvent: async (): Promise<boolean> => true,
  updateEvent: async (): Promise<string | undefined> => 'evt-1',
};
mock.module('../clients/google-calendar.js', () => ({
  googleCalendarService: calendar,
}));

const storage = await installFakeStorage();
const { registerCalendarAction } = await import('./calendar.js');
const { createSingleUserTaskService } = await import(
  '../services/taskService.js'
);

const buildComposer = (tasks = createSingleUserTaskService()) => {
  const composer = new Composer<BotContext>();
  registerCalendarAction(composer, { tasks });
  return composer;
};

const USER = 1;

beforeEach(() => {
  storage.reset();
  clearPendingCalendarOps(USER);
  clearPendingCalendarOps(42);
  calendar.createEvent = async () => 'evt-new';
  calendar.deleteEvent = async () => true;
});
afterEach(() => {
  clearPendingCalendarOps(USER);
  clearPendingCalendarOps(42);
});
afterAll(() => restoreStorageFactory());

describe('calendar action (characterization)', () => {
  it('only removes the keyboard when nothing is pending', async () => {
    const { ctx, markupEdits, replies } = createFakeCtx({
      callbackData: 'cal_yes',
    });

    await runComposer(buildComposer(), ctx);

    expect(markupEdits).toEqual([undefined]);
    expect(replies).toEqual([]);
    expect(storage.saves).toHaveLength(0);
  });

  it('drops the pending operations and the message on No', async () => {
    setPendingCalendarOps(USER, [{ type: 'add', taskName: 'Standup' }]);
    const { ctx, deletions } = createFakeCtx({ callbackData: 'cal_no' });

    await runComposer(buildComposer(), ctx);

    expect(deletions).toHaveLength(1);
    expect(getPendingCalendarOps(USER)).toBeUndefined();
    expect(storage.saves).toHaveLength(0);
  });

  it('adds a calendar event for a task with a date and time and stores its id', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'Standup', date: '2026-06-16', time: '10:00' }),
      ],
      metadata: { timezone: 'UTC' },
    });
    setPendingCalendarOps(USER, [{ type: 'add', taskName: 'Standup' }]);
    const { ctx, replies } = createFakeCtx({ callbackData: 'cal_yes' });

    await runComposer(buildComposer(), ctx);

    expect(storage.saves[0].taskData.uncompleted[0].calendarEventId).toBe(
      'evt-new',
    );
    expect(replies).toEqual([
      { text: '✅ Processed 1 calendar operations.', options: undefined },
    ]);
    expect(getPendingCalendarOps(USER)).toBeUndefined();
  });

  it('counts a failed operation and does not save when none succeeded', async () => {
    calendar.deleteEvent = async () => false;
    storage.seed({ metadata: { timezone: 'UTC' } });
    setPendingCalendarOps(USER, [
      { type: 'remove', taskName: 'Standup', calendarEventId: 'evt-1' },
    ]);
    const { ctx, replies } = createFakeCtx({ callbackData: 'cal_yes' });

    await runComposer(buildComposer(), ctx);

    expect(replies).toEqual([
      {
        text: '✅ Processed 0 calendar operations. (Failed: 1)',
        options: undefined,
      },
    ]);
    expect(storage.saves).toHaveLength(0);
  });

  it('asks for a timezone first and keeps the pending operations', async () => {
    storage.seed({ metadata: {} });
    setPendingCalendarOps(USER, [{ type: 'add', taskName: 'Standup' }]);
    const { ctx, replies } = createFakeCtx({ callbackData: 'cal_yes' });

    await runComposer(buildComposer(), ctx);

    expect(replies).toEqual([
      {
        text: '❌ Timezone not set. Please use /settimezone then click Yes again.',
        options: undefined,
      },
    ]);
    expect(getPendingCalendarOps(USER)).toBeDefined();
  });

  it('replies with an error message when storage fails', async () => {
    storage.failWith(new Error('storage down'));
    setPendingCalendarOps(USER, [{ type: 'add', taskName: 'Standup' }]);
    const { ctx, replies } = createFakeCtx({ callbackData: 'cal_yes' });

    await runComposer(buildComposer(), ctx);

    expect(replies).toEqual([
      { text: '❌ An error occurred.', options: undefined },
    ]);
  });
});

describe('registerCalendarAction', () => {
  it('queries and saves for the user who pressed the button', async () => {
    const { service, queries, saves } = createRecordingTaskService({
      uncompleted: [
        createTask({ name: 'Standup', date: '2026-06-16', time: '10:00' }),
      ],
      metadata: { timezone: 'UTC' },
    });
    setPendingCalendarOps(42, [{ type: 'add', taskName: 'Standup' }]);
    const { ctx } = createFakeCtx({ callbackData: 'cal_yes', userId: 42 });

    await runComposer(buildComposer(service), ctx);

    expect(queries).toEqual([42]);
    expect(saves.map((save) => save.userId)).toEqual([42]);
  });
});
