import type { AgentInputItem } from '@openai/agents';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserProfileService } from '../../../../infrastructure/persistence/services/UserProfileService.js';
import { CacheService } from '../../../../infrastructure/persistence/services/CacheService.js';

describe('UserProfileService conversation thread normalization', () => {
  const userId = 'user-1';
  const sessionId = 'sid-1';
  const messageItem = {
    type: 'message',
    role: 'assistant',
    content: [{ type: 'output_text', text: 'Resposta anterior.' }],
  } as AgentInputItem;
  const toolItem = {
    type: 'tool_call_item',
    rawItem: {
      name: 'connect_kyte_account',
      listener: () => undefined,
    },
  } as unknown as AgentInputItem;

  beforeEach(() => {
    CacheService.getInstance().clear();
  });

  it('drops non-message cached items when loading thread history', async () => {
    const cache = CacheService.getInstance();
    cache.setConversationThread(userId, sessionId, [toolItem, messageItem]);

    const service = new UserProfileService();
    const loaded = await service.loadConversationThread(userId, sessionId, cache);

    expect(loaded).toEqual([messageItem]);
    expect(cache.getConversationThread(userId, sessionId)).toEqual([messageItem]);
  });

  it('rejects transcript writes outside the native Session path', async () => {
    const cache = CacheService.getInstance();
    const service = new UserProfileService();

    await expect(
      service.saveConversationThread(userId, sessionId, [toolItem, messageItem], cache)
    ).rejects.toThrow('Conversation transcript writes must go through the SDK Session path');

    expect(cache.getConversationThread(userId, sessionId)).toBeUndefined();
  });
});
