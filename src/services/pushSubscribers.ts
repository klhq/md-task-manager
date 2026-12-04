import { getGitHubFileAccess } from '../clients/github.js';
import { ALLOWED_USERS } from '../core/config.js';
import type { PushSubscribers } from './pushProcessor.js';

/**
 * The oss bot watches the one file of `FILE_PATH` and tells its owner, the
 * first allowed user. A push to any repository that carries the webhook secret
 * is read against that file, as it always has been. With nobody allowed there
 * is nobody to tell, and the file is not read.
 */
export const createEnvPushSubscribers =
  (allowedUsers: readonly number[] = ALLOWED_USERS): PushSubscribers =>
  async () => {
    if (allowedUsers.length === 0) return [];
    return [{ access: getGitHubFileAccess(), userIds: [allowedUsers[0]] }];
  };
