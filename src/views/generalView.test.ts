import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';

import { getTodaysTasksMessage } from './generalView.js';

afterEach(() => setSystemTime());

describe('getTodaysTasksMessage shows the date in the user time zone', () => {
  test('Asia/Taipei is already on the next UTC day', () => {
    // 2026-06-17 04:00 in Asia/Taipei.
    setSystemTime(new Date('2026-06-16T20:00:00Z'));
    const message = getTodaysTasksMessage([], 'Asia/Taipei');
    expect(message).toContain('Wednesday, Jun 17');
  });

  test('America/Los_Angeles is still on the previous UTC day', () => {
    // 2026-06-16 20:00 in America/Los_Angeles.
    setSystemTime(new Date('2026-06-17T03:00:00Z'));
    const message = getTodaysTasksMessage([], 'America/Los_Angeles');
    expect(message).toContain('Tuesday, Jun 16');
  });
});
