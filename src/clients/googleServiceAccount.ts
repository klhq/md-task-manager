import fs from 'node:fs';
import path from 'node:path';
import { GoogleAuth } from 'google-auth-library';

import { GOOGLE_SHEETS_SCOPE } from './googleSheets.js';

export interface ServiceAccount {
  clientEmail: string;
  credentials: Record<string, string | undefined>;
}

/**
 * The Google service account the bot signs in with. It is the same one the
 * calendar integration uses: the key and e-mail in the environment, or the
 * JSON file that GOOGLE_CALENDAR_CREDENTIALS_PATH points to.
 */
export const loadServiceAccount = (): ServiceAccount => {
  const clientEmail = process.env.GOOGLE_CALENDAR_CLIENT_EMAIL;
  const privateKey = process.env.GOOGLE_CALENDAR_PRIVATE_KEY;

  if (clientEmail && privateKey) {
    return {
      clientEmail,
      credentials: {
        type: 'service_account',
        project_id: process.env.GOOGLE_CALENDAR_PROJECT_ID,
        // A key kept on one line has \n for its line breaks.
        private_key: privateKey.replace(/\\n/g, '\n'),
        client_email: clientEmail,
      },
    };
  }

  const credentialsPath = process.env.GOOGLE_CALENDAR_CREDENTIALS_PATH;
  if (credentialsPath) {
    const absolutePath = path.resolve(credentialsPath);
    if (!fs.existsSync(absolutePath)) {
      throw new Error(
        `Google service account file not found at: ${absolutePath}`,
      );
    }
    const credentials = JSON.parse(fs.readFileSync(absolutePath, 'utf8')) as {
      client_email?: string;
    } & Record<string, string | undefined>;
    return { clientEmail: credentials.client_email ?? '', credentials };
  }

  throw new Error(
    'Google Sheets storage needs a service account. Set GOOGLE_CALENDAR_CLIENT_EMAIL and GOOGLE_CALENDAR_PRIVATE_KEY, or set GOOGLE_CALENDAR_CREDENTIALS_PATH to its JSON file.',
  );
};

/** A function that returns a fresh access token for the Sheets API. */
export const createSheetsTokenProvider = (
  account: ServiceAccount,
): (() => Promise<string>) => {
  const auth = new GoogleAuth({
    credentials: account.credentials,
    scopes: [GOOGLE_SHEETS_SCOPE],
  });
  return async () => {
    const token = await auth.getAccessToken();
    if (!token) {
      throw new Error(
        'Google did not give an access token for the service account.',
      );
    }
    return token;
  };
};
