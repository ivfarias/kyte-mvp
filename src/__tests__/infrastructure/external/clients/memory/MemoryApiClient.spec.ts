import { describe, expect, it, vi } from 'vitest';

import { MemoryApiClient } from '../../../../../infrastructure/external/clients/memory/MemoryApiClient.js';

type MemoryHttpClient = ConstructorParameters<typeof MemoryApiClient>[0];

describe('MemoryApiClient retry configuration', () => {
  it('sends listLTM requests with noRetryStatuses=[404]', async () => {
    const request = vi.fn().mockResolvedValue({ entries: [] });
    const client = new MemoryApiClient({ request } as unknown as MemoryHttpClient);

    await client.listLTM({ aid: 'aid', uid: 'uid', wid: 'wid', limit: 10 });

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'GET',
        path: '/ltm',
        noRetryStatuses: [404],
      })
    );
  });

  it('sends detailed LTM requests with noRetryStatuses=[404]', async () => {
    const request = vi.fn().mockResolvedValue({ entries: [] });
    const client = new MemoryApiClient({ request } as unknown as MemoryHttpClient);

    await client.getByUserDetailed({ aid: 'aid', uid: 'uid', wid: 'wid', limit: 10 });

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'GET',
        path: '/ltm/by-user-detailed',
        noRetryStatuses: [404],
      })
    );
  });
});
