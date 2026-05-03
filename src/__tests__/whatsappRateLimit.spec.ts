import { describe, expect, it } from 'vitest';
import {
  WHATSAPP_PAIR_LIMIT_WINDOW_MS,
  computePairRetryDelayMs,
  computePairSpacingDelayMs,
  isPairRateLimitError,
} from '../shared/utils/whatsappRateLimit.js';

describe('whatsapp rate limit utils', () => {
  it('computes spacing delay based on last send timestamp', () => {
    const now = Date.now();
    const recent = now - (WHATSAPP_PAIR_LIMIT_WINDOW_MS - 1000);
    expect(computePairSpacingDelayMs(recent, now)).toBeGreaterThanOrEqual(900);
    expect(computePairSpacingDelayMs(undefined, now)).toBe(0);
    expect(computePairSpacingDelayMs(now - WHATSAPP_PAIR_LIMIT_WINDOW_MS - 1000, now)).toBe(0);
  });

  it('uses documented exponential backoff with a minimum spacing window', () => {
    const firstRetry = computePairRetryDelayMs(1);
    const secondRetry = computePairRetryDelayMs(2);
    const cappedRetry = computePairRetryDelayMs(5);
    expect(firstRetry).toBeGreaterThanOrEqual(WHATSAPP_PAIR_LIMIT_WINDOW_MS);
    expect(secondRetry).toBeGreaterThan(firstRetry);
    expect(cappedRetry).toBeLessThanOrEqual(60_000);
  });

  it('detects Meta pair rate limit errors', () => {
    expect(isPairRateLimitError({ code: 131056 })).toBe(true);
    expect(isPairRateLimitError({ error: { code: 131056 } })).toBe(true);
    expect(isPairRateLimitError(new Error('HTTP 400 Bad Request: {"error":{"code":131056}}'))).toBe(true);
    expect(isPairRateLimitError(new Error('some other error'))).toBe(false);
  });
});
