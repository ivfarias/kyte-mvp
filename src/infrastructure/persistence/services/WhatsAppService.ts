import type { UserProfile } from "../../../shared/types/UserProfile.js";
import { UserProfileService } from './UserProfileService.js';
import { deriveCanonicalLanguageWithProfileFallback } from './LocaleManager.js';
import { WhatsAppRouter } from '../../messaging/WhatsAppRouter.js';
import { WhatsAppMessage, MessageResponse, MessagePayload, WhatsAppConfig } from "../../../shared/types/WhatsAppTypes.js";

import { openai } from '../../../agents/core/openai.js';
import { config } from '../../../shared/config/config.js';
import { maskId, whatsappServiceLogger } from "../../../shared/utils/logging.js";
import { CacheService } from './CacheService.js';
import { toPlainTextFromMarkdown } from "../../../shared/utils/text.js";
import { MediaProcessingService } from './MediaProcessingService.js';
import { startEventObservation, startSpanObservation, updateObservation, endObservation, updateObservationTrace, type ObservationHandle } from '../../langfuse/observability.js';
import { splitIntoWhatsappChunks } from '../../transport/whatsapp/chunker.js';
import { fallbackMessage, type LocaleCode } from '../../transport/whatsapp/fallbacks.js';
import { WhatsAppInboundPipeline } from '../../transport/whatsapp/inbound/WhatsAppInboundPipeline.js';
import { HttpClient } from '../../external/clients/http/HttpClient.js';
import { DEFAULT_HTTP_TIMEOUT_MS } from '../../../shared/constants/http.js';
import { FIRST_SESSION_TRACE_TAG } from '../../../shared/constants/langfuse.js';
import type { AppRunContext } from '../../../shared/types/AppRunContext.js';
import {
  WHATSAPP_MAX_PAIR_SEND_ATTEMPTS,
  computePairRetryDelayMs,
  computePairSpacingDelayMs,
  isPairRateLimitError,
  sleep,
} from '../../../shared/utils/whatsappRateLimit.js';
import type { HeartbeatContractInput } from '../../../agents/contracts/heartbeat.contract.js';

type TypingIndicatorType = 'text';

interface WhatsAppStatusPayload {
  messaging_product: 'whatsapp';
  status: 'read' | 'typing';
  message_id: string;
  typing_indicator?: { type: TypingIndicatorType };
}

interface WhatsAppStatusResponse {
  success?: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

interface WhatsAppSendResponse {
  messages?: Array<{ id?: string }>;
}

export interface WebhookState {
  profile: UserProfile | null;
  sessionId: string | null;
  locale: string;
  pendingProfileUpdate: Partial<UserProfile>;
  traceId: string;
  userId: string;
  languageCode: LocaleCode;
  languagePreference: string;
  messageId?: string;
  messageText: string;
  hasMedia: boolean;
  mediaType: WhatsAppMessage['type'];
  userMessageObservation: ObservationHandle | null;
  cache?: CacheService;
  requestId?: string;
}

export class WhatsAppService {
  private static readonly MAX_TEXT_CHARS = 4096;
  private static readonly WEBHOOK_ERROR_FALLBACK = 'We are currently unable to process your request. Please try again later. / No momento, não conseguimos processar sua solicitação. Por favor, tente novamente mais tarde.';
  private config: WhatsAppConfig;
  private router: WhatsAppRouter;
  private userProfileService: UserProfileService;
  private openai: typeof openai;
  private static readonly MAX_TRACKING_ENTRIES = 5000;
  private lastActivity: Map<string, number> = new Map();
  private lastSendTimestamps: Map<string, number> = new Map();
  private media!: MediaProcessingService;
  private inboundPipeline!: WhatsAppInboundPipeline;
  private httpClient: HttpClient;

  constructor(
    userProfileService: UserProfileService,
  ) {
    this.userProfileService = userProfileService;
    this.router = new WhatsAppRouter(userProfileService);
    this.openai = openai;

    this.config = {
      phoneNumberId: config.whatsapp.phoneNumberId || '',
      accessToken: config.whatsapp.accessToken || '',
      baseUrl: config.whatsapp.baseUrl,
      graphApiVersion: config.whatsapp.graphApiVersion,
    };

    this.validateConfiguration();

    this.httpClient = new HttpClient(this.config.baseUrl);

    this.media = new MediaProcessingService({
      phoneNumberId: this.config.phoneNumberId,
      accessToken: this.config.accessToken,
    }, this.openai);

    this.inboundPipeline = new WhatsAppInboundPipeline(this.media);
  }

