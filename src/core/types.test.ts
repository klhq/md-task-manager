import { describe, expect, it } from 'bun:test';
import type { GitHubPushPayload } from './types.js';

describe('GitHubPushPayload', () => {
  it('has an optional installation, which a bot with no GitHub App leaves out', () => {
    const installation: GitHubPushPayload['installation'] = {
      id: 77,
      node_id: 'node',
    };
    const without: Pick<GitHubPushPayload, 'installation'> = {};

    expect(installation?.id).toBe(77);
    expect(without.installation).toBeUndefined();
  });
});
