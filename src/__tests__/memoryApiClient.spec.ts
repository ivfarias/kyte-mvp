import { describe, expect, it, vi } from 'vitest';

import { MemoryApiClient } from '../infrastructure/external/clients/memory/MemoryApiClient.js';

type MemoryHttpClient = ConstructorParameters<typeof MemoryApiClient>[0];

const clientWithMock = (request: ReturnType<typeof vi.fn>) =>
  new MemoryApiClient({ request } as unknown as MemoryHttpClient);

describe('MemoryApiClient', () => {
  it('listLTM uses no-retry 404-safe options and returns empty entries on 404', async () => {
    const notFound = Object.assign(new Error('HTTP 404 Not Found'), { status: 404 });
    const request = vi.fn().mockRejectedValueOnce(notFound);
    const client = clientWithMock(request);

    const result = await client.listLTM({ aid: 'aid', uid: 'uid' });

    expect(result).toEqual({ entries: [] });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[0]).toMatchObject({
      method: 'GET',
      path: '/ltm',
      query: { aid: 'aid', uid: 'uid' },
      noRetryStatuses: [404],
      silentStatuses: [404],
    });
  });

  it('listLTM propagates 500 errors (no retries suppression)', async () => {
    const serverError = Object.assign(new Error('HTTP 500 Server Error'), { status: 500 });
    const request = vi.fn().mockRejectedValueOnce(serverError);
    const client = clientWithMock(request);

    await expect(client.listLTM({ aid: 'aid' })).rejects.toThrow('500');
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[0]).toMatchObject({
      noRetryStatuses: [404],
      silentStatuses: [404],
    });
  });

  it('getByUserDetailed also applies 404 no-retry protection', async () => {
    const notFound = Object.assign(new Error('HTTP 404 Not Found'), { status: 404 });
    const request = vi.fn().mockRejectedValueOnce(notFound);
    const client = clientWithMock(request);

    const result = await client.getByUserDetailed({ aid: 'aid' });

    expect(result).toEqual({ entries: [] });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[0]).toMatchObject({
      method: 'GET',
      path: '/ltm/by-user-detailed',
      noRetryStatuses: [404],
      silentStatuses: [404],
    });
  });
});
