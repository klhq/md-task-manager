import { afterAll, beforeAll, describe, expect, it, mock } from 'bun:test';

// The real Google client needs credentials, so the calendar service is a stub.
const CLIENT_MODULE = '../clients/google-calendar.js';
const realClient = { ...(await import(CLIENT_MODULE)) };
const googleCalendarService = {
  createEvent: async (): Promise<string | undefined> => 'evt',
  deleteEvent: async (): Promise<boolean> => true,
  updateEvent: async (): Promise<string | undefined> => 'evt',
  listEvents: async () => [],
};
const installStub = () =>
  mock.module(CLIENT_MODULE, () => ({ googleCalendarService }));
installStub();
// Another test file mocks the same module, so install it again before these tests.
beforeAll(installStub);

const { createSingleUserCalendarProviders } = await import(
  './calendarProviders.js'
);

afterAll(() => mock.module(CLIENT_MODULE, () => realClient));

describe('createSingleUserCalendarProviders', () => {
  it('gives the one Google calendar service to every user', async () => {
    const providers = createSingleUserCalendarProviders();

    expect(await providers.get(1)).toBe(googleCalendarService);
    expect(await providers.get(42)).toBe(googleCalendarService);
  });
});
