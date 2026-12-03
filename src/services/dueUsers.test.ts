import { describe, expect, it } from 'bun:test';
import { createSingleUserDueUsers } from './dueUsers.js';

describe('createSingleUserDueUsers', () => {
  it('returns only the first allowed user, whatever the time', async () => {
    const dueUsers = createSingleUserDueUsers([777, 888]);

    expect(await dueUsers(new Date('2026-06-15T10:00:00Z'))).toEqual([777]);
    expect(await dueUsers(new Date('2026-06-15T22:00:00Z'))).toEqual([777]);
  });

  it('returns nobody when no user is allowed', async () => {
    expect(await createSingleUserDueUsers([])(new Date())).toEqual([]);
  });
});
