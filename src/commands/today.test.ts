import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  setSystemTime,
} from 'bun:test';
import {
  createFakeCtx,
  createRecordingTaskService,
  createTask,
  installFakeStorage,
  restoreStorageFactory,
} from '../testUtils/fakes.js';

const storage = await installFakeStorage();
const { createTodayCommand } = await import('./today.js');
const { createSingleUserTaskService } = await import(
  '../services/taskService.js'
);

// Behavior tests run the whole stack: command, single-user TaskService,
// the real queryTasks and an in-memory storage provider.
const todayCommand = createTodayCommand({
  tasks: createSingleUserTaskService(),
});

const TIMEZONE = 'UTC';

beforeEach(() => {
  storage.reset();
  setSystemTime(new Date('2026-06-15T10:00:00Z'));
});
afterEach(() => setSystemTime());
afterAll(() => restoreStorageFactory());

describe('/today (characterization)', () => {
  it('asks the user to set a timezone first when none is stored', async () => {
    storage.seed({ uncompleted: [createTask()], metadata: {} });
    const { ctx, replies } = createFakeCtx({ text: '/today' });

    await todayCommand(ctx);

    expect(replies).toEqual([
      {
        text: '❌ Timezone not set. Please set your timezone first using /settimezone command.',
        options: undefined,
      },
    ]);
  });

  it('shows tasks dated today and leaves other dates out', async () => {
    storage.seed({
      uncompleted: [
        createTask({ name: 'DueToday', date: '2026-06-15' }),
        createTask({ name: 'DueTomorrow', date: '2026-06-16' }),
      ],
      metadata: { timezone: TIMEZONE },
    });
    const { ctx, replies } = createFakeCtx({ text: '/today' });

    await todayCommand(ctx);

    expect(replies).toHaveLength(1);
    expect(replies[0].text).toContain('DueToday');
    expect(replies[0].text).not.toContain('DueTomorrow');
    expect(replies[0].options?.parse_mode).toBe('MarkdownV2');
  });

  it('also shows pending tasks that have no date', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Someday' })],
      metadata: { timezone: TIMEZONE },
    });
    const { ctx, replies } = createFakeCtx({ text: '/today' });

    await todayCommand(ctx);

    expect(replies[0].text).toContain('Someday');
  });

  it('says there is nothing for today when only other dates exist', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'Later', date: '2026-07-01' })],
      metadata: { timezone: TIMEZONE },
    });
    const { ctx, replies } = createFakeCtx({ text: '/today' });

    await todayCommand(ctx);

    expect(replies).toEqual([
      { text: '📭 No tasks for today!', options: undefined },
    ]);
  });

  it('replies with an error message when storage fails', async () => {
    storage.failWith(new Error('storage down'));
    const { ctx, replies } = createFakeCtx({ text: '/today' });

    await todayCommand(ctx);

    expect(replies).toEqual([
      { text: "❌ Failed to get today's tasks.", options: undefined },
    ]);
  });
});

describe('createTodayCommand', () => {
  it('queries tasks for the user who sent the message', async () => {
    const { service, queries } = createRecordingTaskService({
      metadata: { timezone: 'UTC' },
    });
    const { ctx } = createFakeCtx({ text: '/today', userId: 42 });

    await createTodayCommand({ tasks: service })(ctx);

    expect(queries).toEqual([42]);
  });
});

describe('/today when Telegram rejects the answer', () => {
  it('replies with the error message instead of failing silently', async () => {
    storage.seed({
      uncompleted: [createTask({ name: 'DueToday', date: '2026-06-15' })],
      metadata: { timezone: TIMEZONE },
    });
    const { ctx, replies } = createFakeCtx({
      text: '/today',
      failReplyWhen: (_text, options) => options?.parse_mode === 'MarkdownV2',
    });

    await todayCommand(ctx);

    expect(replies).toEqual([
      { text: "❌ Failed to get today's tasks.", options: undefined },
    ]);
  });
});
