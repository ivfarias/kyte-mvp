import { openai } from '../../agents/core/openai.js';
import {
  DEFAULT_OPENAI_TEXT_MODEL,
  buildDefaultOpenAIChatCompletionSettings,
} from '../../shared/constants/agent.js';
import { updateBusinessProfile } from '../../tools/profile/updateBusinessProfile.js';
import type { BusinessProfile } from '../../shared/types/UserProfile.js';
import { createLogger, maskId } from '../../shared/utils/logging.js';
import { ConversationHistoryApiClient, type SessionDTO } from '../external/clients/conversation/ConversationHistoryApiClient.js';
import { memoryApiClient, type STMDocument } from '../external/clients/memory/MemoryApiClient.js';
import { UserProfileService } from '../persistence/services/UserProfileService.js';

const logger = createLogger('PostInactivityMemoryCron');
const HOUR_MS = 60 * 60 * 1000;
const WINDOW_MIN_AGE_MS = 4 * HOUR_MS;
const WINDOW_MAX_AGE_MS = 6 * HOUR_MS;
const MAX_SESSION_SCAN = 200;
const SESSION_PAGE_SIZE = 50;

interface ExtractedMemoryPayload {
  should_write?: boolean;
  business?: {
    category?: string;
    service_channels?: string[];
    revenue_tier?: string;
    city?: string;
    registration_status?: string;
    pain_points?: string[];
    kyte_features_used?: string[];
    business_name?: string;
    business_description?: string;
  };
}

export interface PostInactivityMemoryCronResult {
  scanned: number;
  candidates: number;
  skippedWindow: number;
  skippedAlreadyWritten: number;
  skippedSlot: number;
  skippedNoSession: number;
  skippedNoSignal: number;
  writes: number;
  errors: number;
}

function asDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function ageMs(now: Date, timestamp: Date): number {
  return now.getTime() - timestamp.getTime();
}

function isWithinInactivityWindow(now: Date, timestamp: Date): boolean {
  const delta = ageMs(now, timestamp);
  return delta >= WINDOW_MIN_AGE_MS && delta <= WINDOW_MAX_AGE_MS;
}

function normalizeString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.trim() || undefined;
}

function normalizeArray(value: unknown, max: number): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const normalized = value
    .map((item) => normalizeString(item))
    .filter((item): item is string => typeof item === 'string');
  if (normalized.length === 0) return undefined;
  return Array.from(new Set(normalized)).slice(0, max);
}

function normalizeBusinessPayload(input: ExtractedMemoryPayload['business']): Partial<BusinessProfile> | undefined {
  if (!input || typeof input !== 'object') return undefined;

  const entries: [string, string | string[] | undefined][] = [
    ['category', normalizeString(input.category)],
    ['service_channels', normalizeArray(input.service_channels, 20)],
    ['revenue_tier', normalizeString(input.revenue_tier)],
    ['city', normalizeString(input.city)],
    ['registration_status', normalizeString(input.registration_status)],
    ['pain_points', normalizeArray(input.pain_points, 3)],
    ['kyte_features_used', normalizeArray(input.kyte_features_used, 5)],
    ['business_name', normalizeString(input.business_name)],
    ['business_description', normalizeString(input.business_description)],
  ];

  const business = Object.fromEntries(
    entries.filter(([, v]) => v != null)
  ) as Partial<BusinessProfile>;

  return Object.keys(business).length > 0 ? business : undefined;
}

function renderConversationForExtraction(messages: Array<{ role?: string; content?: string }>): string {
  return messages
    .filter((message) => normalizeString(message.content))
    .slice(-24)
    .map((message) => {
      const role = normalizeString(message.role) ?? 'unknown';
      const content = normalizeString(message.content) ?? '';
      return `${role}: ${content}`;
    })
    .join('\n');
}

function extractMessagesFromSTM(stm: STMDocument | null): Array<{ role?: string; content?: string }> {
  if (!Array.isArray(stm?.messages)) return [];
  return stm!.messages.map((message) => ({
    role: normalizeString(message.role),
    content: normalizeString(message.content),
  }));
}

export class PostInactivityMemoryCron {
  private readonly conversationApiClient: ConversationHistoryApiClient;
  private readonly userProfileService: UserProfileService;

  constructor(
    userProfileService?: UserProfileService,
    conversationApiClient?: ConversationHistoryApiClient,
  ) {
    this.userProfileService = userProfileService ?? new UserProfileService();
    this.conversationApiClient = conversationApiClient ?? new ConversationHistoryApiClient();
  }

