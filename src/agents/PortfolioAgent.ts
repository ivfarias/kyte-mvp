import { randomUUID } from 'crypto';

import { Agent, UserError, user, type AgentInputItem, type RunItem, type Tool, type RunToolCallOutputItem } from '@openai/agents';
import type { Session } from '@openai/agents-core';

import { config } from '../shared/config/config.js';
import { UserProfileService } from '../infrastructure/persistence/services/UserProfileService.js';
import { SdkSessionAdapter } from '../infrastructure/persistence/services/SdkSessionAdapter.js';
import { memoryApiClient, type LTMEntry, type MemoryApiClient } from '../infrastructure/external/clients/memory/MemoryApiClient.js';
import { languagePreferenceForUserId } from '../infrastructure/persistence/services/LocaleManager.js';
import {
  createConversationState,
  type ConversationState,
  type UserProfile,
} from '../shared/types/UserProfile.js';
import { CacheService } from '../infrastructure/persistence/services/CacheService.js';
import {
  DEFAULT_OPENAI_TEXT_MODEL,
  buildDefaultOpenAIAgentModelSettings,
} from '../shared/constants/agent.js';
import { createLogger, maskId } from '../shared/utils/logging.js';
import { portfolioInstructions, resolvePortfolioPromptSource } from './prompts/portfolio.js';
import {
  ensureLifecycleLogging,
  previewHistoryForDevTerminal,
  runAgentWithDevTerminalSupport,
} from './utils/devTerminal.js';
import { buildPortfolioTools } from '../tools/portfolio/index.js';
import { composeAssistantFinalMessage } from '../shared/conversation/assistantOutput.js';
import { instrumentAgentForLangfuse } from './utils/tracing.js';
import { ToolCallTracker, wrapToolWithTracking } from './utils/ToolCallTracker.js';
import { buildAgentContext } from './utils/contextBuilder.js';
import { buildAgentsContract } from './contracts/agents.contract.js';
import { buildSoulContract } from './contracts/soul.contract.js';
import { buildToolsContract, type ToolDescriptor } from './contracts/tools.contract.js';
import { buildMethodContract } from './contracts/method.contract.js';
import { buildHeartbeatContract, type HeartbeatContractInput } from './contracts/heartbeat.contract.js';
import { buildMemoryContract } from './contracts/memory.contract.js';
import { ContractCompiler } from './contracts/ContractCompiler.js';

import { buildSkillsContract, buildActiveSkillContract } from './contracts/skills.contract.js';
import { buildUserFactsContract } from './contracts/user.contract.js';

import { OnboardingBootstrapPolicy } from './orchestration/OnboardingBootstrapPolicy.js';
import { deriveConversationTurnSignals } from './orchestration/ConversationTurnSignals.js';
import { buildSocialOpeningInstruction } from './orchestration/SocialOpeningPolicy.js';
import {
  buildLtmLiteral,
  buildMemoryLiteral,
} from './orchestration/PortfolioContractLiterals.js';
import { extractOnboardingAnswersFromProfile } from '../shared/utils/ClinicProfileMapper.js';

import {
  createToolContextEnvelope,
  type FeatureFlags,
  hasSkillManagementAccess,
  type MutableRunContext,
} from '../shared/types/AppRunContext.js';
import { endObservation, startSpanObservation, updateObservationTrace } from '../infrastructure/langfuse/observability.js';

import { safeStringify } from '../shared/utils/safeJson.js';
import { asString } from '../shared/utils/stringHelpers.js';
import { sanitizeSkillDefinitions } from './skills/SkillValidator.js';
import {
  PORTFOLIO_ALL_BUNDLES,
  type PortfolioToolBundle,
} from '../tools/portfolio/constants.js';
import { analyzeTurn } from './runtime/TurnAnalysis.js';
import { extractRecentContext } from './runtime/RecentContextExtractor.js';
import { resolveRuntimeSelection } from './runtime/RuntimeSelection.js';
import type { RuntimeSelection, TurnAnalysis } from './runtime/types.js';
import { getActiveCollector, cloneInputItems } from './utils/DevSessionCollector.js';
import { resolveCompletionClaimType, isStrictToolProofTurn } from './runtime/ToolProofPolicy.js';


type RuntimeArtifacts = {
  turnAnalysis: TurnAnalysis;
  runtimeSelection: RuntimeSelection;
};

type RuntimeModel = string | import('@openai/agents-core').Model;

type RunPortfolioManagerOptions = {
  allowReplay?: boolean;
  hasSameRunToolProof?: boolean;
};

type PreparedSession = {
  onboardingSystemInstruction: string | null;
  socialOpeningInstruction: string | null;
  effectiveProfile: UserProfile | null;
  tenantScope: { aid: string; uid: string; wid: string };
  storedPendingUserIntent: string | null;
  sid: string;
  prior: AgentInputItem[];
  session: Session;
  agentContext: Record<string, unknown>;
  turnAnalysis: RuntimeSelection['analysis'];
  runtimeSelection: RuntimeSelection;
  memoryLiteral: string;
  ltmLiteral: string;
  isFirstAssistantReply: boolean;
};




const PROOFLESS_SKILL_IDS = new Set<string>([
  'heartbeat_reminder_management',
  'operator_skill_authoring',
]);
const TRANSIENT_RETRY_PRIMARY_MODEL = 'gpt-5.4-mini';
const TRANSIENT_RETRY_FALLBACK_MODEL = 'gpt-5-mini';

const REPLAY_FALLBACK_BY_LOCALE: Record<string, string> = {
  'pt-BR': 'Sua conta foi conectada. Vou continuar de onde paramos assim que o acesso estiver pronto.',
  'en-US': 'Your account has been connected. I\'ll pick up where we left off once access is ready.',
};

export function renderReplayFallbackMessage(locale: string): string {
  return REPLAY_FALLBACK_BY_LOCALE[locale] ?? REPLAY_FALLBACK_BY_LOCALE['en-US']!;
}

/**
 * Returns true if the given error is a retryable 500-level error.
 * Checks either err.status === 500 or err.message contains '500' as a whole word.
 */
export const isRetryableRunError = (err: unknown): boolean => {
  const status = typeof (err as { status?: unknown } | null)?.status === 'number'
    ? (err as { status: number }).status
    : undefined;
  // Extract message text: prefer Error.message, then plain { message: string } object, then fallback to String()
  const messageText = err instanceof Error
    ? err.message
    : typeof (err as { message?: unknown })?.message === 'string'
      ? (err as { message: string }).message
      : String(err ?? '');
  // Use word-boundary regex to avoid matching '5000' (port numbers) or '15001' etc.
  return status === 500 || /\b500\b/.test(messageText);
};