  private validateConfiguration(): void {
    whatsappServiceLogger.info('Validating configuration', {
      hasPhoneNumberId: !!this.config.phoneNumberId,
      hasAccessToken: !!this.config.accessToken,
      graphApiVersion: this.config.graphApiVersion,
    });

    if (!this.config.phoneNumberId || !this.config.accessToken) {
      whatsappServiceLogger.error('Missing WhatsApp configuration. Messages will not be sent.');
      whatsappServiceLogger.warn('Required environment variables missing', {
        required: ['WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_ACCESS_TOKEN']
      });
    } else {
      whatsappServiceLogger.info('WhatsApp configuration validated successfully');
    }
  }

  public getHealthStatus(): { status: string; config: boolean; lastActivity: number; capabilities: string[] } {
    const hasConfig = !!(this.config.phoneNumberId && this.config.accessToken);
    const capabilities = hasConfig
      ? ['text_messages', 'media_download', 'audio_transcription', 'image_description', 'document_analysis']
      : [];

    const lastActivity = this.lastActivity.size
      ? Math.max(...this.lastActivity.values())
      : 0;

    return {
      status: 'ok',
      config: hasConfig,
      lastActivity,
      capabilities,
    };
  }
  public async sendMessage(
    to: string,
    message: string
  ): Promise<void> {
    try {
      if (!this.config.phoneNumberId || !this.config.accessToken) {
        whatsappServiceLogger.warn('Skipping WhatsApp send — configuration missing', { to: maskId(to) });
        return;
      }

      const parts =
        message && message.length > WhatsAppService.MAX_TEXT_CHARS
          ? splitIntoWhatsappChunks(message, WhatsAppService.MAX_TEXT_CHARS)
          : [message];

      for (let idx = 0; idx < parts.length; idx++) {
        const body = parts[idx];
        const payload: MessagePayload = {
          messaging_product: 'whatsapp',
          to,
          type: 'text',
          text: { body },
        };

        const sendObservation = startEventObservation('whatsapp_send', {
          input: this.redactOrPass(
            { to, part: idx + 1, total: parts.length, body },
            { to, part: idx + 1, total: parts.length, bodyLength: body.length, redacted: true }
          ),
          metadata: {
            to,
            part: idx + 1,
            total: parts.length,
            channel: 'whatsapp',
          },
        });

        try {
          let sentMessageId: string | undefined;
          let lastError: unknown;

          const spacingDelay = computePairSpacingDelayMs(this.lastSendTimestamps.get(to));
          if (spacingDelay > 0) {
            await sleep(spacingDelay);
          }

          for (let attempt = 0; attempt < WHATSAPP_MAX_PAIR_SEND_ATTEMPTS; attempt++) {
            if (attempt > 0) {
              const retryDelay = computePairRetryDelayMs(attempt);
              whatsappServiceLogger.warn('Pair rate limit encountered. Retrying send with backoff.', {
                to: maskId(to),
                attempt,
                retryDelayMs: retryDelay,
              });
              await sleep(retryDelay);
            }

            try {
              const sendResult = await this.httpClient.request<WhatsAppSendResponse>({
                path: `${this.config.phoneNumberId}/messages`,
                method: 'POST',
                body: payload,
                headers: this.buildAuthHeaders(),
                timeoutMs: 10000,
                retries: 0,
              });
              sentMessageId = sendResult.messages?.[0]?.id;
              this.boundedSet(this.lastSendTimestamps, to, Date.now());
              lastError = undefined;
              break;
            } catch (sendError) {
              lastError = sendError;
              if (isPairRateLimitError(sendError) && attempt < WHATSAPP_MAX_PAIR_SEND_ATTEMPTS - 1) {
                continue;
              }
              throw sendError;
            }
          }

          if (!sentMessageId) {
            throw lastError ?? new Error('Failed to send WhatsApp message');
          }

          endObservation(sendObservation, {
            metadata: {
              status: 'sent',
              messageId: sentMessageId,
              part: idx + 1,
              total: parts.length,
            },
            output: this.redactOrPass(
              { messageId: sentMessageId },
              { messageId: sentMessageId, redacted: true }
            ),
          });
          whatsappServiceLogger.info('Message sent', {
            to: maskId(to),
            part: idx + 1,
            total: parts.length,
            length: body.length,
          });
        } catch (sendError) {
          endObservation(sendObservation, {
            metadata: {
              status: 'error',
              part: idx + 1,
              total: parts.length,
            },
            output: { redacted: true },
          });
          throw sendError;
        }
      }
    } catch (error: unknown) {
      const errObj = typeof error === 'object' && error !== null ? error as Record<string, unknown> : null;
      const responseData = (errObj?.response as Record<string, unknown> | undefined)?.data;
      const errorMessage = errObj?.message;
      whatsappServiceLogger.error('Error sending WhatsApp message', error instanceof Error ? error : undefined, {
        error: responseData || errorMessage || String(error),
        to: maskId(to)
      });
      throw error;
    }
  }

