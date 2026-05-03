import type { AgentInputItem } from '@openai/agents';
import type { Session } from '@openai/agents-core';
import { ConversationHistoryApiClient } from '../../external/clients/conversation/ConversationHistoryApiClient.js';
import { conversationLogger } from '../../../shared/utils/logging.js';
import {
  apiSessionToAgentItems,
  agentItemsToApiTurns,
  isConversationMessage,
  isSDKContextItem,
} from '../../../shared/mappers/conversation.js';
import type { CacheService } from './CacheService.js';
import { THREAD_TTL_MS } from '../../../shared/constants/cache.js';

export interface SdkSessionAdapterOptions {
  sessionId: string;
  identity: { aid: string; uid: string; wid: string };
  httpClient?: ConversationHistoryApiClient;
  cache?: CacheService;
  cacheUserId?: string;
  /**
   * Pre-loaded history from a prior loadConversationThread call.
   * When provided, getItems() returns this data on first call instead of
   * fetching from the API, avoiding a round-trip and ensuring continuity
   * for the current turn before the session has been re-persisted.
   */
  initialHistory?: AgentInputItem[];
}

function agentItemsToApiMessages(
  items: AgentInputItem[],
  creationDate: string
): { role: 'user' | 'assistant'; message: string; content: string; timestamp: string; type: string; metadata?: Record<string, unknown> }[] {
  return agentItemsToApiTurns(items).map((turn) => ({
    role: turn.role,
    message: turn.message,
    content: turn.content ?? turn.message,
    timestamp: turn.timestamp ?? creationDate,
    type: turn.type ?? 'message',
    metadata: turn.metadata,
  }));
}

function normalizeConversationItems(items: AgentInputItem[] | undefined): AgentInputItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  return items.filter((item) => isSDKContextItem(item));
}

export class SdkSessionAdapter implements Session {
  private readonly _sessionId: string;
  private readonly _identity: { aid: string; uid: string; wid: string };
  private readonly _client: ConversationHistoryApiClient;
  private readonly _cache: CacheService | undefined;
  private readonly _cacheUserId: string | undefined;
  private _creationDate: string;
  private _initialHistory: AgentInputItem[] | undefined;
  private _cachedItems: AgentInputItem[] | undefined;

  constructor(options: SdkSessionAdapterOptions) {
    this._sessionId = options.sessionId;
    this._identity = options.identity;
    this._client = options.httpClient ?? new ConversationHistoryApiClient();
    this._cache = options.cache;
    this._cacheUserId = options.cacheUserId;
    this._creationDate = new Date().toISOString();
    this._initialHistory = options.initialHistory;
  }

  async getSessionId(): Promise<string> {
    return this._sessionId;
  }

  async getItems(): Promise<AgentInputItem[]> {
    if (this._initialHistory !== undefined) {
      this._cachedItems = normalizeConversationItems(this._initialHistory);
      this._initialHistory = undefined;
      this.syncSharedCache(this._cachedItems);
      return this._cachedItems;
    }
    if (this._cachedItems !== undefined) {
      return this._cachedItems;
    }
    try {
      const dto = await this._client.getSession(this._sessionId);
      if (dto.creationDate || dto.creation_date) {
        this._creationDate = dto.creationDate ?? dto.creation_date ?? this._creationDate;
      }
      this._cachedItems = normalizeConversationItems(apiSessionToAgentItems(dto));
      this.syncSharedCache(this._cachedItems);
      return this._cachedItems;
    } catch {
      // Don't cache failure — allow retry on next call
      return [];
    }
  }

  async addItems(items: AgentInputItem[]): Promise<void> {
    if (items.length === 0) return;

    // Only persist human-readable message items to the API backend
    const conversationItems = items.filter((item) => isConversationMessage(item));
    const apiMessages = agentItemsToApiMessages(conversationItems, this._creationDate);

    // All SDK-relevant items (messages + reasoning) kept in memory to preserve
    // reasoning+message pairs required by reasoning models on subsequent turns
    const cacheItems = items.filter((item) => isSDKContextItem(item));

    if (apiMessages.length === 0) {
      this.appendConversationItems(cacheItems);
      return;
    }

    try {
      await this._client.addMessages(
        this._sessionId,
        apiMessages,
        this._creationDate,
        this._identity
      );
      this.appendConversationItems(cacheItems);
    } catch (error) {
      conversationLogger.error(
        'SdkSessionAdapter.addItems: failed to persist conversation turn',
        error as Error,
        { sessionId: this._sessionId, messageCount: apiMessages.length }
      );
      throw error;
    }
  }

  async popItem(): Promise<AgentInputItem | undefined> {
    // The conversation API does not support popping individual messages.
    // This is a no-op that returns undefined rather than attempting a
    // read-modify-write that could race with concurrent runner activity.
    return undefined;
  }

  async clearSession(): Promise<void> {
    // The conversation API does not support clearing a session.
    // Clearing is only expected in test fixtures or edge-case admin tools.
    // Idempotent: a second clear is also a no-op.
    return undefined;
  }

  private appendConversationItems(items: AgentInputItem[]): void {
    if (items.length === 0) return;
    if (this._cachedItems !== undefined) {
      this._cachedItems = [...this._cachedItems, ...items];
      this.syncSharedCache(this._cachedItems);
      return;
    }
    if (this._initialHistory !== undefined) {
      this._initialHistory = [...this._initialHistory, ...items];
      this.syncSharedCache(this._initialHistory);
      return;
    }
    this._cachedItems = [...items];
    this.syncSharedCache(this._cachedItems);
  }

  private syncSharedCache(items: AgentInputItem[]): void {
    if (!this._cache || !this._cacheUserId) return;
    this._cache.setConversationThread(this._cacheUserId, this._sessionId, items, THREAD_TTL_MS);
    this._cache.setConversationThread(this._cacheUserId, null, items, THREAD_TTL_MS);
  }
}
