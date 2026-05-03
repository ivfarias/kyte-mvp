import { HttpClient, conversationHttpClient } from '../http/HttpClient.js';
import { isHttpStatus } from '../http/errorStatus.js';
import { ensureIsoTimestamp, standardAgentType } from '../../../../shared/utils/apiPayloads.js';
import { config } from '../../../../shared/config/config.js';

export interface STMMessagePayload {
  id?: string;
  role: string;
  content: string;
  timestamp?: string;
  tool_call_id?: string | null;
}

export interface STMUpsertPayload {
  session_id: string;
  aid: string;
  uid: string;
  wid: string;
  summary?: string;
  slots?: Record<string, unknown>;
  messages?: STMMessagePayload[];
  mode?: 'append' | 'replace';
}

export interface STMDocument {
  _id?: string;
  session_id: string;
  aid: string;
  uid: string;
  wid: string;
  creationDate?: string;
  updatedAt?: string;
  summary?: string;
  slots?: Record<string, unknown>;
  messages?: STMMessagePayload[];
}

export interface LTMCreatePayload {
  aid: string;
  uid: string;
  wid: string;
  memoryType: 'episodic' | 'semantic' | 'profile' | string;
  sessions?: string[];
  agentType?: string;
  textChunk: string;
  tags?: string[];
  sentiment?: 'positive' | 'negative' | 'neutral';
  dimension?: string | null;
  creationDate?: string;
  updatedAt?: string;
}

export interface LTMEntry {
  id?: string;
  aid: string;
  uid: string;
  wid?: string;
  agentType?: string;
  memoryType?: string;
  textChunk: string;
  tags?: string[];
  sentiment?: 'positive' | 'negative' | 'neutral';
  dimension?: string | null;
  creationDate?: string;
  updatedAt?: string;
  timestamp?: string;
}

export interface LTMListResponse { entries: LTMEntry[] }
export interface LTMDetailedResponse {
  entries?: LTMEntry[];
  memories?: LTMEntry[];
  data?: LTMEntry[];
}

const MEMORY_READ_TIMEOUT_MS = Math.max(1_000, Math.min(config.conversationApi.timeoutMs, 5_000));
const MEMORY_WRITE_TIMEOUT_MS = Math.max(1_000, Math.min(config.conversationApi.timeoutMs, 6_000));

export class MemoryApiClient {
  private http: HttpClient;

  constructor(http?: HttpClient) {
    this.http = http || conversationHttpClient;
  }

  private async requestWithNotFoundFallback<T>(request: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await request();
    } catch (error) {
      if (isHttpStatus(error, 404)) {
        return fallback;
      }
      throw error;
    }
  }

  async putSTM(payload: STMUpsertPayload): Promise<void> {
    const messages = Array.isArray(payload.messages)
      ? payload.messages.map((msg) => ({
          id: msg.id,
          role: msg.role,
          content: msg.content,
          message: msg.content,
          timestamp: ensureIsoTimestamp(msg.timestamp),
          tool_call_id: msg.tool_call_id ?? undefined,
        }))
      : payload.messages;

    const body: Record<string, unknown> = {
      session_id: payload.session_id,
      aid: payload.aid,
      uid: payload.uid,
      wid: payload.wid,
      summary: payload.summary,
      slots: payload.slots,
      messages,
      ...(payload.mode && { upsert_mode: payload.mode }),
    };

    await this.http.request({
      method: 'PUT',
      path: '/stm',
      body,
      timeoutMs: MEMORY_WRITE_TIMEOUT_MS,
      retries: 0,
    });
  }

  async getSTM(sessionId: string): Promise<STMDocument | null> {
    return await this.requestWithNotFoundFallback(
      async () => this.http.request<STMDocument>({
        method: 'GET',
        path: '/stm',
        query: { session_id: sessionId },
        timeoutMs: MEMORY_READ_TIMEOUT_MS,
        retries: 0,
        noRetryStatuses: [404],
        silentStatuses: [404],
      }),
      null
    );
  }

  async createLTM(payload: LTMCreatePayload): Promise<{ id?: string }> {
    const creationDate = payload.creationDate ? ensureIsoTimestamp(payload.creationDate) : undefined;
    const updatedAt = payload.updatedAt ? ensureIsoTimestamp(payload.updatedAt) : creationDate;

    const raw: Record<string, unknown> = {
      aid: payload.aid,
      uid: payload.uid,
      wid: payload.wid,
      memoryType: payload.memoryType,
      sessions: payload.sessions,
      agentType: payload.agentType ? standardAgentType(payload.agentType) : undefined,
      textChunk: payload.textChunk,
      tags: payload.tags,
      sentiment: payload.sentiment,
      dimension: payload.dimension,
      creationDate,
      updatedAt,
    };
    const body = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined));

    return await this.http.request<{ id?: string }>({
      method: 'POST',
      path: '/ltm',
      body,
      timeoutMs: MEMORY_WRITE_TIMEOUT_MS,
      retries: 0,
    });
  }

  async listLTM(filter: { aid?: string; uid?: string; wid?: string; limit?: number; skip?: number }): Promise<LTMListResponse> {
    return await this.requestWithNotFoundFallback(
      async () => this.http.request<LTMListResponse>({
        method: 'GET',
        path: '/ltm',
        query: filter,
        timeoutMs: MEMORY_READ_TIMEOUT_MS,
        retries: 0,
        noRetryStatuses: [404],
        silentStatuses: [404],
      }),
      { entries: [] }
    );
  }

  async getByUserDetailed(
    filter: {
      aid?: string;
      uid?: string;
      wid?: string;
      memoryType?: string;
      limit?: number;
      skip?: number;
    }
  ): Promise<LTMDetailedResponse> {
    return await this.requestWithNotFoundFallback(
      async () => this.http.request<LTMDetailedResponse>({
        method: 'GET',
        path: '/ltm/by-user-detailed',
        query: filter,
        timeoutMs: MEMORY_READ_TIMEOUT_MS,
        retries: 0,
        noRetryStatuses: [404],
        silentStatuses: [404],
      }),
      { entries: [] }
    );
  }
}

export const memoryApiClient = new MemoryApiClient();
