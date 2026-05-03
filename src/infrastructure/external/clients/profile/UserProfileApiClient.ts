import { HttpClient, conversationHttpClient } from '../http/HttpClient.js';
import { DEFAULT_HTTP_TIMEOUT_MS } from '../../../../shared/constants/http.js';
import type { SkillDefinition } from '../../../../shared/types/Skill.js';
import type { ConversationState, SubscriptionInfo } from '../../../../shared/types/UserProfile.js';

export interface GetProfileQuery {
  aid: string;
  uid: string;
  wid: string;
}

export interface ProfileSubscriptionPayload {
  plan: SubscriptionInfo['plan'];
  status: SubscriptionInfo['status'];
  buy_date?: string;
  end_date?: string;
  tolerance_date?: string;
  recurrence?: SubscriptionInfo['recurrence'];
}

export interface PutProfilePayload {
  aid: string;
  uid: string;
  wid: string;
  preferences?: Record<string, unknown>;
  profiling?: Record<string, unknown>;
  meta?: Record<string, unknown>;
  identities?: string[];
  progress?: Record<string, unknown>;
  session?: Record<string, unknown>;
  active?: boolean;
  aid_original?: string;
  uid_original?: string;
  wid_original?: string;
  kyte_user?: boolean;
  subscription?: ProfileSubscriptionPayload;
  skills?: SkillDefinitionDTO[];
}

export interface AidMigrationPayload {
  wid: string;
  uid: string;
  source_aid: string;
  target_aid: string;
  target_wid: string;
  target_uid?: string;
}

export interface AidMigrationResponse {
  migrated_counts: Record<string, number>;
}

export type SkillDefinitionDTO = SkillDefinition;

export interface UserProfileDTO {
  _id?: string;
  aid?: string | null;
  uid?: string | null;
  wid?: string | null;
  active?: boolean;
  kyte_user?: boolean;
  identities?: string[];
  preferences?: Record<string, unknown> | null;
  profiling?: Record<string, unknown> | null;
  meta?: Record<string, unknown> | null;
  progress?: Record<string, unknown> | null;
  session?: {
    sessionId?: string;
    userId?: string;
    lastTraceId?: string;
    lastRunId?: string;
    lastResponseId?: string;
    lastMessageAt?: string | Date | null;
    conversationState?: ConversationState | null;
  } | null;
  subscription?: SubscriptionInfo | ProfileSubscriptionPayload | null;
  skills?: SkillDefinitionDTO[] | null;
  creationDate?: string | Date | null;
  updatedAt?: string | Date | null;
  dateCreation?: string | Date | null;
  [key: string]: unknown;
}

export class UserProfileApiClient {
  private http: HttpClient;

  constructor(http?: HttpClient) {
    this.http = http || conversationHttpClient;
  }

  async getProfile(query: GetProfileQuery): Promise<UserProfileDTO> {
    return await this.http.request<UserProfileDTO>({
      method: 'GET',
      path: '/user-profile',
      query: query as any,
      timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
      retries: 1,
      silentStatuses: [404],
      noRetryStatuses: [404]
    });
  }

  async putProfile(payload: PutProfilePayload, query?: Partial<GetProfileQuery>): Promise<UserProfileDTO> {
    return await this.http.request<UserProfileDTO>({
      method: 'PUT',
      path: '/user-profile',
      body: payload,
      query: query as any,
      timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
      noRetryStatuses: [400, 404, 422],
    });
  }

  async migrateAid(payload: AidMigrationPayload): Promise<AidMigrationResponse> {
    return await this.http.request<AidMigrationResponse>({
      method: 'POST',
      path: '/aid/migrate',
      body: payload,
      timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
      noRetryStatuses: [400, 404, 409, 422],
    });
  }

  async deactivateProfile(query: GetProfileQuery): Promise<void> {
    const tombstone = `null-${Date.now()}-${Math.floor(Math.random() * 10_000)}`;
    await this.putProfile({
      aid: tombstone,
      uid: tombstone,
      wid: tombstone,
      identities: [`+${tombstone}`],
      preferences: {},
      progress: {},
      active: false,
      kyte_user: false,
      aid_original: query.aid,
      uid_original: query.uid,
      wid_original: query.wid,
    }, query);
  }
}

export const userProfileApiClient = new UserProfileApiClient();
