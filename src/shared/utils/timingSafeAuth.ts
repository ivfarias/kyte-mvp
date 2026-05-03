import { timingSafeEqual } from 'crypto';

/**
 * Constant-time comparison of a Bearer token against an expected secret.
 * Returns false early for empty/missing inputs, but uses timingSafeEqual
 * for the actual comparison to prevent timing side-channel attacks.
 */
export function timingSafeBearerMatch(authHeader: string, expectedSecret: string): boolean {
  if (!authHeader || !expectedSecret) return false;

  const expected = `Bearer ${expectedSecret}`;

  if (authHeader.length !== expected.length) return false;

  try {
    return timingSafeEqual(Buffer.from(authHeader), Buffer.from(expected));
  } catch {
    return false;
  }
}
