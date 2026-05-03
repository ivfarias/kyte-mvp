import { UserProfileService } from "../persistence/services/UserProfileService.js";
import { PortfolioAgent } from '../../agents/PortfolioAgent.js';
import { maskId, createLogger } from "../../shared/utils/logging.js";
import { getActiveCollector } from '../../agents/utils/DevSessionCollector.js';
import { CacheService } from "../persistence/services/CacheService.js";
import { AppRunContextSchema, type AppRunContext } from "../../shared/types/AppRunContext.js";
import type { UserProfile } from '../../shared/types/UserProfile.js';
import { config } from '../../shared/config/config.js';
import { startSpanObservation, updateObservation, endObservation } from '../langfuse/observability.js';
import { fallbackMessage, type LocaleCode } from '../transport/whatsapp/fallbacks.js';
import { deriveCanonicalLanguage } from '../persistence/services/LocaleManager.js';
import { validateRunContextIdentities } from '../../shared/utils/validation/contextValidator.js';

export class WhatsAppRouter {
  private userProfileService: UserProfileService;
  private portfolioAgent: PortfolioAgent;
  constructor(userProfileService: UserProfileService) {
    this.userProfileService = userProfileService;
    this.portfolioAgent = new PortfolioAgent(userProfileService);
  }

  private logger = createLogger('WhatsAppRouter');

  private buildIngress(
    base: {
      userId: string;
      requestId?: string;
      cache?: CacheService;
      aid?: string;
      uid?: string;
      wid?: string;
      userProfile?: UserProfile | null;
      preferences?: { language?: string };
      flags?: AppRunContext['flags'];
      metadata?: AppRunContext['metadata'];
    }
  ) {
    const profile = base.userProfile ?? null;
    const wid = base.wid ?? base.userId;
    const aid = base.aid ?? profile?.aid ?? undefined;
    const uid = base.uid ?? profile?.uid ?? undefined;
    const preferenceLanguage = base.preferences?.language ?? profile?.preferences?.language;

    const basePrefs = profile?.preferences ? { ...profile.preferences } : undefined;

    let mergedPreferences: Record<string, unknown> | undefined;
    if (base.preferences && Object.keys(base.preferences).length > 0) {
      mergedPreferences = { ...basePrefs, ...base.preferences };
    } else if (preferenceLanguage) {
      mergedPreferences = { ...basePrefs, language: preferenceLanguage };
    } else {
      mergedPreferences = basePrefs;
    }

    const userProfile = profile
      ? { ...profile, aid, uid, wid, preferences: mergedPreferences }
      : null;

    return {
      ...base,
      wid,
      aid,
      uid,
      userProfile,
      preferences: mergedPreferences,
      userProfileService: this.userProfileService,
      ...(base.flags && { flags: base.flags }),
      ...(base.metadata && { metadata: base.metadata }),
    };
  }

  async processMessage(
    message: string,
    userId: string,
    context?: Partial<AppRunContext>
  ): Promise<RouterResult> {
    const locale = this.resolveLocale(userId, context);
    if (typeof message !== 'string' || !message.trim()) {
      return {
        response: fallbackMessage('emptyMessage', locale),
        agentId: this.portfolioAgent.id,
        confidence: 0,
      };
    }

    const requestId = context?.requestId as string | undefined;
    const observation = startSpanObservation('agent_run', {
      input: config.langfuse.captureMessageBodies
        ? { message, requestId }
        : { messageLength: message.length, requestId, redacted: true },
      metadata: {
        requestId,
        userId,
        router: 'WhatsAppRouter',
      },
    });

    try {
      this.logger.info('Processing message', { requestId, userId: maskId(userId) });

      return await this.handlePortfolioHandOff(message, userId, context, observation);
    } catch (error) {
      if (process.env.NODE_ENV !== 'test') {
        this.logger.error('Error processing message', error as Error, { requestId: context?.requestId, userId: maskId(userId) });
      }
      getActiveCollector()?.recordError('WhatsAppRouter', error);

      updateObservation(observation, {
        metadata: {
          path: 'error',
          status: 'error',
          requestId,
        },
        output: {
          redacted: true,
        },
      });

      return {
        response: fallbackMessage('processMessageError', locale),
        agentId: 'error',
        confidence: 0,
      };
    } finally {
      endObservation(observation);
    }
  }

  private async handlePortfolioHandOff(
    message: string,
    userId: string,
    context: Partial<AppRunContext> | undefined,
    observation: any
  ): Promise<RouterResult> {
    const requestId = context?.requestId as string | undefined;
    const cache = context?.cache as CacheService | undefined;
    const contextProfile = (context?.userProfile as UserProfile | null | undefined) ?? null;
    const contextPreferences = (context?.preferences as { language?: string } | undefined) ?? undefined;

    const userProfile = contextProfile ?? (await this.userProfileService.getUserProfile(userId, cache));

    updateObservation(observation, {
      metadata: {
        path: 'portfolio',
        agentId: this.portfolioAgent.id,
      },
    });

    const ingress = AppRunContextSchema.parse(
      this.buildIngress({
        userId,
        requestId,
        cache,
        aid: typeof context?.aid === 'string' ? context.aid : undefined,
        uid: typeof context?.uid === 'string' ? context.uid : undefined,
        wid: typeof context?.wid === 'string' ? context.wid : undefined,
        userProfile,
        preferences: contextPreferences ?? userProfile?.preferences,
        flags: context?.flags,
        metadata: context?.metadata,
      })
    );

    validateRunContextIdentities(ingress);

    const response = await this.portfolioAgent.processMessage(
      message,
      {
        ...context,
        ...ingress
      }
    );

    updateObservation(observation, {
      output: config.langfuse.captureMessageBodies
        ? { response }
        : { responseLength: response.length, redacted: true },
    });

    this.logger.info('Response generated', { requestId, userId: maskId(userId) });

    return {
      response,
      agentId: this.portfolioAgent.id,
      confidence: 0.9,
      thread: undefined
    };
  }

  private resolveLocale(userId: string, context?: Partial<AppRunContext>): LocaleCode {
    const fromContext = this.extractLanguageFromContext(context);
    if (fromContext) return fromContext;

    try {
      return deriveCanonicalLanguage(userId).code;
    } catch {
      return 'en';
    }
  }

  private static readonly SUPPORTED_LOCALES = new Set<string>(['pt', 'es', 'en']);

  private extractLanguageFromContext(context?: Partial<AppRunContext>): LocaleCode | null {
    if (!context) return null;
    const userProfile = context.userProfile as UserProfile | null | undefined;
    const raw = (context.preferences as { language?: string } | undefined)?.language
      ?? userProfile?.preferences?.language;

    if (typeof raw !== 'string') return null;
    const normalized = raw.trim().slice(0, 2).toLowerCase();
    return WhatsAppRouter.SUPPORTED_LOCALES.has(normalized) ? (normalized as LocaleCode) : null;
  }

  getStatus(): {
    status: string;
    agentCount: number;
    portfolioStatus: any;
    capabilities: string[];
  } {
    const portfolioStatus = this.portfolioAgent.getStatus();

    return {
      status: 'active',
      agentCount: portfolioStatus.agentCount,
      portfolioStatus,
      capabilities: [
        'Multi-agent orchestration',
        'Expertise handoffs',
        'Conversation thread management',
        'Context-aware responses'
      ]
    };
  }

  getPortfolioAgent(): PortfolioAgent {
    return this.portfolioAgent;
  }
}

export type RouterResult = {
  response: string;
  agentId: string;
  confidence: number;
  thread?: any;
};
