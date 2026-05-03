import { afterEach, describe, expect, it, vi } from 'vitest';
import { SdkSessionAdapter } from '../../../../infrastructure/persistence/services/SdkSessionAdapter.js';

vi.mock('../../../../shared/mappers/conversation.js', () => ({
  apiSessionToAgentItems: vi.fn((dto) =>
    (dto.messages ?? []).map((m: { role: string; content: string }) => ({ role: m.role, content: m.content }))
  ),
  agentItemsToApiTurns: vi.fn().mockReturnValue([]),
  isConversationMessage: vi.fn((item: unknown) => {
    const entry = item as Record<string, unknown> | null | undefined;
    const type = String(entry?.type ?? 'message').toLowerCase();
    return type === 'message';
  }),
  isSDKContextItem: vi.fn((item: unknown) => {
    const entry = item as Record<string, unknown> | null | undefined;
    if (!entry) return false;
    const type = String(entry.type ?? 'message').toLowerCase();
    return type === 'message' || type === 'reasoning' || type === 'reasoning_text';
  }),
}));

describe('SdkSessionAdapter', () => {
  const identity = { aid: 'a1', uid: 'u1', wid: 'w1' };
  const getSessionMock = vi.fn();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function createAdapter() {
    return new SdkSessionAdapter({
      sessionId: 'sess-1',
      identity,
      httpClient: { getSession: getSessionMock, addMessages: vi.fn() } as unknown as InstanceType<typeof import('../../../../infrastructure/external/clients/conversation/ConversationHistoryApiClient.js').ConversationHistoryApiClient>,
    });
  }

  it('retries getItems on subsequent calls after API failure instead of caching empty result', async () => {
    getSessionMock.mockRejectedValueOnce(new Error('API down'));

    const adapter = createAdapter();

    // First call fails — should return empty but NOT cache it
    const firstResult = await adapter.getItems();
    expect(firstResult).toEqual([]);

    // Second call should retry the API, not return cached []
    getSessionMock.mockResolvedValueOnce({
      messages: [{ role: 'user', content: 'hello' }],
    });

    const secondResult = await adapter.getItems();
    expect(secondResult).toEqual([{ role: 'user', content: 'hello' }]);
    expect(getSessionMock).toHaveBeenCalledTimes(2);
  });

  it('caches items after successful fetch', async () => {
    getSessionMock.mockResolvedValueOnce({
      messages: [{ role: 'user', content: 'cached' }],
    });

    const adapter = createAdapter();

    const firstResult = await adapter.getItems();
    expect(firstResult).toEqual([{ role: 'user', content: 'cached' }]);

    // Second call uses cache — API not called again
    const secondResult = await adapter.getItems();
    expect(secondResult).toEqual([{ role: 'user', content: 'cached' }]);
    expect(getSessionMock).toHaveBeenCalledTimes(1);
  });
});
