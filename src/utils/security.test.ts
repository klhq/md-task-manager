import { describe, expect, it } from 'bun:test';
import { createHmac } from 'node:crypto';
import { verifyBearerToken, verifySignature } from './security.js';

const SECRET = 'shared-secret';
const BODY = '{"ref":"refs/heads/main"}';
const digest = (body: string, secret = SECRET, algorithm = 'sha256') =>
  createHmac(algorithm, secret).update(body).digest('hex');

describe('verifySignature', () => {
  it('accepts the digest with the sha256= prefix', () => {
    expect(verifySignature(BODY, `sha256=${digest(BODY)}`, SECRET)).toBe(true);
  });

  it('accepts the digest without a prefix', () => {
    expect(verifySignature(BODY, digest(BODY), SECRET)).toBe(true);
  });

  it('accepts a body that is a buffer', () => {
    expect(
      verifySignature(Buffer.from(BODY), `sha256=${digest(BODY)}`, SECRET),
    ).toBe(true);
  });

  it('checks a sha1 digest when it is asked to', () => {
    const signature = `sha1=${digest(BODY, SECRET, 'sha1')}`;

    expect(verifySignature(BODY, signature, SECRET, 'sha1')).toBe(true);
    expect(verifySignature(BODY, signature, SECRET, 'sha256')).toBe(false);
  });

  it('refuses a digest made with another secret', () => {
    expect(verifySignature(BODY, digest(BODY, 'other'), SECRET)).toBe(false);
  });

  it('refuses a digest of another body', () => {
    expect(verifySignature(BODY, digest('{}'), SECRET)).toBe(false);
  });

  it('refuses a missing or empty signature', () => {
    expect(verifySignature(BODY, undefined, SECRET)).toBe(false);
    expect(verifySignature(BODY, '', SECRET)).toBe(false);
    expect(verifySignature(BODY, 'sha256=', SECRET)).toBe(false);
  });

  it('refuses everything when no secret is configured', () => {
    expect(verifySignature(BODY, digest(BODY, ''), undefined)).toBe(false);
    expect(verifySignature(BODY, digest(BODY, ''), '')).toBe(false);
  });

  it('refuses a signature of the wrong length instead of throwing', () => {
    expect(verifySignature(BODY, 'sha256=abcd', SECRET)).toBe(false);
    expect(verifySignature(BODY, `sha256=${digest(BODY)}00`, SECRET)).toBe(
      false,
    );
    expect(verifySignature(BODY, 'x', SECRET)).toBe(false);
  });
});

describe('verifyBearerToken', () => {
  it('accepts the secret as a bearer token', () => {
    expect(verifyBearerToken('Bearer cron-secret', 'cron-secret')).toBe(true);
  });

  it('refuses another token, another length and another scheme', () => {
    expect(verifyBearerToken('Bearer other-secret', 'cron-secret')).toBe(false);
    expect(verifyBearerToken('Bearer cron', 'cron-secret')).toBe(false);
    expect(verifyBearerToken('Basic cron-secret', 'cron-secret')).toBe(false);
  });

  it('refuses a missing header, a missing token and a missing secret', () => {
    expect(verifyBearerToken(undefined, 'cron-secret')).toBe(false);
    expect(verifyBearerToken('Bearer', 'cron-secret')).toBe(false);
    expect(verifyBearerToken('Bearer cron-secret', undefined)).toBe(false);
    expect(verifyBearerToken('Bearer ', '')).toBe(false);
  });
});