export class PortfolioAgent {
  readonly id = 'portfolio-agent';
  readonly name = 'Kai';

  private userProfileService: UserProfileService;
  private readonly memoryClient: Pick<MemoryApiClient, 'getByUserDetailed'>;

  private portfolioManagerAgent: Agent;
  private readonly maxTurns = config.agent.maxTurns.portfolio;
  private readonly contractCompiler: ContractCompiler;
  private static readonly PERSISTENCE_BUDGET_MS = 4_000;


  private onboardingBootstrapPolicy: OnboardingBootstrapPolicy;
  private readonly portfolioToolsByBundleKey = new Map<string, Tool[]>();

  constructor(
    userProfileService: UserProfileService,
    memoryClient: Pick<MemoryApiClient, 'getByUserDetailed'> = memoryApiClient,
    private readonly options?: { testModelOverride?: import('@openai/agents-core').Model }
  ) {
    this.userProfileService = userProfileService;
    this.memoryClient = memoryClient;
    this.contractCompiler = new ContractCompiler({
      bootstrapMaxChars: config.agent.contractRuntime.bootstrapMaxChars,
      bootstrapTotalMaxChars: config.agent.contractRuntime.bootstrapTotalMaxChars,
    });
    this.onboardingBootstrapPolicy = new OnboardingBootstrapPolicy(this.userProfileService, this.logger);

    const tools = this.getPortfolioTools(PORTFOLIO_ALL_BUNDLES);
    const primaryModel = this.resolvePrimaryRuntimeModel();
    this.portfolioManagerAgent = Agent.create({
      name: 'portfolio_sales_agent',
      instructions: portfolioInstructions,
      model: primaryModel,
      toolUseBehavior: 'run_llm_again',
      tools: tools as unknown as never,
      modelSettings: this.resolveModelSettings(primaryModel),
      outputType: 'text',
    });

    instrumentAgentForLangfuse(this.portfolioManagerAgent, {
      agentId: this.id,
      agentName: this.name,
    });
    if (config.devTerminalStream) {
      ensureLifecycleLogging(this.portfolioManagerAgent);
    }
  }

  private logger = createLogger('PortfolioAgent');
  private static readonly GUARDRAIL_MESSAGE_TOOL_PROOF =
    'I cannot confirm that action was completed in this conversation. I can guide you to the correct next step.';

  private resolvePrimaryRuntimeModel(): RuntimeModel {
    return this.options?.testModelOverride ?? DEFAULT_OPENAI_TEXT_MODEL;
  }

  private resolveModelSettings(model: RuntimeModel) {
    return buildDefaultOpenAIAgentModelSettings(
      typeof model === 'string' ? model : DEFAULT_OPENAI_TEXT_MODEL
    );
  }

  private resolveTransientRetryModel(): RuntimeModel | undefined {
    const primaryModel = this.resolvePrimaryRuntimeModel();
    if (typeof primaryModel !== 'string') {
      return undefined;
    }

    if (primaryModel.trim().toLowerCase() !== TRANSIENT_RETRY_PRIMARY_MODEL) {
      return undefined;
    }

    return TRANSIENT_RETRY_FALLBACK_MODEL;
  }

  private readParsedToolPayload(item: unknown): unknown {
    return (
      this.parseUnknownToolPayload(item) ??
      this.parseUnknownToolPayload((item as { output?: unknown }).output)
    );
  }

