import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadServiceAccount } from './googleServiceAccount.js';

const originalEnv = { ...process.env };

beforeEach(() => {
  delete process.env.GOOGLE_CALENDAR_CLIENT_EMAIL;
  delete process.env.GOOGLE_CALENDAR_PRIVATE_KEY;
  delete process.env.GOOGLE_CALENDAR_PROJECT_ID;
  delete process.env.GOOGLE_CALENDAR_CREDENTIALS_PATH;
});

afterEach(() => {
  process.env = { ...originalEnv };
});

describe('loadServiceAccount', () => {
  it('reads the service account from the environment', () => {
    process.env.GOOGLE_CALENDAR_CLIENT_EMAIL =
      'bot@project.iam.gserviceaccount.com';
    process.env.GOOGLE_CALENDAR_PRIVATE_KEY = 'KEY';
    process.env.GOOGLE_CALENDAR_PROJECT_ID = 'project';

    const account = loadServiceAccount();

    expect(account.clientEmail).toBe('bot@project.iam.gserviceaccount.com');
    expect(account.credentials).toEqual({
      type: 'service_account',
      project_id: 'project',
      private_key: 'KEY',
      client_email: 'bot@project.iam.gserviceaccount.com',
    });
  });

  it('turns the \\n in a one-line private key into line breaks', () => {
    process.env.GOOGLE_CALENDAR_CLIENT_EMAIL = 'bot@p.iam.gserviceaccount.com';
    process.env.GOOGLE_CALENDAR_PRIVATE_KEY = 'A\\nB';

    expect(loadServiceAccount().credentials.private_key).toBe('A\nB');
  });

  it('reads the service account from the credentials file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sa-'));
    const file = join(dir, 'creds.json');
    writeFileSync(
      file,
      JSON.stringify({
        type: 'service_account',
        client_email: 'file@p.iam.gserviceaccount.com',
        private_key: 'FILEKEY',
      }),
    );
    process.env.GOOGLE_CALENDAR_CREDENTIALS_PATH = file;

    const account = loadServiceAccount();

    expect(account.clientEmail).toBe('file@p.iam.gserviceaccount.com');
  });

  it('names the variables to set when there is no credential', () => {
    expect(() => loadServiceAccount()).toThrow('GOOGLE_CALENDAR_CLIENT_EMAIL');
    expect(() => loadServiceAccount()).toThrow(
      'GOOGLE_CALENDAR_CREDENTIALS_PATH',
    );
  });

  it('says so when the credentials file does not exist', () => {
    process.env.GOOGLE_CALENDAR_CREDENTIALS_PATH = '/no/such/file.json';

    expect(() => loadServiceAccount()).toThrow('/no/such/file.json');
  });
});
