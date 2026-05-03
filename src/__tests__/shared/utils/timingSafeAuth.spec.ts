import { describe, expect, it } from 'vitest';

import { timingSafeBearerMatch } from '../../../shared/utils/timingSafeAuth.js';

describe('timingSafeBearerMatch', () => {
  it('returns true when auth header matches expected secret', () => {
    expect(timingSafeBearerMatch('Bearer secret-123', 'secret-123')).toBe(true);
  });

  it('returns false when auth header has wrong secret', () => {
    expect(timingSafeBearerMatch('Bearer wrong-secret', 'secret-123')).toBe(false);
  });

  it('returns false when auth header is empty', () => {
    expect(timingSafeBearerMatch('', 'secret-123')).toBe(false);
  });

  it('returns false when expected secret is empty', () => {
    expect(timingSafeBearerMatch('Bearer secret-123', '')).toBe(false);
  });

  it('returns false when auth header is not a Bearer token', () => {
    expect(timingSafeBearerMatch('Basic dXNlcjpwYXNz', 'secret-123')).toBe(false);
  });

  it('returns false when auth header has Bearer but no token', () => {
    expect(timingSafeBearerMatch('Bearer ', 'secret-123')).toBe(false);
  });
});