  private isPlainObject(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  private parseUnknownToolPayload(payload: unknown): unknown {
    if (typeof payload !== 'string') return payload;
    const trimmed = payload.trim();
    if (!(trimmed.startsWith('{') || trimmed.startsWith('['))) {
      return payload;
    }
    try {
      return JSON.parse(trimmed);
    } catch {
      return payload;
    }
  }

  private isSuccessfulToolCallOutput(item: RunToolCallOutputItem): boolean {
    const payload = this.readParsedToolPayload(item.output);

    if (!this.isPlainObject(payload)) {
      return false;
    }

    const candidate = payload;
    if (candidate.success === true) return true;
    if (candidate.success === false) return false;
    if (candidate.connected === true) return true;
    if (candidate.action === 'send_login_link' && typeof candidate.link === 'string') return true;
    if (typeof candidate.error === 'string') return false;
    return false;
  }

  private classifyTurnHistory(items: readonly RunItem[]): {
    toolCalls: RunItem[];
    toolResults: RunItem[];
    hasSuccessfulToolProof: boolean;
  } {
    const toolCalls: RunItem[] = [];
    const toolResults: RunItem[] = [];
    let hasSuccessfulToolProof = false;

    for (const item of items) {
      if (item.type === 'tool_call_item') {
        toolCalls.push(item);
      }

      if (item.type !== 'tool_call_output_item') {
        continue;
      }

      toolResults.push(item);
      if (!hasSuccessfulToolProof && this.isSuccessfulToolCallOutput(item)) {
        hasSuccessfulToolProof = true;
      }
    }

    return {
      toolCalls,
      toolResults,
      hasSuccessfulToolProof,
    };
  }

  private isClarificationPrompt(text: string): boolean {
    return text.trim().endsWith('?');
  }

  private logLocalModelRequestDiagnostic(input: {
    attempt: 'initial' | 'retry';
    effectiveRequestId: string;
    error: unknown;
    modelInput: AgentInputItem[] | string;
    compiledContracts?: string;
    message: string;
    runtimeSelection: RuntimeSelection;
  }): void {
    if (config.env !== 'development') return;

    const payload = {
      at: new Date().toISOString(),
      attempt: input.attempt,
      effectiveRequestId: input.effectiveRequestId,
      model: DEFAULT_OPENAI_TEXT_MODEL,
      reasoningEffort: config.openai.reasoningEffort,
      verbosity: config.openai.verbosity,
      maxTurns: this.maxTurns,
      previousResponseId: undefined,
      latestUserMessage: input.message,
      promptSource: input.runtimeSelection.promptSource,
      deterministicRenderer: input.runtimeSelection.deterministicRenderer,
      activeBundles: [...input.runtimeSelection.activeBundles],
      exposedToolNames: [...input.runtimeSelection.exposedToolNames],
      resolvedSkillIds: input.runtimeSelection.resolvedSkills.map((skill) => skill.id),
      policyFlags: input.runtimeSelection.policyFlags,
      compiledContractsChars: input.compiledContracts?.length ?? 0,
      compiledContracts: input.compiledContracts ?? null,
      modelInputItemCount: Array.isArray(input.modelInput) ? input.modelInput.length : 1,
      modelInput: input.modelInput,
      error: input.error,
    };

    console.log(
      '[LOCAL_DEBUG][PortfolioAgent][model-request]',
      safeStringify(payload)
    );
  }

  private allowsProoflessClarification(input: {
    finalOutput: string;
    runtimeSelection: RuntimeSelection;
  }): boolean {
    if (!this.isClarificationPrompt(input.finalOutput)) {
      return false;
    }

    const { primaryIntent } = input.runtimeSelection.analysis;
    if (
      primaryIntent !== 'heartbeat_management' &&
      primaryIntent !== 'operator_skill_management'
    ) {
      return false;
    }

    return input.runtimeSelection.resolvedSkills.some((skill) =>
      PROOFLESS_SKILL_IDS.has(skill.id)
    );
  }

  private requireContextUserId(context?: Record<string, unknown>): string {
    if (typeof context?.userId !== 'string' || !context.userId.trim()) {
      throw new UserError('userId is required in context');
    }
    return context.userId.trim();
  }

  async processMessage(message: string, context?: Record<string, unknown>): Promise<string> {
    const userId = this.requireContextUserId(context);
    const cache = context?.cache as CacheService | undefined;

    try {
      const languagePreference = languagePreferenceForUserId(userId);
      this.logger.info('Language resolved', {
        userId: maskId(userId),
        language: languagePreference,
        source: 'wid',
      });

      const loadedProfile = (context?.userProfile as UserProfile | null) ??
        (await this.userProfileService.getUserProfile(userId, cache));

      this.logger.info('Processing message', {
        userId: maskId(userId),
        hasProfile: !!loadedProfile,
      });

      return await this.runPortfolioManager(
        message,
        userId,
        loadedProfile,
        languagePreference,
        cache,
        typeof context?.requestId === 'string' ? context.requestId : undefined,
        this.isPlainObject(context?.metadata) ? context.metadata : undefined,
        this.normalizeFlagsRecord(context?.flags)
      );
    } catch (error) {
      this.logger.error('Error processing message', error as Error, { userId: maskId(userId) });
      throw error;
    }
  }

  private async runPortfolioManager(
    message: string,
    userId: string,
    userProfile: UserProfile | null,
    languagePreference: string,
    cache?: CacheService,
    requestId?: string,
    metadata?: Record<string, unknown> | null,
    flags?: Record<string, unknown> | null,
    options: RunPortfolioManagerOptions = {}
  ): Promise<string> {
    const {
      allowReplay = true,
      hasSameRunToolProof = false,
    } = options;

    const effectiveRequestId = requestId ?? randomUUID();
    const prepared = await this.preparePortfolioSession({
      message,
      userId,
      userProfile,
      languagePreference,
      cache,
      requestId,
      metadata,
      flags,
    });
    getActiveCollector()?.recordRuntimeTurn({
      requestId: effectiveRequestId,
      locale: prepared.runtimeSelection.analysis.locale,
      latestUserMessage: prepared.runtimeSelection.analysis.latestUserMessage,
      deterministicRenderer: prepared.runtimeSelection.deterministicRenderer,
      activeBundles: [...prepared.runtimeSelection.activeBundles],
      exposedToolNames: [...prepared.runtimeSelection.exposedToolNames],
      resolvedSkillIds: prepared.runtimeSelection.resolvedSkills.map((skill) => skill.id),
      promptSource: prepared.runtimeSelection.promptSource,
      turnAnalysis: prepared.turnAnalysis,
      runtimeSelection: prepared.runtimeSelection,
    });

    const runtimeAgent = this.createRuntimePortfolioAgent(
      prepared.runtimeSelection.activeBundles
    );
    let effectiveProfileForPersistence = prepared.effectiveProfile;
    const buildRunInput = async () => {
      const nextPre = await this.buildPreInputItems({
        onboardingSystemInstruction: prepared.onboardingSystemInstruction,
        socialOpeningInstruction: prepared.socialOpeningInstruction,
        effectiveProfile: effectiveProfileForPersistence,
        agentContext: prepared.agentContext,
        runtimeSelection: prepared.runtimeSelection,
        memoryLiteral: prepared.memoryLiteral,
        ltmLiteral: prepared.ltmLiteral,
        session: prepared.session,
      });

      return {
        pre: nextPre,
        input: nextPre.items.length > 0 ? ([...nextPre.items, user(message)] as AgentInputItem[]) : message,
      };
    };
    let { pre, input } = await buildRunInput();

    let history: AgentInputItem[] = [];
    let finalText: string | null = null;
    let newItems: RunItem[] = [];
    let lastResponseId: string | undefined;
    let capturedRunError: Error | undefined;
    let transientInitialError: Error | undefined;
    try {
      try {
        ({ history, finalText, newItems, lastResponseId } = await runAgentWithDevTerminalSupport({
          agent: runtimeAgent,
          input,
          agentContext: prepared.agentContext,
          maxTurns: this.maxTurns,
          session: prepared.session,
          // previousResponseId intentionally omitted: we manage conversation history via
          // SdkSessionAdapter. Passing previousResponseId causes the SDK to set
          // serverManagesConversation=true, which skips session.addItems() and loses messages.
          lifecycleLoggingEnabled: config.devTerminalStream,
          logger: this.logger,
          originalMessage: message,
        }));
      } catch (err) {
        this.logLocalModelRequestDiagnostic({
          attempt: 'initial',
          effectiveRequestId,
          error: err,
          modelInput: input,
          compiledContracts: pre.compiledContracts,
          message,
          runtimeSelection: prepared.runtimeSelection,
        });
        if (!isRetryableRunError(err)) {
          capturedRunError = err instanceof Error ? err : new Error(String(err));
          throw err;
        }

        transientInitialError = err instanceof Error ? err : new Error(String(err));
        const retryModel = this.resolveTransientRetryModel();
        const retryAgent = retryModel
          ? this.createRuntimePortfolioAgent(prepared.runtimeSelection.activeBundles, retryModel)
          : runtimeAgent;

        if (config.env !== 'test') {
          this.logger?.warn?.('[runPortfolioManager] retrying transient model failure with sdk session continuity', {
            error: err instanceof Error ? err.message : String(err),
            retryModel: typeof retryModel === 'string' ? retryModel : undefined,
            userId,
            requestId,
          });
        }
        if (config.devTerminalStream) {
          console.log(
            `[DEV] ⚠️  retrying transient model failure with sdk session continuity` +
            `${retryModel ? ` via ${String(retryModel)}` : ''}` +
            ` (error: ${err instanceof Error ? err.message : String(err)})`
          );
        }

        try {
          ({ history, finalText, newItems, lastResponseId } = await runAgentWithDevTerminalSupport({
            agent: retryAgent,
            input,
            agentContext: prepared.agentContext,
            maxTurns: this.maxTurns,
            session: prepared.session,
            // previousResponseId intentionally omitted — same reason as initial run.
            lifecycleLoggingEnabled: config.devTerminalStream,
            logger: this.logger,
            originalMessage: message,
          }));
        } catch (retryErr) {
          this.logLocalModelRequestDiagnostic({
            attempt: 'retry',
            effectiveRequestId,
            error: retryErr,
            modelInput: input,
            compiledContracts: pre.compiledContracts,
            message,
            runtimeSelection: prepared.runtimeSelection,
          });
          capturedRunError = retryErr instanceof Error ? retryErr : new Error(String(retryErr));
          throw retryErr;
        }
      }
    } finally {
      try {
        // Use newItems (RunItem[]) not history (AgentInputItem[]) —
        // classifyTurnHistory uses RunItem discriminated unions (item.type === 'tool_call_item' etc.)
        // which only work on RunItem[], not AgentInputItem[].
        const capturedHistory = this.classifyTurnHistory(newItems);
        getActiveCollector()?.completeRuntimeTurn(effectiveRequestId, {
          compiledContracts: pre.compiledContracts,
          rawInputTurns: pre.items,
          modelInputSnapshot: cloneInputItems(input),
          toolCalls: capturedHistory.toolCalls as unknown as AgentInputItem[],
          toolResults: capturedHistory.toolResults as unknown as AgentInputItem[],
          finalOutput: typeof finalText === 'string' ? finalText : undefined,
          runError: capturedRunError
            ? { name: capturedRunError.name, message: capturedRunError.message, stack: capturedRunError.stack }
            : undefined,
          transientErrors: transientInitialError
            ? [{ name: transientInitialError.name, message: transientInitialError.message, stack: transientInitialError.stack }]
            : undefined,
        });
      } catch (captureErr) {
        this.logger?.warn?.('[runPortfolioManager] completeRuntimeTurn failed in finally', { error: captureErr });
      }
    }

    const historyItems = history as unknown as RunItem[];
    const historyClassification = this.classifyTurnHistory(historyItems);
    const shouldReplayPendingIntent =
      allowReplay &&
      this.shouldReplayPendingIntent(
        prepared.runtimeSelection,
        prepared.storedPendingUserIntent
      );
    const finalTextStr = typeof finalText === 'string' ? finalText : (finalText ?? '');
    let finalOutput = composeAssistantFinalMessage(finalTextStr);

    const policyFlags = prepared.runtimeSelection.policyFlags;
    if (policyFlags.requiresToolProof) {
      const strictToolProofTurn = isStrictToolProofTurn(prepared.runtimeSelection);
      const claimType = strictToolProofTurn ? null : resolveCompletionClaimType(finalOutput, prepared.runtimeSelection);
      if (
        (strictToolProofTurn || claimType !== null) &&
        !historyClassification.hasSuccessfulToolProof &&
        !hasSameRunToolProof &&
        !this.allowsProoflessClarification({
          finalOutput,
          runtimeSelection: prepared.runtimeSelection,
        })
      ) {
        finalOutput = PortfolioAgent.GUARDRAIL_MESSAGE_TOOL_PROOF;
        this.logger?.warn?.('[runPortfolioManager] requiresToolProof: model produced output without successful tool proof', {
          requestId: effectiveRequestId,
          deterministicRenderer: prepared.runtimeSelection.deterministicRenderer,
          triggeredBy: strictToolProofTurn ? 'strict_turn' : (claimType ?? 'unknown'),
          fallbackApplied: true,
        });
      }
    }

    try {
      getActiveCollector()?.completeRuntimeTurn(effectiveRequestId, { finalOutput });
    } catch (captureErr) {
      this.logger?.warn?.('[runPortfolioManager] post-run finalOutput patch failed', { error: captureErr });
    }

    effectiveProfileForPersistence = this.withConversationState(
      effectiveProfileForPersistence,
      userId,
      prepared.sid,
      this.resolveNextConversationState({
        currentState: this.getConversationState(effectiveProfileForPersistence),
        latestUserMessage: message,
        turnAnalysis: prepared.turnAnalysis,
        pendingUserIntent: prepared.storedPendingUserIntent,
        finalOutput,
        shouldReplayPendingIntent,
      })
    );
    if (lastResponseId) {
      effectiveProfileForPersistence = {
        ...effectiveProfileForPersistence,
        session: this.buildSessionState(
          effectiveProfileForPersistence,
          prepared.sid,
          userId,
          { lastResponseId }
        ),
      };
    }
    await this.persistPortfolioExecution({
      userId,
      sid: prepared.sid,
      cache,
      tenantScope: prepared.tenantScope,
      persistedProfile: prepared.effectiveProfile,
      effectiveProfile: effectiveProfileForPersistence,
      requestId,
    });

    if (shouldReplayPendingIntent) {
      const replayObservation = startSpanObservation('portfolio_replay_continuation', {
        input: {
          replayMessage: prepared.storedPendingUserIntent,
        },
        metadata: {
          requestId,
          sessionId: prepared.sid,
          triggerMessage: message,
        },
      });
      updateObservationTrace(replayObservation, {
        requestId,
        sessionId: prepared.sid,
      });
      try {
        const replayOutput = await this.runPortfolioManager(
          prepared.storedPendingUserIntent as string,
          userId,
          effectiveProfileForPersistence,
          languagePreference,
          cache,
          effectiveRequestId,
          metadata,
          flags,
          {
            allowReplay: false,
            hasSameRunToolProof: true,
          }
        );
        endObservation(replayObservation, {
          output: { replayed: true },
          metadata: { status: 'completed' },
        });
        return replayOutput;
      } catch (error) {
        this.logger.warn('Replay continuation failed; preserving pending intent', {
          userId: maskId(userId),
          error: error instanceof Error ? error.message : String(error),
        });
        endObservation(replayObservation, {
          output: { replayed: false },
          metadata: {
            status: 'error',
            error: error instanceof Error ? error.message : String(error),
          },
        });
        return renderReplayFallbackMessage(languagePreference);
      }
    }

    this.logger.info('Portfolio manager execution successful', { requestId });
    return finalOutput;
  }

  private normalizeFlagsRecord(value: unknown): FeatureFlags | undefined {
    if (!this.isPlainObject(value)) return undefined;

    const normalized: FeatureFlags = {};
    for (const [key, entry] of Object.entries(value)) {
      if (
        typeof entry === 'boolean' ||
        typeof entry === 'string' ||
        typeof entry === 'number' ||
        entry === undefined
      ) {
        normalized[key] = entry as string | number | boolean;
      }
    }

    return Object.keys(normalized).length > 0 ? normalized : undefined;
  }

  private buildRawAgentContext(input: {
    userId: string;
    effectiveProfile: UserProfile | null;
    tenantScope: { aid: string; uid: string; wid: string };
    sessionId: string;
    cache?: CacheService;
    requestId?: string;
    languagePreference: string;
    latestUserMessage: string;
    metadata?: Record<string, unknown> | null;
    flags?: Record<string, unknown> | null;
    onboardingAnswers: Record<string, unknown> | null;
  }): MutableRunContext {
    return {
      userId: input.userId,
      aid: input.effectiveProfile?.aid ?? input.tenantScope.aid,
      uid: input.effectiveProfile?.uid ?? input.tenantScope.uid,
      wid: input.effectiveProfile?.wid ?? input.tenantScope.wid,
      userProfileService: this.userProfileService,
      timestamp: Date.now(),
      sessionId: input.sessionId,
      cache: input.cache,
      requestId: input.requestId,
      languagePreference: input.languagePreference,
      latestUserMessage: input.latestUserMessage,
      flags: this.normalizeFlagsRecord(input.flags),
      metadata: this.isPlainObject(input.metadata) ? input.metadata : undefined,
      userProfile: input.effectiveProfile,
      session: input.effectiveProfile?.session ?? null,
      onboardingAnswers: input.onboardingAnswers,
      preferences: {
        ...(input.effectiveProfile?.preferences ?? {}),
        language: input.languagePreference,
      },
    };
  }

  private async preparePortfolioSession(input: {
    message: string;
    userId: string;
    userProfile: UserProfile | null;
    languagePreference: string;
    cache?: CacheService;
    requestId?: string;
    metadata?: Record<string, unknown> | null;
    flags?: Record<string, unknown> | null;
  }): Promise<PreparedSession> {
    const effectiveProfile = input.userProfile;
    const tenantScope = this.resolveTenantScope(input.userId, effectiveProfile);
    const sid = await this.userProfileService.ensureSessionId(input.userId, input.cache, tenantScope);
    const [loaded, ltmEntries] = await Promise.all([
      this.userProfileService.loadConversationThread(input.userId, sid, input.cache, tenantScope),
      this.fetchRecentProfileLtm(tenantScope),
    ]);

    const prior = (loaded ?? []) as AgentInputItem[];
    const { isFirstAssistantReply } = deriveConversationTurnSignals({
      priorItems: prior as unknown as readonly { type?: string; role: string; content?: unknown }[],
    });

    const onboardingBootstrap = await this.onboardingBootstrapPolicy.apply(
      input.userId,
      effectiveProfile,
      input.cache,
      { isFirstAssistantReply }
    );
    const runtimeProfile = onboardingBootstrap.profile;
    // Mutual-exclusion: OnboardingBootstrapPolicy already provides warmth when active.
    const socialOpeningInstruction = buildSocialOpeningInstruction({
      isFirstAssistantReply,
      onboardingInstructionActive: onboardingBootstrap.systemInstruction !== null,
    });
    const onboardingAnswers = extractOnboardingAnswersFromProfile(runtimeProfile);
    const memoryLiteral = buildMemoryLiteral(runtimeProfile);
    const ltmLiteral = buildLtmLiteral(ltmEntries);
    const conversationState = this.getConversationState(runtimeProfile);
    const storedPendingUserIntent = conversationState.pendingUserIntent;
    const rawAgentContext = this.buildRawAgentContext({
      userId: input.userId,
      effectiveProfile: runtimeProfile,
      tenantScope,
      sessionId: sid,
      cache: input.cache,
      requestId: input.requestId,
      languagePreference: input.languagePreference,
      latestUserMessage: input.message,
      metadata: input.metadata,
      flags: input.flags,
      onboardingAnswers: onboardingAnswers ?? null,
    });
    rawAgentContext.pendingUserIntent = storedPendingUserIntent;
    const agentContext = buildAgentContext(rawAgentContext) as MutableRunContext;
    // Seed conversation history so ensureRuntimeArtifacts can extract recentContext
    // for multi-turn semantic routing.
    agentContext.conversationHistory = prior;
    // NOTE: pre-seeding pendingUserIntent before ensureRuntimeArtifacts is load-bearing —
    // analyzeTurn reads it directly from agentContext to compute hasPendingKyteFlow.
    // The second assignment below overwrites with the kyte gate's resolved intent.
    // Do not insert pendingUserIntent reads between these two lines.
    const { turnAnalysis, runtimeSelection } = await this.ensureRuntimeArtifacts(agentContext);

    const session = new SdkSessionAdapter({
      sessionId: sid,
      identity: { aid: tenantScope.aid, uid: tenantScope.uid, wid: tenantScope.wid },
      cache: input.cache,
      cacheUserId: input.userId,
      initialHistory: prior,
    });
    previewHistoryForDevTerminal(config.devTerminalStream, prior);
    return {
      onboardingSystemInstruction: onboardingBootstrap.systemInstruction,
      socialOpeningInstruction,
      effectiveProfile: runtimeProfile,
      tenantScope,
      storedPendingUserIntent,
      sid,
      prior,
      session,
      agentContext,
      turnAnalysis,
      runtimeSelection,
      memoryLiteral,
      ltmLiteral,
      isFirstAssistantReply,
    };
  }

  private async buildPreInputItems(input: {
    onboardingSystemInstruction?: string | null;
    socialOpeningInstruction?: string | null;
    effectiveProfile: UserProfile | null;
    agentContext: Record<string, unknown>;
    runtimeSelection: RuntimeSelection;
    memoryLiteral: string;
    ltmLiteral: string;
    session: Session;
  }): Promise<{ items: AgentInputItem[]; compiledContracts: string | undefined }> {
    const items: AgentInputItem[] = [];
    let compiledContracts: string | undefined;

    if (input.onboardingSystemInstruction) {
      items.push({
        type: 'message',
        role: 'system',
        content: input.onboardingSystemInstruction,
      } as AgentInputItem);
    }

    if (input.socialOpeningInstruction) {
      items.push({
        type: 'message',
        role: 'system',
        content: input.socialOpeningInstruction,
      } as AgentInputItem);
    }

    const sessionHistory = await input.session.getItems();
    const contractSystemItem = await this.buildSystemItem({
      assembledHistory: sessionHistory,
      memory: input.memoryLiteral,
      ltm: input.ltmLiteral,
      userProfile: input.effectiveProfile,
      agentContext: input.agentContext,
      runtimeSelection: input.runtimeSelection,
    });
    if (contractSystemItem) {
      items.push(contractSystemItem);
      compiledContracts = typeof (contractSystemItem as { content?: unknown }).content === 'string'
        ? (contractSystemItem as { content: string }).content
        : undefined;
    }

    return { items, compiledContracts };
  }

  private async persistPortfolioExecution(input: {
    userId: string;
    sid: string;
    cache?: CacheService;
    tenantScope: { aid: string; uid: string; wid: string };
    persistedProfile: UserProfile | null;
    effectiveProfile: UserProfile | null;
    requestId?: string;
  }): Promise<void> {
    const persistenceTasks: Promise<unknown>[] = [];

    if (this.shouldPersistSessionUpdate(input.persistedProfile, input.effectiveProfile, input.sid, input.userId)) {
      const updates: Record<string, unknown> = {
        session: this.buildSessionState(
          input.effectiveProfile,
          input.sid,
          input.userId
        ),
      };

      persistenceTasks.push(
        this.userProfileService.updateUserProfile(
          input.userId,
          updates,
          {
            cache: input.cache,
            existingProfile: input.effectiveProfile ?? input.persistedProfile ?? undefined,
          }
        )
      );
    }

    const persisted = await this.awaitWithBudget(
      Promise.allSettled(persistenceTasks),
      PortfolioAgent.PERSISTENCE_BUDGET_MS
    );

    if (!persisted) {
      this.logger.warn('Persistence budget exceeded; returning response before persistence completion', {
        requestId: input.requestId,
        budgetMs: PortfolioAgent.PERSISTENCE_BUDGET_MS,
      });
      return;
    }

    if (config.devTerminalStream) {
      this.logger.debug('[DEV] Profile session state persisted');
    }
  }

  private async buildSystemItem(input: {
    assembledHistory: AgentInputItem[];
    memory: string;
    ltm: string;
    userProfile: UserProfile | null;
    agentContext: Record<string, unknown>;
    runtimeSelection: RuntimeSelection;
  }): Promise<AgentInputItem | null> {
    const compiler = this.contractCompiler;
    const heartbeatContext = input.runtimeSelection.analysis.heartbeatContext;
    void (asString((input.agentContext as MutableRunContext).pendingUserIntent) ?? null);
    const resolvedSkills = input.runtimeSelection.resolvedSkills;

    const rawVgf = input.userProfile?.progress?.vgf ?? { level: 0, completed_steps: [] };
    const vgfLevel = rawVgf?.level === 1 || rawVgf?.level === 2 || rawVgf?.level === 3 ? rawVgf.level : 0;
    const completedSteps = Array.isArray(rawVgf?.completed_steps)
      ? rawVgf.completed_steps.filter((step: unknown): step is string => typeof step === 'string' && step.trim().length > 0)
      : [];

    const compiled = compiler.compile({
      agents: buildAgentsContract({
        orchestration: 'single_orchestrator',
        transferTargets: [],
      }),
      soul: buildSoulContract({
        persona: 'Kai',
        guardrails: [
          'Keep responses focused on customer intent and the next best action.',
        ],
      }),
      tools: buildToolsContract({ tools: await this.resolveToolDescriptors(input.agentContext) }),
      skills: buildSkillsContract({ skills: resolvedSkills }),
      activeSkill: buildActiveSkillContract({ skills: resolvedSkills }),
      method: buildMethodContract({
        level: vgfLevel,
        completedSteps,
      }),
      heartbeat: buildHeartbeatContract(heartbeatContext),
      memory: buildMemoryContract({ facts: input.memory }),
      ltm: input.ltm,
      user: buildUserFactsContract({ profile: input.userProfile }),
    });

    if (!compiled.compiled.trim()) return null;
    return {
      type: 'message',
      role: 'system',
      content: compiled.compiled,
    } as AgentInputItem;
  }

  private async fetchRecentProfileLtm(scope: { aid: string; uid: string; wid: string }): Promise<LTMEntry[]> {
    if (!config.featureFlags.useMemoryApi) {
      return [];
    }

    try {
      const detailed = await this.memoryClient.getByUserDetailed({
        aid: scope.aid,
        uid: scope.uid,
        wid: scope.wid,
        memoryType: 'profile',
        limit: 10,
      });
      const detailedEntries = detailed.entries ?? detailed.memories ?? detailed.data ?? [];
      return detailedEntries
        .filter((entry) => entry.memoryType === 'profile')
        .slice(0, 10);
    } catch (error) {
      const status = this.extractErrorStatus(error);
      const logContext = {
        aid: scope.aid,
        uid: scope.uid,
        wid: scope.wid,
        status: Number.isFinite(status) ? status : undefined,
        error: error instanceof Error ? error.message : String(error),
      };
      if (status === 404) {
        this.logger.debug('LTM not found', logContext);
      } else {
        this.logger.error('LTM fetch failed', error instanceof Error ? error : undefined, logContext);
      }
      return [];
    }
  }

  private extractErrorStatus(error: unknown): number {
    const directStatus = Number((error as { status?: unknown })?.status);
    if (Number.isFinite(directStatus)) return directStatus;
    const responseStatus = Number(
      (error as { response?: { status?: unknown } })?.response?.status
    );
    return responseStatus;
  }

  private extractHeartbeatContext(runContext: Record<string, unknown>): HeartbeatContractInput | null {
    const metadata = runContext?.metadata;
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
    const heartbeat = (metadata as Record<string, unknown>).heartbeat;
    if (!heartbeat || typeof heartbeat !== 'object' || Array.isArray(heartbeat)) return null;
    const raw = heartbeat as Record<string, unknown>;

    const actionType = raw.actionType;
    const trigger = raw.trigger;
    const action = typeof raw.action === 'string' ? raw.action.trim() : '';
    const ruleId = typeof raw.ruleId === 'string' ? raw.ruleId.trim() : '';

    if (
      (actionType !== 'reminder' && actionType !== 'report' && actionType !== 'operation') ||
      (trigger !== 'cron' && trigger !== 'event' && trigger !== 'poll') ||
      !action ||
      !ruleId
    ) {
      return null;
    }

    return {
      actionType,
      action,
      ruleId,
      trigger,
      schedule: typeof raw.schedule === 'string' ? raw.schedule : undefined,
      timeZone: typeof raw.timeZone === 'string' ? raw.timeZone : undefined,
      payload:
        this.isPlainObject(raw.payload)
          ? raw.payload
          : undefined,
    };
  }

  private resolveTenantScope(userId: string, profile: UserProfile | null): { aid: string; uid: string; wid: string } {
    return {
      aid: profile?.aid ?? userId,
      uid: profile?.uid ?? userId,
      wid: profile?.wid ?? userId,
    };
  }

  private getConversationState(profile: UserProfile | null | undefined): ConversationState {
    return createConversationState(profile?.session?.conversationState);
  }

  private buildPersistableSessionSnapshot(
    profile: UserProfile | null | undefined,
    sessionId: string,
    userId: string
  ): Record<string, unknown> | null {
    const session = profile?.session ? this.buildSessionState(profile, sessionId, userId) : null;
    if (!session) return null;

    return {
      sessionId,
      userId,
      lastTraceId: session.lastTraceId ?? null,
      lastRunId: session.lastRunId ?? null,
      lastMessageAt: session.lastMessageAt?.toISOString?.() ?? null,
      lastResponseId: session.lastResponseId ?? null,
      conversationState: session.conversationState ?? null,
    };
  }

  private buildSessionState(
    profile: UserProfile | null | undefined,
    sessionId: string,
    userId: string,
    overrides: Partial<NonNullable<UserProfile['session']>> = {}
  ): NonNullable<UserProfile['session']> {
    const baseSession = profile?.session;

    return {
      sessionId,
      userId,
      lastTraceId: overrides.lastTraceId ?? baseSession?.lastTraceId,
      lastRunId: overrides.lastRunId ?? baseSession?.lastRunId,
      lastMessageAt: overrides.lastMessageAt ?? baseSession?.lastMessageAt,
      lastResponseId: overrides.lastResponseId ?? baseSession?.lastResponseId,
      conversationState:
        overrides.conversationState !== undefined
          ? overrides.conversationState
          : baseSession?.conversationState,
    };
  }

  private shouldPersistSessionUpdate(
    persistedProfile: UserProfile | null | undefined,
    effectiveProfile: UserProfile | null | undefined,
    sessionId: string,
    userId: string
  ): boolean {
    const nextSnapshot = this.buildPersistableSessionSnapshot(effectiveProfile, sessionId, userId);
    if (!nextSnapshot) return false;

    const currentSessionId = persistedProfile?.session?.sessionId ?? sessionId;
    const currentUserId = persistedProfile?.session?.userId ?? userId;
    const currentSnapshot = this.buildPersistableSessionSnapshot(
      persistedProfile,
      currentSessionId,
      currentUserId
    );
    // Compare scalar fields directly and preserve structural equality for conversationState.
    // conversationState is ConversationState | null at runtime; typed as unknown in Record<string,unknown>.
    const currCs = (currentSnapshot?.conversationState ?? null) as ConversationState | null;
    const nextCs = (nextSnapshot.conversationState ?? null) as ConversationState | null;
    return (
      currentSnapshot?.sessionId !== nextSnapshot.sessionId ||
      currentSnapshot?.userId !== nextSnapshot.userId ||
      currentSnapshot?.lastTraceId !== nextSnapshot.lastTraceId ||
      currentSnapshot?.lastRunId !== nextSnapshot.lastRunId ||
      currentSnapshot?.lastMessageAt !== nextSnapshot.lastMessageAt ||
      currentSnapshot?.lastResponseId !== nextSnapshot.lastResponseId ||
      currCs?.activeWorkflow !== nextCs?.activeWorkflow ||
      currCs?.pendingUserIntent !== nextCs?.pendingUserIntent ||
      currCs?.awaitingField !== nextCs?.awaitingField ||
      currCs?.postConnectFeature !== nextCs?.postConnectFeature ||
      currCs?.postConnectConnectionKind !== nextCs?.postConnectConnectionKind ||
      currCs?.lastToolOutcome?.status !== nextCs?.lastToolOutcome?.status ||
      currCs?.lastToolOutcome?.tool !== nextCs?.lastToolOutcome?.tool ||
      currCs?.lastToolOutcome?.summary !== nextCs?.lastToolOutcome?.summary ||
      currCs?.lastToolOutcome?.at !== nextCs?.lastToolOutcome?.at
    );
  }

  private withConversationState(
    profile: UserProfile | null | undefined,
    userId: string,
    sessionId: string,
    conversationState: ConversationState
  ): UserProfile {
    const baseProfile = profile ?? {
      _id: userId,
      aid: userId,
      uid: userId,
      wid: userId,
      active: true,
      kyte_user: false,
      creationDate: new Date(),
      updatedAt: new Date(),
    };

    return {
      ...baseProfile,
      session: this.buildSessionState(baseProfile, sessionId, userId, { conversationState }),
    };
  }

  private resolveNextConversationState(input: {
    currentState: ConversationState;
    latestUserMessage: string;
    turnAnalysis: TurnAnalysis;
    pendingUserIntent: string | null;
    finalOutput: string;
    shouldReplayPendingIntent: boolean;
  }): ConversationState {
    const next: ConversationState = {
      ...input.currentState,
    };

    // Manage pendingUserIntent from generic session state
    if (input.pendingUserIntent) {
      next.pendingUserIntent = input.pendingUserIntent;
    }

    if (!next.pendingUserIntent) {
      next.awaitingField = 'none';
      next.activeWorkflow = 'none';
    }

    return next;
  }

  private shouldReplayPendingIntent(
    _runtimeSelection: RuntimeSelection,
    storedPendingUserIntent: string | null
  ): boolean {
    if (!storedPendingUserIntent) return false;
    return false; // Auth continuation removed; replay based on storedPendingUserIntent presence only
  }

  private async awaitWithBudget<T>(work: Promise<T>, budgetMs: number): Promise<boolean> {
    const timeoutToken = Symbol('timeout');
    let timeoutHandle: NodeJS.Timeout | null = null;
    try {
      const result = await Promise.race<symbol | T>([
        work,
        new Promise<symbol>((resolve) => {
          timeoutHandle = setTimeout(() => resolve(timeoutToken), budgetMs);
        }),
      ]);
      return result !== timeoutToken;
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  }

  private async resolveActivePortfolioToolBundles(
    runContext: Record<string, unknown>
  ): Promise<PortfolioToolBundle[]> {
    return (await this.ensureRuntimeArtifacts(runContext)).runtimeSelection.activeBundles;
  }

  private buildPortfolioToolCacheKey(activeBundles: readonly PortfolioToolBundle[]): string {
    return Array.from(new Set(activeBundles)).sort().join('|') || 'none';
  }

  private getPortfolioTools(activeBundles: readonly PortfolioToolBundle[]): Tool[] {
    const cacheKey = this.buildPortfolioToolCacheKey(activeBundles);
    const cached = this.portfolioToolsByBundleKey.get(cacheKey);
    if (cached) {
      return cached;
    }

    const tools = buildPortfolioTools({ activeBundles });
    this.portfolioToolsByBundleKey.set(cacheKey, tools);
    return tools;
  }

  private buildTrackedPortfolioTools(
    activeBundles: readonly PortfolioToolBundle[],
    tracker: ToolCallTracker
  ): Tool[] {
    return this.getPortfolioTools(activeBundles).map((tool) =>
      wrapToolWithTracking(tool, String(tool.name ?? ''), tracker) as unknown as Tool
    );
  }

  private createRuntimePortfolioAgent(
    activeBundles: readonly PortfolioToolBundle[],
    model: RuntimeModel = this.resolvePrimaryRuntimeModel()
  ): Agent {
    const runtimeAgent = this.portfolioManagerAgent.clone({
      name: 'portfolio_sales_agent',
      model,
      modelSettings: this.resolveModelSettings(model),
      tools: this.buildTrackedPortfolioTools(activeBundles, new ToolCallTracker()) as unknown as never,
    });
    instrumentAgentForLangfuse(runtimeAgent, {
      agentId: this.id,
      agentName: this.name,
    });
    if (config.devTerminalStream) {
      ensureLifecycleLogging(runtimeAgent);
    }
    return runtimeAgent;
  }

  private async resolveToolDescriptors(runContext: Record<string, unknown>): Promise<ToolDescriptor[]> {
    const toolsList = this.getPortfolioTools(await this.resolveActivePortfolioToolBundles(runContext));
    const checks = toolsList.map(async (tool): Promise<ToolDescriptor | null> => {
      const toolName = typeof tool?.name === 'string' ? tool.name : '';
      if (!toolName) return null;

      const isEnabledFn = (tool as {
        isEnabled?: (input: { runContext?: unknown; context?: unknown }, agent: Agent) => Promise<boolean> | boolean;
      }).isEnabled;
      if (typeof isEnabledFn === 'function') {
        try {
          const enabled = await isEnabledFn(createToolContextEnvelope(runContext), this.portfolioManagerAgent as Agent);
          if (!enabled) return null;
        } catch {
        }
      }

      return {
        name: toolName,
        description:
          'description' in tool && typeof tool.description === 'string'
            ? tool.description
            : undefined,
      };
    });
    return (await Promise.all(checks)).filter((d): d is ToolDescriptor => d !== null);
  }

  private async ensureRuntimeArtifacts(runContext: Record<string, unknown>): Promise<RuntimeArtifacts> {
    const mutableContext = runContext as MutableRunContext;
    const existingSelection = mutableContext.runtimeSelection as RuntimeSelection | undefined;

    if (existingSelection) {
      // Memoized path: selection already computed for this request context.
      // Recover turnAnalysis defensively (should always be set alongside runtimeSelection).
      const turnAnalysis =
        (mutableContext.turnAnalysis as TurnAnalysis | undefined) ??
        existingSelection.analysis;
      if (!mutableContext.turnAnalysis) mutableContext.turnAnalysis = turnAnalysis;
      return { turnAnalysis, runtimeSelection: existingSelection };
    }

    const userSkills = sanitizeSkillDefinitions(
      (mutableContext.userProfile as UserProfile | null | undefined)?.skills
    );
    const operatorSkillManagement = hasSkillManagementAccess(mutableContext);
    const conversationHistory = mutableContext.conversationHistory;
    const recentContext = extractRecentContext(conversationHistory ?? []);
    const turnAnalysis = await analyzeTurn({
      message: asString((mutableContext as MutableRunContext).latestUserMessage) ?? '',
      runContext: mutableContext,
      userSkills,
      operatorSkillManagement,
      cachedPendingUserIntent: asString((mutableContext as MutableRunContext).pendingUserIntent) ?? null,
      heartbeatContext: this.extractHeartbeatContext(mutableContext),
      recentContext,
    });
    const promptSource = await resolvePortfolioPromptSource(runContext);
    const runtimeSelection = resolveRuntimeSelection({
      analysis: turnAnalysis,
      userSkills,
      operatorSkillManagement,
      enableUserSkills: config.featureFlags.userSkills,
      userProfile: mutableContext.userProfile as UserProfile | null | undefined,
      promptSource,
    });

    mutableContext.turnAnalysis = turnAnalysis;
    mutableContext.runtimeSelection = runtimeSelection;

    return { turnAnalysis, runtimeSelection };
  }

  async execute(task: string, context: Record<string, unknown>): Promise<{
    success: boolean;
    output: string;
    confidence: number;
    data?: Record<string, unknown>;
  }> {
    try {
      const response = await this.processMessage(task, context);
      return {
        success: true,
        output: response,
        confidence: 0.9,
        data: { agentId: this.id }
      };
    } catch (error) {
      return {
        success: false,
        output: 'Error processing portfolio agent request',
        confidence: 0,
        data: { error: error instanceof Error ? error.message : 'Unknown error' }
      };
    }
  }

  getStatus(): { status: string; agentCount: number; expertiseAgents: string[] } {
    return {
      status: 'active',
      agentCount: 1,
      expertiseAgents: [],
    };
  }
}
