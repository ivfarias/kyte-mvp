import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { HttpClient } from '../../../../../../src/infrastructure/external/clients/http/HttpClient.js';

vi.mock('../../../../../../src/shared/config/config.js', () => ({
  config: {
    conversationApi: {
      baseUrl: 'http://localhost:3000',
      timeoutMs: 5000,
      retries: 3,
      subscriptionKey: undefined,
    },
  },
}));

vi.mock('../../../../../../src/shared/utils/logging.js', () => ({
  createLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

describe('HttpClient retry policy', () => {
  const mockResponse = (status: number, statusText = 'OK', body = '') =>
    new Response(body, { status, statusText, headers: { 'Content-Type': 'application/json' } });

  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock = vi.fn();
    global.fetch = fetchMock;
  });

  afterEach(() => {
    vi.useRealTimers();
    // Prevent any post-test callbacks (e.g., AbortSignal.timeout after fake timers
    // are cancelled) from hitting the real fetch. global.fetch is reset to a no-op
    // before vi.useRealTimers() fires its cancellation.
    global.fetch = async () => new Response('{}', { status: 200 });
  });

  describe('retry behavior by status code', () => {
    it('does NOT retry when status is 400 (noRetryStatuses: [400])', async () => {
      const client = new HttpClient('http://test.local');
      let callCount = 0;

      fetchMock.mockImplementation(() => {
        callCount += 1;
        return Promise.resolve(mockResponse(400, 'Bad Request', '{"error":"bad request"}'));
      });

      await expect(client.request({ path: '/test', noRetryStatuses: [400] })).rejects.toThrow();
      expect(callCount).toBe(1);
    });

    it('does NOT retry when status is 404 (noRetryStatuses: [400, 404])', async () => {
      const client = new HttpClient('http://test.local');
      let callCount = 0;

      fetchMock.mockImplementation(() => {
        callCount += 1;
        return Promise.resolve(mockResponse(404, 'Not Found', '{"error":"not found"}'));
      });

      await expect(client.request({ path: '/test', noRetryStatuses: [400, 404] })).rejects.toThrow();
      expect(callCount).toBe(1);
    });

    it('DOES retry when status is 500 (5xx should be retryable)', async () => {
      const client = new HttpClient('http://test.local', 0, 3);
      let callCount = 0;

      fetchMock.mockImplementation(() => {
        callCount += 1;
        return Promise.resolve(mockResponse(500, 'Internal Server Error', '{"error":"server error"}'));
      });

      const requestPromise = client.request({ path: '/test' });
      const rejectionAssertion = expect(requestPromise).rejects.toThrow();

      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(200);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(400);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(600);

      await rejectionAssertion;
      expect(callCount).toBe(4);
    });

    it('DOES retry when status is 503 (service unavailable)', async () => {
      const client = new HttpClient('http://test.local', 0, 2);
      let callCount = 0;

      fetchMock.mockImplementation(() => {
        callCount += 1;
        return Promise.resolve(mockResponse(503, 'Service Unavailable', '{"error":"service unavailable"}'));
      });

      const requestPromise = client.request({ path: '/test' });
      const rejectionAssertion = expect(requestPromise).rejects.toThrow();

      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(200);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(400);

      await rejectionAssertion;
      expect(callCount).toBe(3);
    });

    it('DOES retry when status is 429 (rate limit - should be retryable)', async () => {
      const client = new HttpClient('http://test.local', 0, 2);
      let callCount = 0;

      fetchMock.mockImplementation(() => {
        callCount += 1;
        return Promise.resolve(mockResponse(429, 'Too Many Requests', '{"error":"rate limited"}'));
      });

      const requestPromise = client.request({ path: '/test' });
      const rejectionAssertion = expect(requestPromise).rejects.toThrow();

      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(200);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(400);

      await rejectionAssertion;
      expect(callCount).toBe(3);
    });
  });

  describe('backoff timing', () => {
    it('uses exponential backoff: second retry waits longer than first retry', async () => {
      const client = new HttpClient('http://test.local', 0, 2);
      const callTimes: number[] = [];

      fetchMock.mockImplementation(() => {
        callTimes.push(Date.now());
        return Promise.resolve(mockResponse(500, 'Server Error'));
      });

      const requestPromise = client.request({ path: '/test' });
      const rejectionAssertion = expect(requestPromise).rejects.toThrow();

      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(200);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(400);
      await vi.advanceTimersByTimeAsync(0);

      await rejectionAssertion;

      const firstDelay = callTimes[1] - callTimes[0];
      const secondDelay = callTimes[2] - callTimes[1];
      expect(secondDelay).toBeGreaterThan(firstDelay);
    });

    it('retry delay is at least RETRY_BASE_DELAY_MS apart', async () => {
      const client = new HttpClient('http://test.local', 0, 1);
      const callTimes: number[] = [];

      fetchMock.mockImplementation(() => {
        callTimes.push(Date.now());
        return Promise.resolve(mockResponse(503, 'Service Unavailable'));
      });

      const requestPromise = client.request({ path: '/test' });
      const rejectionAssertion = expect(requestPromise).rejects.toThrow();

      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(200);

      await rejectionAssertion;

      const delay = callTimes[1] - callTimes[0];
      expect(delay).toBeGreaterThanOrEqual(200);
    });

    it('eventually stops retrying after max retries', async () => {
      const client = new HttpClient('http://test.local', 0, 2);
      let callCount = 0;

      fetchMock.mockImplementation(() => {
        callCount += 1;
        return Promise.resolve(mockResponse(500, 'Internal Server Error'));
      });

      const requestPromise = client.request({ path: '/test' });
      const rejectionAssertion = expect(requestPromise).rejects.toThrow();

      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(200);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(400);
      await vi.advanceTimersByTimeAsync(0);

      await rejectionAssertion;
      expect(callCount).toBe(3);
    });
  });

  describe('edge cases', () => {
    it('does retry on network failure (fetch throws)', async () => {
      const client = new HttpClient('http://test.local', 0, 2);
      let callCount = 0;

      fetchMock.mockImplementation(() => {
        callCount += 1;
        return Promise.reject(new TypeError('Failed to fetch'));
      });

      const requestPromise = client.request({ path: '/test' });
      const rejectionAssertion = expect(requestPromise).rejects.toThrow('Failed to fetch');

      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(200);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(400);
      await vi.advanceTimersByTimeAsync(0);

      await rejectionAssertion;
      expect(callCount).toBe(3);
    });

    it('does retry on socket hang up error', async () => {
      const client = new HttpClient('http://test.local', 0, 1);
      let callCount = 0;

      fetchMock.mockImplementation(() => {
        callCount += 1;
        const error = new Error('socket hang up');
        error.name = 'Error'; // Not TimeoutError or AbortError, so it retries
        return Promise.reject(error);
      });

      const requestPromise = client.request({ path: '/test' });
      const rejectionAssertion = expect(requestPromise).rejects.toThrow();

      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(200);
      await vi.advanceTimersByTimeAsync(0);

      await rejectionAssertion;
      expect(callCount).toBe(2);
    });

    it('successful response (200) is returned without retry', async () => {
      const client = new HttpClient('http://test.local', 0, 3);
      let callCount = 0;

      fetchMock.mockImplementation(() => {
        callCount += 1;
        return Promise.resolve(mockResponse(200, 'OK', '{"data":"success"}'));
      });

      const result = await client.request<{ data: string }>({ path: '/test' });
      expect(result).toEqual({ data: 'success' });
      expect(callCount).toBe(1);
    });
  });
});
