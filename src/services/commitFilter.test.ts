import { describe, expect, test } from 'bun:test';

import type { GitHubCommit } from '../core/types.js';
import { filterExternalCommits, isExternalCommit } from './commitFilter.js';

const makeCommit = (message: string): GitHubCommit => ({
  id: 'abc123',
  tree_id: 'tree',
  message,
  timestamp: '2026-01-01T00:00:00Z',
  author: { name: 'User', email: 'user@test.com' },
  committer: { name: 'User', email: 'user@test.com' },
  added: [],
  removed: [],
  modified: ['task-table.md'],
  url: 'https://github.com/test/test/commit/abc123',
});

describe('isExternalCommit', () => {
  test('bot update commits are filtered', () => {
    expect(isExternalCommit(makeCommit('[bot] update - 2026-01-01'))).toBe(
      false,
    );
  });

  test('bot init commits are filtered', () => {
    expect(isExternalCommit(makeCommit('[bot] init task table'))).toBe(false);
    expect(isExternalCommit(makeCommit('[bot] init'))).toBe(false);
  });

  test('user commits pass through', () => {
    expect(isExternalCommit(makeCommit('Update tasks'))).toBe(true);
    expect(isExternalCommit(makeCommit('fix: typo in task'))).toBe(true);
  });
});

describe('filterExternalCommits', () => {
  test('filters bot commits and keeps user commits', () => {
    const commits = [
      makeCommit('[bot] update - 2026-01-01'),
      makeCommit('User edit'),
      makeCommit('[bot] init task table'),
      makeCommit('Another user commit'),
    ];

    const result = filterExternalCommits(commits);
    expect(result).toHaveLength(2);
    expect(result[0].message).toBe('User edit');
    expect(result[1].message).toBe('Another user commit');
  });
});
