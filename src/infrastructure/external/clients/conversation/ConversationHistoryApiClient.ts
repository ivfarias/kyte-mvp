import { conversationLogger } from "../../../../shared/utils/logging.js";
import { HttpClient, conversationHttpClient } from '../http/HttpClient.js';
import { isHttpStatus } from '../http/errorStatus.js';
import { isoNow, ensureIsoTimestamp } from '../../../../shared/utils/apiPayloads.js';
import { config } from '../../../../shared/config/config.js';
import { DEFAULT_AGENT_TYPE } from '../../../../shared/constants/agent.js';

export type ApiRole = 'user' | 'assistant';
export interface ApiMessage {
  role: ApiRole;
  message: string;
  timestamp?: string;
  id?: string | null;
  type?: string | null;
  content?: string | null;
  tool_call_id?: string | null;
  metadata?: Record<string, unknown>;
}

export interface SessionDTO {
  id?: string;
  session_id: string;
  aid?: string | null;
  uid?: string | null;
  wid?: string | null;
  agentType?: string | null;
  title?: string | null;
  active?: boolean;
  creationDate?: string | null;
  creation_date?: string | null;
  lastInteractionAt?: string | null;
  messages: { role: ApiRole; content: string; timestamp?: string; metadata?: Record<string, unknown> }[];
}

export interface ListSessionsDTO { sessions: SessionDTO[] }

type SessionListFilter = {
  aid?: string;
  uid?: string;
  wid?: string;
  session_id?: string;
  agentType?: string;
  limit?: number;
  skip?: number;
};

const SESSION_LOOKUP_TIMEOUT_MS = Math.max(1_000, Math.min(config.conversationApi.timeoutMs, 8_000));
const SESSION_WRITE_TIMEOUT_MS = Math.max(1_000, Math.min(config.conversationApi.timeoutMs, 6_000));

export class ConversationHistoryApiClient {
  private http: HttpClient;

  constructor(http?: HttpClient) {
    this.http = http || conversationHttpClient;
  }

  async findLatestSession(args: { aid: string; uid: string; wid?: string | null }): Promise<SessionDTO | null> {
    const { aid, uid, wid } = args;

    const baseFilter: SessionListFilter = {
      aid,
      uid,
      wid: wid ?? undefined,
      limit: 1,
    };

    const filters: SessionListFilter[] = [
      { ...baseFilter, agentType: DEFAULT_AGENT_TYPE },
      baseFilter,
    ];

    for (const filter of filters) {
      const list = await this.listSessions(filter);
      const existing = list.sessions?.[0] ?? null;
      if (existing?.session_id) {
        if (!filter.agentType) {
          if (process.env.NODE_ENV !== 'test') {
            conversationLogger.warn('Found session without matching agentType; falling back to single-session reuse', {
              uid,
              session_id: existing.session_id,
            });
          }
        } else {
          conversationLogger.info('Reusing existing session_id for user', { uid, session_id: existing.session_id });
        }
        return existing;
      }
    }

    return null;
  }

  async createSession(args: { aid: string; uid: string; wid?: string | null; metadata?: Record<string, unknown> }): Promise<SessionDTO> {
    const { aid, uid, wid, metadata } = args;
    const creationIso = isoNow();
    const payload: Record<string, unknown> = {
      aid,
      uid,
      wid: wid ?? undefined,
      creationDate: creationIso,
      creation_date: creationIso,
      agentType: DEFAULT_AGENT_TYPE,
    };
    if (metadata && Object.keys(metadata).length > 0) {
      payload.metadata = metadata;
    }
    const res = await this.http.request<SessionDTO>({
      method: 'POST',
      path: '/create-conversation-session',
      body: payload,
      timeoutMs: SESSION_LOOKUP_TIMEOUT_MS,
      retries: 0,
    });
    conversationLogger.info('Created new session', { session_id: res.session_id, uid });
    return res;
  }

  async getSession(sessionId: string): Promise<SessionDTO> {
    try {
      return await this.http.request<SessionDTO>({
        method: 'GET',
        path: '/conversation-session',
        query: { session_id: sessionId },
        timeoutMs: SESSION_LOOKUP_TIMEOUT_MS,
        retries: 0,
        silentStatuses: [404],
      });
    } catch (error) {
      if (isHttpStatus(error, 404)) {
        conversationLogger.info('Conversation session not found; treating as empty history', { session_id: sessionId });
        return { session_id: sessionId, messages: [] };
      }
      throw error;
    }
  }

  async addMessages(
    sessionId: string,
    messages: ApiMessage[],
    creationDate: string,
    identity: { aid: string; uid: string; wid: string },
    headers?: { idem?: string }
  ): Promise<SessionDTO> {
    const normalized = messages.map((message) => {
      const timestampIso = ensureIsoTimestamp(message.timestamp);
      return {
        id: message.id ?? null,
        type: message.type ?? 'message',
        role: message.role,
        message: message.message,
        content: message.content ?? message.message,
        timestamp: timestampIso,
        tool_call_id: message.tool_call_id ?? null,
        metadata: message.metadata ?? undefined,
      };
    });

    const timestamps = normalized
      .map((msg) => msg.timestamp)
      .filter((value): value is string => typeof value === 'string' && value.length > 0)
      .map((value) => new Date(value).getTime())
      .filter((value) => Number.isFinite(value));
    const startDate = timestamps.length > 0 ? new Date(Math.min(...timestamps)).toISOString() : creationDate;
    const endDate = timestamps.length > 0 ? new Date(Math.max(...timestamps)).toISOString() : creationDate;

    const body = {
      session_id: sessionId,
      aid: identity.aid,
      uid: identity.uid,
      wid: identity.wid,
      agentType: DEFAULT_AGENT_TYPE,
      user_interaction: normalized.map((msg) => ({
        role: msg.role,
        message: msg.message,
        metadata: msg.metadata,
      })),
      creationDate,
      creation_date: creationDate,
      start_date: startDate,
      end_date: endDate,
    };

    return await this.http.request<SessionDTO>({
      method: 'PUT',
      path: '/add-conversation-message',
      body,
      headers,
      timeoutMs: SESSION_WRITE_TIMEOUT_MS,
      retries: 0,
    });
  }

  // TODO(DEF-5-001): no production call sites. Used by tests only.
  async updateTitle(sessionId: string, title: string): Promise<void> {
    await this.http.request({
      method: 'PUT',
      path: '/update-conversation-title',
      body: { session_id: sessionId, title },
      noRetryStatuses: [400, 404],
    });
  }

  async listSessions(filter: SessionListFilter): Promise<ListSessionsDTO> {
    return await this.http.request<ListSessionsDTO>({
      method: 'GET',
      path: '/list-conversation-sessions',
      query: filter,
      timeoutMs: SESSION_LOOKUP_TIMEOUT_MS,
      retries: 0,
      noRetryStatuses: [400],
    });
  }
}

export const conversationApiClient = new ConversationHistoryApiClient();