  public async processMessage(
    message: string,
    userId: string,
    cache?: CacheService,
    requestId?: string,
    language: LocaleCode = 'pt',
    options?: {
      userProfile?: UserProfile | null;
      localePreference?: string;
      heartbeatContext?: HeartbeatContractInput | null;
      runContext?: Partial<AppRunContext>;
    }
  ): Promise<string> {
    try {
      this.boundedSet(this.lastActivity, userId, Date.now());

      const result = await this.router.processMessage(
        message,
        userId,
        {
          ...(options?.runContext ?? {}),
          cache,
          requestId,
          userProfile: options?.userProfile ?? undefined,
          preferences: options?.localePreference
            ? {
                ...((options?.runContext?.preferences as Record<string, unknown> | undefined) ?? {}),
                language: options.localePreference,
              }
            : options?.runContext?.preferences,
          metadata: options?.heartbeatContext
            ? {
                ...((options?.runContext?.metadata as Record<string, unknown> | undefined) ?? {}),
                heartbeat: options.heartbeatContext,
              }
            : options?.runContext?.metadata,
        }
      );

      return toPlainTextFromMarkdown(result.response || '');
    } catch (error) {
      whatsappServiceLogger.error(`CRITICAL: Unhandled error in processMessage`, error instanceof Error ? error : undefined, { userId: maskId(userId) });
      return fallbackMessage('processMessageError', language);
    }
  }

  public async handleWebhookMessage(
    whatsappMessage: WhatsAppMessage,
    cache?: CacheService,
    requestId?: string,
    ingressObservation: ObservationHandle = null
  ): Promise<MessageResponse> {
    whatsappServiceLogger.info('Processing message', { id: whatsappMessage.id, type: whatsappMessage.type, from: maskId(whatsappMessage.from) });

    let userMessageObservation: ObservationHandle = null;

    const typingPromise = whatsappMessage.id
      ? this.sendTypingIndicator(whatsappMessage.id)
      : Promise.resolve(false);

    try {
      let state = await this._initializeWebhookState(whatsappMessage, cache, requestId, ingressObservation);

      state = await this._setupTracingAndProfile(state, ingressObservation);
      userMessageObservation = state.userMessageObservation ?? null;

      const result = await this.routeToAgentAndRespond(state, userMessageObservation);

      if (state.pendingProfileUpdate && Object.keys(state.pendingProfileUpdate).length > 0) {
        this.flushPendingProfileUpdate(state.userId, state.pendingProfileUpdate, cache);
      }

      return result;
    } catch (error) {
      return this.handleWebhookFailure(error, {
        ingressObservation,
        requestId,
        userMessageObservation,
      });
    } finally {
      this.scheduleReadReceiptFinalizer(typingPromise, whatsappMessage.id);
    }
  }

