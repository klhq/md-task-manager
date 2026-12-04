import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  mock,
  setSystemTime,
  test,
} from 'bun:test';
import { resolve } from 'node:path';

// generateAiTask builds the system prompt from the current date in the user
// time zone. The test replaces the AI SDK call to capture that prompt.
const AI_MODULE = 'ai';
const realAi = { ...(await import(AI_MODULE)) };
const systemPrompts: string[] = [];
mock.module(AI_MODULE, () => ({
  ...realAi,
  generateText: async ({ system }: { system: string }) => {
    systemPrompts.push(system);
    return { output: { name: 'Task' } };
  },
}));

const { generateAiTask } = await import('./ai.js');

const ENV_KEYS = [
  'AI_PROVIDER',
  'AI_MODEL',
  'GOOGLE_GENERATIVE_AI_API_KEY',
] as const;
const savedEnv = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
);

beforeAll(() => {
  process.env.AI_PROVIDER = 'gemini';
  process.env.AI_MODEL = 'test-model';
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'test-key';
});
afterEach(() => {
  setSystemTime();
  systemPrompts.length = 0;
});
afterAll(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  mock.module(AI_MODULE, () => realAi);
});

describe('generateAiTask system prompt uses the user time zone', () => {
  test('Asia/Taipei is already on the next UTC day', async () => {
    // 2026-06-17 04:00 in Asia/Taipei.
    setSystemTime(new Date('2026-06-16T20:00:00Z'));
    await generateAiTask('Buy milk', [], 'Asia/Taipei');
    expect(systemPrompts[0]).toContain('- Current Date: 2026-06-17');
    expect(systemPrompts[0]).toContain('- Current Day: Wednesday');
  });

  test('America/Los_Angeles is still on the previous UTC day', async () => {
    // 2026-06-16 20:00 in America/Los_Angeles.
    setSystemTime(new Date('2026-06-17T03:00:00Z'));
    await generateAiTask('Buy milk', [], 'America/Los_Angeles');
    expect(systemPrompts[0]).toContain('- Current Date: 2026-06-16');
    expect(systemPrompts[0]).toContain('- Current Day: Tuesday');
  });
});

const AI_SOURCE_PATH = resolve(import.meta.dir, 'ai.ts');

describe('AI recurrence support', () => {
  test('system prompt does not contain recurring task blocker', async () => {
    const source = await Bun.file(AI_SOURCE_PATH).text();
    expect(source).not.toContain('RECURRING TASK BLOCKER');
    expect(source).not.toContain('Recurring tasks are not supported');
  });

  test('system prompt instructs RRULE generation', async () => {
    const source = await Bun.file(AI_SOURCE_PATH).text();
    expect(source).toContain('RRULE');
  });

  test('Zod schema includes recurrenceRule field', async () => {
    const source = await Bun.file(AI_SOURCE_PATH).text();
    expect(source).toContain('recurrenceRule: z');
    expect(source).toContain('RRULE recurrence string');
  });
});
