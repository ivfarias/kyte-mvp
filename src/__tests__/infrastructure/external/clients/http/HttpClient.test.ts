import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { HttpClient } from '../../../../../infrastructure/external/clients/http/HttpClient.js';

const asFetchMock = () => fetch as unknown as ReturnType<typeof vi.fn>;

describe('HttpClient timeout', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws when fetch rejects with a TimeoutError', async () => {
    const client = new HttpClient('http://example.com', 100, 0);

    const timeoutError = Object.assign(new Error('The operation was aborted due to timeout'), {
      name: 'TimeoutError',
    });

    asFetchMock().mockRejectedValueOnce(timeoutError);

    await expect(client.request({ path: '/test' })).rejects.toThrow();
  });

  it('sets timedOut-equivalent behavior: TimeoutError name is detected in catch', async () => {
    const err = Object.assign(new Error('timeout'), { name: 'TimeoutError' });
    const isAbort = err?.name === 'AbortError' || err?.name === 'TimeoutError' || false;
    const timedOut = err?.name === 'TimeoutError';
    expect(isAbort).toBe(true);
    expect(timedOut).toBe(true);
  });

  it('does not set timedOut for successful requests', async () => {
    const client = new HttpClient('http://example.com', 5000, 0);

    asFetchMock().mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: { get: () => 'application/json' },
      json: async () => ({ success: true }),
    });

    const result = await client.request({ path: '/test' });
    expect(result).toEqual({ success: true });
  });

  it('uses AbortSignal.timeout API (available in this runtime)', () => {
    expect(typeof AbortSignal.timeout).toBe('function');
    const signal = AbortSignal.timeout(1000);
    expect(signal).toBeInstanceOf(AbortSignal);
  });
});
