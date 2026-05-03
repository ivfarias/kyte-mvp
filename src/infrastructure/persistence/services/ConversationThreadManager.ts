import type { AgentInputItem } from '@openai/agents';
import { createHash } from 'node:crypto';
import { maskId, conversationLogger } from "../../../shared/utils/logging.js";

import { ConversationHistoryApiClient, conversationApiClient } from '../../external/clients/conversation/ConversationHistoryApiClient.js';
import { config } from '../../../shared/config/config.js';
import { agentItemsToApiTurns, apiSessionToAgentItems } from '../../../shared/mappers/conversation.js';
import { CacheService } from './CacheService.js';
import { buildAgentIdentifiers, ensureIsoTimestamp } from '../../../shared/utils/apiPayloads.js';
import { assertTenantScopeMatch } from './UserSessionService.js';
import { shouldUseConversationApi } from './ProfileFeatureFlags.js';

import type { TenantScope } from '../../../shared/types/TenantScope.js';

function hashMessage(role: unknown, content: unknown): string {
  return createHash('sha256')
    .update(String(role || ''))
    .update('\n')
    .update(String(content || ''))
    .digest('hex');
}

export class ConversationThreadManager {
  private apiClient: ConversationHistoryApiClient | null;

  constructor(apiClient?: ConversationHistoryApiClient | null) {
    this.apiClient = apiClient ?? null;
  }

  async loadConversationThread(userId: string, sessionId: string | null, scope?: TenantScope): Promise<AgentInputItem[]> {
    try {
      if (!shouldUseConversationApi) {
        try {
          const cached = CacheService.getInstance().getConversationThread(userId, sessionId);
          return cached || [];
        } catch {
          return [];
        }
      }
      if (!sessionId) return [];
      const client = this.apiClient || conversationApiClient;
      const session = await client.getSession(sessionId);
      this.assertScopeForSession(scope, session);
      try {
        const cache = CacheService.getInstance();
        const key = `conversation-meta-${userId}-${sessionId}`;
        const serverCount = Array.isArray(session.messages) ? session.messages.length : 0;
        const last = serverCount > 0
          ? session.messages[serverCount - 1] as { role?: unknown; content?: unknown }
          : undefined;
        const lastHash = last ? hashMessage(last.role, last.content) : undefined;
        cache.set(key, { count: serverCount, lastHash });
      } catch { }
      return apiSessionToAgentItems(session);
    } catch (error) {
      if ((error as { code?: unknown })?.code === 'TENANT_SCOPE_MISMATCH') {
        throw error;
      }
      if (process.env.NODE_ENV !== 'test') {
        conversationLogger.error('Error loading conversation thread', error as Error, { userId: maskId(userId) });
      }
      try {
        const cached = CacheService.getInstance().getConversationThread(userId, sessionId);
        return cached || [];
      } catch {
        return [];
      }
    }
  }

  async saveConversationThread(userId: string, sessionId: string, messages: AgentInputItem[], scope?: TenantScope): Promise<void> {
    try {
      if (!shouldUseConversationApi) {
        conversationLogger.info('Conversation API disabled; skipping remote save', { userId: maskId(userId), sessionId });
        return;
      }
      const cache = CacheService.getInstance();
      const key = `conversation-meta-${userId}-${sessionId}`;
      let meta = (cache.get<{ count: number; lastHash?: string }>(key)) || { count: 0 };
      const client = this.apiClient || conversationApiClient;
      const shouldValidateScope = Boolean(scope && scope.aid && scope.uid && scope.wid);
      let remoteMetaLoaded = false;
      const syncMetaFromServer = async (): Promise<void> => {
        if (remoteMetaLoaded) return;
        const session = await client.getSession(sessionId);
        remoteMetaLoaded = true;
        if (shouldValidateScope) {
          this.assertScopeForSession(scope, session);
        }
        const serverCount = Array.isArray(session.messages) ? session.messages.length : 0;
        const last = serverCount > 0
          ? session.messages[serverCount - 1] as { role?: unknown; content?: unknown }
          : undefined;
        const lastHash = last ? hashMessage(last.role, last.content) : undefined;
        meta = { count: serverCount, lastHash };
        cache.set(key, meta);
      };

      if (shouldValidateScope) {
        await syncMetaFromServer();
      } else if (meta.count === 0) {
        try {
          await syncMetaFromServer();
        } catch (err) {
          conversationLogger.warn('syncMetaFromServer failed during zero-count bootstrap', { userId: maskId(userId), error: String(err) });
        }
      }
      const turns = agentItemsToApiTurns(messages);
      if (meta.count > 0 && meta.count <= turns.length) {
        const idx = meta.count - 1;
        const h = hashMessage(turns[idx]?.role, turns[idx]?.message);
        if (meta.lastHash && h !== meta.lastHash) {
          try {
            await syncMetaFromServer();
          } catch (err) {
            conversationLogger.warn('syncMetaFromServer failed during hash mismatch', { userId: maskId(userId), error: String(err) });
          }
        }
      }
      const delta = turns.slice(meta.count);
      if (delta.length > 0) {
        const identifiers = buildAgentIdentifiers(userId);
        const maxBatch = Math.max(1, config.conversationApi.maxBatchMessages || 6);
        for (let i = 0; i < delta.length; i += maxBatch) {
          const batch = delta.slice(i, i + maxBatch);
          const idem = createHash('sha256')
            .update(sessionId)
            .update(':')
            .update(String(meta.count + i))
            .update('-')
            .update(String(meta.count + i + batch.length - 1))
            .update(':')
            .update(batch.map((m) => `${m.role}:${m.message}`).join('|'))
            .digest('hex');
          const firstTimestamp = batch[0]?.timestamp;
          const creationIso = ensureIsoTimestamp(firstTimestamp);
          const res = await client.addMessages(sessionId, batch, creationIso, identifiers, { idem });
          const serverCount = Array.isArray(res.messages) ? res.messages.length : meta.count + batch.length;
          let lastHash: string | undefined;
          if (Array.isArray(res.messages) && res.messages.length > 0) {
            const last = res.messages[res.messages.length - 1] as { role?: unknown; content?: unknown };
            lastHash = hashMessage(last.role, last.content);
          } else if (serverCount > 0) {
            const last = turns[serverCount - 1];
            if (last) {
              lastHash = hashMessage(last.role, (last as { message?: unknown }).message);
            }
          }
          meta = { count: serverCount, lastHash };
          cache.set(key, meta);
        }
      }
      conversationLogger.info('Saved conversation thread via Conversation API', { userId: maskId(userId), sessionId, appended: delta.length });
    } catch (error) {
      if ((error as { code?: unknown })?.code === 'TENANT_SCOPE_MISMATCH') {
        throw error;
      }
      conversationLogger.error('Error saving conversation thread', error as Error, { userId: maskId(userId) });
    }
  }

  private assertScopeForSession(scope: TenantScope | undefined, session: { aid?: string | null; uid?: string | null; wid?: string | null }): void {
    if (!scope) return;
    assertTenantScopeMatch(
      { aid: scope.aid ?? undefined, uid: scope.uid ?? undefined, wid: scope.wid ?? undefined },
      { aid: session.aid ?? undefined, uid: session.uid ?? undefined, wid: session.wid ?? undefined }
    );
  }
}
