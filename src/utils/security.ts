import crypto from 'node:crypto';

import logger from '../core/logger.js';

/**
 * Verifies a signature using a shared secret and HMAC.
 * Uses constant-time comparison to prevent timing attacks.
 *
 * @param payload - The raw request body buffer or string
 * @param signature - The signature provided in the header
 * @param secret - The shared secret key
 * @param algorithm - The hashing algorithm (default: 'sha256')
 * @returns boolean - True if signature is valid
 */
export const verifySignature = (
  payload: Buffer | string,
  signature: string | undefined,
  secret: string | undefined,
  algorithm: 'sha256' | 'sha1' = 'sha256',
): boolean => {
  if (!secret) {
    logger.warnWithContext({
      op: 'VERIFY_SIGNATURE',
      message: 'Secret not configured',
    });
    return false;
  }

  if (!signature) {
    return false;
  }

  // Handle potential prefix in signature (e.g., 'sha256=...')
  const signatureHash = signature.includes('=')
    ? signature.split('=')[1]
    : signature;

  const hmac = crypto.createHmac(algorithm, secret);
  hmac.update(payload);
  const expectedSignature = hmac.digest('hex');

  // timingSafeEqual throws when the lengths differ, and a length is not a
  // secret, so a signature of the wrong length is refused before the comparison.
  const signatureBuf = Buffer.from(signatureHash);
  const expectedBuf = Buffer.from(expectedSignature);
  if (signatureBuf.length !== expectedBuf.length) return false;

  // Constant-time comparison
  return crypto.timingSafeEqual(signatureBuf, expectedBuf);
};

/**
 * Verifies the Authorization header for Bearer token.
 * Used for Vercel Cron authentication.
 *
 * @param authHeader - The Authorization header value
 * @param secret - The expected token secret
 * @returns boolean - True if token is valid
 */
export const verifyBearerToken = (
  authHeader: string | undefined,
  secret: string | undefined,
): boolean => {
  if (!secret || !authHeader) return false;

  const [scheme, token] = authHeader.split(' ');
  if (scheme !== 'Bearer' || !token) return false;

  // Use timingSafeEqual for token comparison too
  // We need to ensure buffers are same length for timingSafeEqual,
  // but since we want to return false if length differs, we can check length first.
  // Note: timingSafeEqual throws if lengths differ.
  const tokenBuf = Buffer.from(token);
  const secretBuf = Buffer.from(secret);

  if (tokenBuf.length !== secretBuf.length) return false;

  return crypto.timingSafeEqual(tokenBuf, secretBuf);
};