  private async _initializeWebhookState(
    whatsappMessage: WhatsAppMessage,
    cache: CacheService | undefined,
    requestId: string | undefined,
    ingressObservation: ObservationHandle
  ): Promise<WebhookState> {
    const userId = whatsappMessage.from;
    const profile = await this.userProfileService.getUserProfile(userId, cache);

    const pendingProfileUpdate: Partial<UserProfile> = {};

    const languageContext = await this.resolveLanguageContext(userId, profile, cache, pendingProfileUpdate);
    const { code: languageCode, preference: languagePreference, profile: updatedProfile } = languageContext;

    const pipelineResult = await this.inboundPipeline.resolve(whatsappMessage, {
      userId,
      requestId,
      language: languageCode,
      captureBodies: config.langfuse.captureMessageBodies,
      cache,
      sendUserMessage: (text: string) => this.sendMessage(userId, text),
    });

    whatsappServiceLogger.info('Final message text length', { length: pipelineResult.text?.length ?? 0 });

    updateObservation(ingressObservation, {
      input: this.redactOrPass(
        { type: whatsappMessage.type, text: pipelineResult.text, hasMedia: pipelineResult.hasMedia },
        { messageId: whatsappMessage.id, type: whatsappMessage.type, hasMedia: pipelineResult.hasMedia, redacted: true }
      ),
    });

    const messageText = (pipelineResult as { messageText?: string; text?: string }).messageText ?? pipelineResult.text ?? '';

    return {
      profile: updatedProfile,
      sessionId: null,
      locale: languagePreference,
      pendingProfileUpdate,
      traceId: '',
      userId,
      languageCode,
      languagePreference,
      messageId: whatsappMessage.id,
      messageText,
      hasMedia: pipelineResult.hasMedia,
      mediaType: pipelineResult.mediaType,
      userMessageObservation: null,
      cache,
      requestId,
    };
  }

  private async _setupTracingAndProfile(
    state: WebhookState,
    ingressObservation: ObservationHandle
  ): Promise<WebhookState> {
    const { userId, profile, languageCode, messageText, hasMedia, requestId, messageId, pendingProfileUpdate } = state;
    const now = Date.now();
    const sessionExisted = Boolean(profile?.session?.sessionId);
    const { sessionId, pendingUpdate: sessionPendingUpdate } = await this.userProfileService.ensureSessionContext(
      userId,
      state.cache,
      {
        aid: profile?.aid ?? userId,
        uid: profile?.uid ?? userId,
        wid: profile?.wid ?? userId,
      },
      state.profile ?? null
    );

    if (sessionPendingUpdate) {
      Object.assign(pendingProfileUpdate, {
        ...sessionPendingUpdate,
        session: {
          ...(pendingProfileUpdate.session ?? {}),
          ...(sessionPendingUpdate.session ?? {}),
        },
        progress: {
          ...(pendingProfileUpdate.progress ?? {}),
          ...(sessionPendingUpdate.progress ?? {}),
        },
      });
    }

    const createdAt = profile?.creationDate ? new Date(profile.creationDate) : undefined;
    const ageDays = createdAt ? Math.max(0, Math.floor((now - createdAt.getTime()) / DAY_MS)) : null;
    const cohortDay = ageDays === 2 ? 'ad2' : ageDays === 5 ? 'ad5' : null;
    const localeTag = languageCode ? [`locale:${languageCode}`] : [];
    const traceTags = ['whatsapp', ...localeTag];
    const traceMetadata: Record<string, unknown> = { requestId, cohortDay };

    if (!sessionExisted) {
      traceTags.push(FIRST_SESSION_TRACE_TAG);
      traceMetadata.firstSession = true;
    }

    state.userMessageObservation = startSpanObservation('user_message', {
      input: this.redactOrPass(
        { text: messageText, hasMedia },
        { hasMedia, textLength: messageText.length, redacted: true }
      ),
      metadata: { accountCreatedAt: createdAt?.toISOString(), userAgeDaysAtEvent: ageDays, cohortDay, messageId, channel: 'whatsapp', hasMedia, requestId, userId },
    });

    updateObservationTrace(ingressObservation, { userId, sessionId, tags: traceTags, metadata: traceMetadata });
    updateObservationTrace(state.userMessageObservation, { userId, sessionId, tags: traceTags, metadata: traceMetadata });
    updateObservation(ingressObservation, {
      metadata: {
        accountCreatedAt: createdAt?.toISOString(),
        userAgeDaysAtEvent: ageDays,
        cohortDay,
        messageId,
        channel: 'whatsapp',
        hasMedia,
        requestId,
        ...(sessionExisted ? {} : { firstSession: true }),
      }
    });

    const sessionUpdate = { sessionId, userId, lastMessageAt: new Date(now), lastTraceId: profile?.session?.lastTraceId, lastRunId: profile?.session?.lastRunId };
    Object.assign(pendingProfileUpdate, {
      session: sessionUpdate,
      progress: {
        ...(pendingProfileUpdate.progress ?? {}),
        last_proactive_at: new Date(now),
      },
    });
    this.boundedSet(this.lastActivity, userId, now);

    state.sessionId = sessionId;
    state.traceId = sessionId;
    state.locale = languageCode;
    return state;
  }

