import { afterEach, describe, expect, it, vi } from 'vitest';

import { HttpClient } from '../infrastructure/external/clients/http/HttpClient.js';
import { UserProfileApiClient } from '../infrastructure/external/clients/profile/UserProfileApiClient.js';

describe('UserProfileApiClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function buildClient(retries = 1): UserProfileApiClient {
    const http = new HttpClient('https://profile-api.test', 5_000, retries);
    return new UserProfileApiClient(http);
  }

  it('does not retry putProfile when API returns 400', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('bad request', { status: 400, statusText: 'Bad Request' })
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = buildClient(2);

    await expect(
      client.putProfile({ aid: 'aid', uid: 'uid', wid: 'wid' })
    ).rejects.toThrow('HTTP 400');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not retry putProfile when API returns 404', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('not found', { status: 404, statusText: 'Not Found' })
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = buildClient(2);

    await expect(
      client.putProfile({ aid: 'aid', uid: 'uid', wid: 'wid' })
    ).rejects.toThrow('HTTP 404');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries putProfile when API returns 500', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('server error', { status: 500, statusText: 'Internal Server Error' })
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = buildClient(1);

    await expect(
      client.putProfile({ aid: 'aid', uid: 'uid', wid: 'wid' })
    ).rejects.toThrow('HTTP 500');

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry migrateAid when API returns 409', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('conflict', { status: 409, statusText: 'Conflict' })
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = buildClient(2);

    await expect(
      client.migrateAid({
        wid: 'wid',
        uid: 'uid',
        source_aid: 'source-aid',
        target_aid: 'target-aid',
        target_wid: 'wid',
        target_uid: 'uid',
      })
    ).rejects.toThrow('HTTP 409');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
