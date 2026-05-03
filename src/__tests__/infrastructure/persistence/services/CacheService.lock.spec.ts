import { afterEach, describe, expect, it, vi } from 'vitest';
import { CacheService } from '../../../../infrastructure/persistence/services/CacheService.js';

describe('CacheService lock primitives', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('acquires a new lock and returns a non-empty token', () => {
    const cache = new CacheService();

    const token = cache.acquireLock('kyteAuthLock:5511999999999', 1000);

    expect(token).toEqual(expect.any(String));
    expect(token).not.toHaveLength(0);
  });

  it('returns null when the same lock is already held', () => {
    const cache = new CacheService();

    const first = cache.acquireLock('kyteAuthLock:5511999999999', 1000);
    const second = cache.acquireLock('kyteAuthLock:5511999999999', 1000);

    expect(first).toEqual(expect.any(String));
    expect(second).toBeNull();
  });

  it('does not unlock when released with the wrong token', () => {
    const cache = new CacheService();

    const token = cache.acquireLock('kyteAuthLock:5511999999999', 1000);

    cache.releaseLock('kyteAuthLock:5511999999999', 'wrong-token');

    expect(token).toEqual(expect.any(String));
    expect(cache.acquireLock('kyteAuthLock:5511999999999', 1000)).toBeNull();
  });

  it('unlocks when released with the correct token', () => {
    const cache = new CacheService();

    const token = cache.acquireLock('kyteAuthLock:5511999999999', 1000);

    expect(token).toEqual(expect.any(String));

    cache.releaseLock('kyteAuthLock:5511999999999', token as string);

    expect(cache.acquireLock('kyteAuthLock:5511999999999', 1000)).toEqual(expect.any(String));
  });

  it('expires held locks after the ttl elapses', async () => {
    vi.useFakeTimers();
    const cache = new CacheService();

    const token = cache.acquireLock('kyteAuthLock:5511999999999', 1000);

    expect(token).toEqual(expect.any(String));
    expect(cache.acquireLock('kyteAuthLock:5511999999999', 1000)).toBeNull();

    await vi.advanceTimersByTimeAsync(1000);

    expect(cache.acquireLock('kyteAuthLock:5511999999999', 1000)).toEqual(expect.any(String));
  });

  it('releases held locks when the cache is cleared', () => {
    const cache = new CacheService();

    const token = cache.acquireLock('kyteAuthLock:5511999999999', 1000);

    expect(token).toEqual(expect.any(String));
    expect(cache.acquireLock('kyteAuthLock:5511999999999', 1000)).toBeNull();

    cache.clear();

    expect(cache.acquireLock('kyteAuthLock:5511999999999', 1000)).toEqual(expect.any(String));
  });
});