  private async routeToAgentAndRespond(
    state: WebhookState,
    userMessageObservation: ObservationHandle | null
  ): Promise<MessageResponse> {
    const { userId, messageText, languageCode, profile, languagePreference, requestId, cache, messageId, pendingProfileUpdate } = state;
    const sessionId = state.sessionId;

    if (!sessionId) {
      throw new Error('Session ID missing from webhook state.');
    }

    if (!messageText.trim()) {
      whatsappServiceLogger.warn('Empty message text after processing');
      endObservation(userMessageObservation, { metadata: { status: 'empty-message' } });
      return { answer: fallbackMessage('emptyMessage', languageCode), language: languageCode };
    }

    whatsappServiceLogger.info('Routing message to agent', { id: messageId, sessionId });
    const response = await this.processMessage(messageText, userId, cache, requestId, languageCode, { userProfile: profile, localePreference: languagePreference });

    whatsappServiceLogger.info('Agent response length', { length: response.length });
    endObservation(userMessageObservation, { metadata: { status: 'processed', responseLength: response.length, sessionId } });

    const now = new Date();
    Object.assign(pendingProfileUpdate, {
      session: {
        ...(pendingProfileUpdate.session ?? {}),
        sessionId,
        userId,
        lastMessageAt: now,
      },
      progress: {
        ...(pendingProfileUpdate.progress ?? {}),
        last_message_at: now,
      },
    });

    return { answer: response, language: languageCode };
  }

  private async resolveLanguageContext(
    userId: string,
    profile: UserProfile | null,
    _cache?: CacheService,
    pendingProfileUpdate?: Partial<UserProfile>
  ): Promise<{ code: LocaleCode; preference: string; profile: UserProfile | null }> {
    const canonical = deriveCanonicalLanguageWithProfileFallback(
      userId,
      profile?.preferences?.language ?? null
    );
    whatsappServiceLogger.info('Language canonicalised from wid', {
      userId: maskId(userId),
      preference: canonical.preference,
      code: canonical.code,
      source: 'wid',
    });

    const shouldPersist =
      profile?.preferences?.language !== canonical.preference;

    if (shouldPersist && pendingProfileUpdate) {
      Object.assign(pendingProfileUpdate, {
        preferences: {
          ...(pendingProfileUpdate.preferences ?? {}),
          language: canonical.preference,
        },
      });
      whatsappServiceLogger.info('Language preference accumulated for batch update', {
        userId: maskId(userId),
        preference: canonical.preference,
      });
    }

    return {
      code: canonical.code as LocaleCode,
      preference: canonical.preference,
      profile: this.attachPreferenceToProfile(profile, canonical.preference),
    };
  }

  private attachPreferenceToProfile(profile: UserProfile | null, preference: string): UserProfile | null {
    if (!profile) return profile;
    return {
      ...profile,
      preferences: { ...(profile.preferences ?? {}), language: preference },
    };
  }

  private flushPendingProfileUpdate(
    userId: string,
    pendingUpdate: Partial<UserProfile>,
    cache?: CacheService
  ): void {
    const updatePromise = this.userProfileService
      .updateUserProfile(
        userId,
        pendingUpdate,
        { cache }
      )
      .then(() => {
        whatsappServiceLogger.info('Batch profile update completed', {
          userId: maskId(userId),
          updateKeys: Object.keys(pendingUpdate),
        });
      })
      .catch((error) => {
        whatsappServiceLogger.error(
          'Failed to flush pending profile updates',
          error instanceof Error ? error : undefined,
          {
            userId: maskId(userId),
            error: error instanceof Error ? error.message : String(error),
          }
        );
      });

    void updatePromise;
  }