  async run(now = new Date()): Promise<PostInactivityMemoryCronResult> {
    const result: PostInactivityMemoryCronResult = {
      scanned: 0,
      candidates: 0,
      skippedWindow: 0,
      skippedAlreadyWritten: 0,
      skippedSlot: 0,
      skippedNoSession: 0,
      skippedNoSignal: 0,
      writes: 0,
      errors: 0,
    };

    const sessions = await this.listRecentSessions();
    const uniqueSessions = this.deduplicateSessions(sessions);

    for (const session of uniqueSessions) {
      result.scanned += 1;
      const userId = this.resolveUserId(session);
      if (!userId) {
        result.skippedNoSession += 1;
        continue;
      }

      try {
        const profile = await this.userProfileService.getUserProfile(userId);
        if (!profile) {
          result.skippedNoSession += 1;
          continue;
        }

        const lastMessageAt = asDate(profile.progress?.last_message_at);
        if (!lastMessageAt || !isWithinInactivityWindow(now, lastMessageAt)) {
          result.skippedWindow += 1;
          continue;
        }

        const lastMemoryWrittenAt = asDate(profile.meta?.last_memory_written_at);
        if (lastMemoryWrittenAt && lastMemoryWrittenAt.getTime() >= lastMessageAt.getTime()) {
          result.skippedAlreadyWritten += 1;
          continue;
        }

        const sessionId = normalizeString(profile.session?.sessionId) ?? normalizeString(session.session_id);
        if (!sessionId) {
          result.skippedNoSession += 1;
          continue;
        }

        const stm = await memoryApiClient.getSTM(sessionId);
        if ((stm?.slots as Record<string, unknown> | undefined)?.memory_written === true) {
          result.skippedSlot += 1;
          continue;
        }

        result.candidates += 1;

        const messages = extractMessagesFromSTM(stm);
        if (messages.length === 0) {
          result.skippedNoSignal += 1;
          continue;
        }

        const extracted = await this.extractBusinessSignals(messages, profile.business ?? {});
        const businessUpdate = normalizeBusinessPayload(extracted.business);

        if (!extracted.should_write || !businessUpdate) {
          result.skippedNoSignal += 1;
          continue;
        }

        const toolResult = await updateBusinessProfile({
          userId,
          aid: profile.aid ?? userId,
          uid: profile.uid ?? userId,
          wid: profile.wid ?? userId,
          business: businessUpdate,
          userProfileService: this.userProfileService,
        });

        if (toolResult.success) {
          result.writes += 1;
        } else {
          result.errors += 1;
          logger.warn('Cron update_user_profile call failed', {
            userId: maskId(userId),
            error: toolResult.error,
          });
        }
      } catch (error) {
        result.errors += 1;
        logger.error('Failed cron candidate processing', error as Error, {
          userId: maskId(userId),
          sessionId: session.session_id,
        });
      }
    }

    return result;
  }

  private deduplicateSessions(sessions: SessionDTO[]): SessionDTO[] {
    const seen = new Set<string>();
    const unique: SessionDTO[] = [];

    for (const session of sessions) {
      const key = normalizeString(session.session_id) ?? `${normalizeString(session.wid) ?? ''}:${normalizeString(session.uid) ?? ''}`;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      unique.push(session);
    }

    return unique;
  }

  private resolveUserId(session: SessionDTO): string | null {
    return normalizeString(session.wid) ?? normalizeString(session.uid) ?? null;
  }

  private async listRecentSessions(): Promise<SessionDTO[]> {
    const sessions: SessionDTO[] = [];
    let skip = 0;

    while (sessions.length < MAX_SESSION_SCAN) {
      const response = await this.conversationApiClient.listSessions({
        limit: SESSION_PAGE_SIZE,
        skip,
      });

      const batch = Array.isArray(response.sessions) ? response.sessions : [];
      if (batch.length === 0) break;

      sessions.push(...batch);
      if (batch.length < SESSION_PAGE_SIZE) break;

      skip += batch.length;
    }

    return sessions.slice(0, MAX_SESSION_SCAN);
  }

  private async extractBusinessSignals(
    messages: Array<{ role?: string; content?: string }>,
    currentBusiness: BusinessProfile
  ): Promise<ExtractedMemoryPayload> {
    const transcript = renderConversationForExtraction(messages);
    if (!transcript) {
      return { should_write: false };
    }

    const currentBusinessLiteral = JSON.stringify(currentBusiness ?? {});

    const completion = await openai.chat.completions.create({
      model: DEFAULT_OPENAI_TEXT_MODEL,
      ...buildDefaultOpenAIChatCompletionSettings(),
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: [
            'You extract durable business memory from a WhatsApp conversation.',
            'Return JSON only with shape:',
            '{"should_write": boolean, "business": {"category"?: string, "service_channels"?: string[], "revenue_tier"?: string, "city"?: string, "registration_status"?: string, "pain_points"?: string[], "kyte_features_used"?: string[], "business_name"?: string, "business_description"?: string}}',
            'Rules:',
            '- Extract only stable facts that are likely useful in future conversations.',
            '- Ignore one-off statements, transient problems, and operational chatter.',
            '- If nothing durable surfaced, return {"should_write": false, "business": {}}.',
            '- Arrays must be concise. pain_points max 3. kyte_features_used max 5.',
            '- Prefer high-confidence facts explicitly stated by the user.',
            `Current business memory: ${currentBusinessLiteral}`,
          ].join('\n'),
        },
        {
          role: 'user',
          content: transcript,
        },
      ],
    });

    const raw = completion.choices?.[0]?.message?.content;
    const parsed = raw ? JSON.parse(raw) : {};

    return {
      should_write: typeof parsed?.should_write === 'boolean' ? parsed.should_write : false,
      business: parsed?.business,
    };
  }
}