  private scheduleReadReceiptFinalizer(typingPromise: Promise<boolean>, messageId: string | null | undefined): void {
    if (!messageId) return;
    void typingPromise
      .catch(() => false)
      .then((typingSent) => {
        if (typingSent) return;
        return this.markMessageAsRead(messageId);
      })
      .catch((error) => {
        whatsappServiceLogger.warn('Read receipt finalizer failed', {
          messageId,
          error: error instanceof Error ? error.message : String(error),
        });
      });
  }

  private redactOrPass<T>(data: T, fallback: Record<string, unknown>): T | Record<string, unknown> {
    return config.langfuse.captureMessageBodies ? data : fallback;
  }

  private handleWebhookFailure(
    error: unknown,
    opts: { ingressObservation: ObservationHandle; requestId?: string; userMessageObservation: ObservationHandle | null }
  ): MessageResponse {
    whatsappServiceLogger.error('Error handling webhook message', error instanceof Error ? error : undefined);

    const errorName = error instanceof Error ? error.name : 'unknown';

    updateObservation(opts.ingressObservation, {
      metadata: {
        status: 'error',
        requestId: opts.requestId,
        errorName,
      },
      output: { redacted: true },
    });

    if (opts.userMessageObservation) {
      endObservation(opts.userMessageObservation, {
        metadata: {
          status: 'error',
          errorName,
        },
        output: { redacted: true },
      });
    }

    const languageCode = (error as { languageCode?: LocaleCode })?.languageCode;
    const language = languageCode ?? 'en';
    const answer = languageCode
      ? fallbackMessage('webhookError', languageCode)
      : WhatsAppService.WEBHOOK_ERROR_FALLBACK;

    return {
      answer,
      language,
    };
  }

  private boundedSet(map: Map<string, number>, key: string, value: number): void {
    map.set(key, value);
    if (map.size > WhatsAppService.MAX_TRACKING_ENTRIES) {
      const first = map.keys().next();
      if (!first.done) map.delete(first.value as string);
    }
  }

  private buildAuthHeaders(): Record<string, string> {
    return { Authorization: `Bearer ${this.config.accessToken}` };
  }

  private buildErrorContext(base: Record<string, unknown>, error: unknown): Record<string, unknown> {
    if (error instanceof Error) {
      return { ...base, errorName: error.name, errorMessage: error.message, errorStack: error.stack };
    }
    return { ...base, errorMessage: String(error) };
  }

  private async markMessageAsRead(messageId: string | null | undefined): Promise<boolean> {
    if (!messageId) return false;
    try {
      const response = await this.httpClient.request<WhatsAppStatusResponse>({
        path: `${this.config.phoneNumberId}/messages`,
        method: 'POST',
        body: {
          messaging_product: 'whatsapp',
          status: 'read',
          message_id: messageId,
        } satisfies WhatsAppStatusPayload,
        headers: this.buildAuthHeaders(),
        timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
      });
      const success = Boolean(response?.success);
      if (!success) {
        whatsappServiceLogger.warn('Mark as read did not return success flag', { messageId });
      }
      return success;
    } catch (error) {
      whatsappServiceLogger.warn('Failed to mark message as read', this.buildErrorContext({ messageId }, error));
      return false;
    }
  }

  private async sendTypingIndicator(messageId: string | null | undefined, type: TypingIndicatorType = 'text'): Promise<boolean> {
    if (!messageId) return false;
    try {
      const response = await this.httpClient.request<WhatsAppStatusResponse>({
        path: `${this.config.phoneNumberId}/messages`,
        method: 'POST',
        body: {
          messaging_product: 'whatsapp',
          status: 'typing',
          message_id: messageId,
          typing_indicator: { type },
        } satisfies WhatsAppStatusPayload,
        headers: this.buildAuthHeaders(),
        timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
      });
      const success = Boolean(response?.success);
      if (!success) {
        whatsappServiceLogger.warn('Typing indicator request returned without success', { messageId, type });
      }
      return success;
    } catch (error) {
      whatsappServiceLogger.warn('Failed to send typing indicator', this.buildErrorContext({ messageId, type }, error));
      return false;
    }
  }
}
