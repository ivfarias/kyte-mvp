import { tool, type RunContext } from '@openai/agents';
import { z } from 'zod';

import { memoryApiClient } from '../../infrastructure/external/clients/memory/MemoryApiClient.js';
import { UserProfileService } from '../../infrastructure/persistence/services/UserProfileService.js';
import { getToolCtx, requireUserId, type AppRunContext } from '../../shared/types/AppRunContext.js';
import { type BusinessProfile, type UserProfile, type UserProfileProfiling, type VgfProgress } from '../../shared/types/UserProfile.js';
import { createLogger } from '../../shared/utils/logging.js';
import { asString } from '../../shared/utils/stringHelpers.js';
import { createErrorFromException, createSuccessResponse } from '../utilities/responseUtils.js';
import { validateService } from '../utilities/serviceUtils.js';

const logger = createLogger('update_user_profile.tool');

const BusinessUpdateSchema = z
  .object({
    category: z.string().trim().min(1).nullable().optional(),
    service_channels: z.array(z.string().trim().min(1)).max(20).nullable().optional(),
    revenue_tier: z.string().trim().min(1).nullable().optional(),
    city: z.string().trim().min(1).nullable().optional(),
    registration_status: z.string().trim().min(1).nullable().optional(),
    pain_points: z.array(z.string().trim().min(1)).max(3).nullable().optional(),
    kyte_features_used: z.array(z.string().trim().min(1)).max(5).nullable().optional(),
    business_name: z.string().trim().min(1).nullable().optional(),
    business_description: z.string().trim().min(1).nullable().optional(),
    seeded_from_clinic: z.boolean().nullable().optional(),
  })
  .partial()
  .strict();

const OnboardingUpdateSchema = z
  .object({
    business_type: z.string().trim().min(1).nullable().optional(),
    service_channels: z.union([z.array(z.string().trim().min(1)).max(10), z.string().trim().min(1)]).nullable().optional(),
    registration_status: z.string().trim().min(1).nullable().optional(),
    revenue_tier: z.string().trim().min(1).nullable().optional(),
    main_challenge: z.string().trim().min(1).nullable().optional(),
    six_month_goal: z.string().trim().min(1).nullable().optional(),
  })
  .partial()
  .strict();

const UpdateUserProfileParamsSchema = z
  .object({
    vgf_level: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).nullable().optional(),
    completed_steps: z.array(z.string()).nullable().optional(),
    business_insight: z.string().nullable().optional(),
    business: BusinessUpdateSchema.nullable().optional(),
    onboarding: OnboardingUpdateSchema.nullable().optional(),
  })
  .strict();

type UpdateUserProfileParams = z.infer<typeof UpdateUserProfileParamsSchema>;
type ProfileCacheArg = Parameters<UserProfileService['getUserProfile']>[1];
type SessionCacheArg = Parameters<UserProfileService['ensureSessionId']>[1];

function normalizeCompletedSteps(steps: string[] | undefined): string[] {
  if (!Array.isArray(steps)) return [];
  const normalized = steps
    .map((step) => (typeof step === 'string' ? step.trim() : ''))
    .filter((step) => step.length > 0);
  return Array.from(new Set(normalized));
}

function normalizeBoundedArray(value: unknown, max: number): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const normalized = value
    .map((item) => asString(item))
    .filter((item): item is string => typeof item === 'string');
  if (normalized.length === 0) return undefined;
  return Array.from(new Set(normalized)).slice(0, max);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function normalizeDelimitedList(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split(/[,\n;|]/g)
        .map((item) => asString(item))
        .filter((item): item is string => typeof item === 'string')
    )
  );
}

const ONBOARDING_FLOW_STEPS = [
  { key: 'business_type', stepId: 'question-1' },
  { key: 'service_channels', stepId: 'question-2' },
  { key: 'registration_status', stepId: 'question-3' },
  { key: 'revenue_tier', stepId: 'question-4' },
] as const;

const ONBOARDING_OPTION_LABELS: Record<string, string> = {
  whatsapp: 'WhatsApp',
  social: 'Redes sociais',
  'in-person': 'Atendimento presencial',
  marketplace: 'Marketplace',
  website: 'Loja virtual',
  cnpj: 'CNPJ',
  cpf: 'CPF',
  opening: 'Abertura em andamento',
  'not-started': 'Ainda não começou',
  'under-7k': 'Até 7k',
  '7k-30k': '7k-30k',
  '30k-400k': '30k-400k',
  'over-400k': 'Acima de 400k',
};

type NormalizedOnboardingPayload = {
  answers: Record<string, string>;
  business: Partial<BusinessProfile>;
  profiling?: UserProfileProfiling;
  step?: string;
  completed?: boolean;
};

function toOption(value: string): { id: string; label: string } {
  const trimmed = value.trim();
  const normalizedId = trimmed
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const id = normalizedId || trimmed.toLowerCase();
  return {
    id,
    label: ONBOARDING_OPTION_LABELS[id] ?? trimmed,
  };
}

function upsertProfilingAnswer(
  answers: UserProfileProfiling['answers'],
  stepId: string,
  selectedOptions: { id: string; label: string }[]
): void {
  if (!Array.isArray(selectedOptions) || selectedOptions.length === 0) return;
  const idx = answers.findIndex((answer) => answer.stepId === stepId);
  const nextValue = { stepId, selectedOptions };
  if (idx >= 0) {
    answers[idx] = nextValue;
  } else {
    answers.push(nextValue);
  }
}

function normalizeOnboardingUpdate(
  input: z.infer<typeof OnboardingUpdateSchema> | null | undefined,
  profile: UserProfile | null
): NormalizedOnboardingPayload | undefined {
  if (!input || typeof input !== 'object') return undefined;

  const answers: Record<string, string> = {};
  const business: Partial<BusinessProfile> = {};

  const assignAnswer = (key: keyof z.infer<typeof OnboardingUpdateSchema>, value: string | undefined) => {
    if (value) answers[key] = value;
  };

  const businessType = asString(input.business_type);
  if (businessType) {
    assignAnswer('business_type', businessType);
    business.category = businessType;
  }

  const serviceChannelsFromArray = normalizeBoundedArray(
    Array.isArray(input.service_channels) ? input.service_channels : undefined,
    10
  );
  const serviceChannelsFromString =
    typeof input.service_channels === 'string'
      ? normalizeDelimitedList(input.service_channels)
      : undefined;
  const serviceChannels = serviceChannelsFromArray ?? serviceChannelsFromString;
  if (serviceChannels && serviceChannels.length > 0) {
    assignAnswer('service_channels', serviceChannels.join(', '));
    business.service_channels = serviceChannels;
  }

  const registrationStatus = asString(input.registration_status);
  if (registrationStatus) {
    assignAnswer('registration_status', registrationStatus);
    business.registration_status = registrationStatus;
  }

  const revenueTier = asString(input.revenue_tier);
  if (revenueTier) {
    assignAnswer('revenue_tier', revenueTier);
    business.revenue_tier = revenueTier;
  }

  const mainChallenge = asString(input.main_challenge);
  if (mainChallenge) {
    assignAnswer('main_challenge', mainChallenge);
    business.pain_points = [mainChallenge];
  }

  const sixMonthGoal = asString(input.six_month_goal);
  if (sixMonthGoal) {
    assignAnswer('six_month_goal', sixMonthGoal);
  }

  if (Object.keys(answers).length === 0) return undefined;

  const existingAnswers = asRecord(asRecord(profile?.progress)?.onboarding_answers);
  const mergedAnswers: Record<string, unknown> = {
    ...(existingAnswers ?? {}),
    ...answers,
  };

  const requiredKeys = ONBOARDING_FLOW_STEPS.map((step) => step.key);
  const missingRequired = requiredKeys.filter((key) => {
    const value = asString(mergedAnswers[key]);
    return !value;
  });

  const nextStep =
    missingRequired.length > 0
      ? ONBOARDING_FLOW_STEPS.find((step) => step.key === missingRequired[0])?.stepId
      : 'completed';

  const existingProfiling = profile?.profiling;
  const profilingAnswers = Array.isArray(existingProfiling?.answers)
    ? [...existingProfiling.answers.map((answer) => ({ ...answer, selectedOptions: [...answer.selectedOptions] }))]
    : [];

  if (businessType) {
    upsertProfilingAnswer(profilingAnswers, 'question-1', [toOption(businessType)]);
  }
  if (serviceChannels && serviceChannels.length > 0) {
    upsertProfilingAnswer(profilingAnswers, 'question-2', serviceChannels.map((channel) => toOption(channel)));
  }
  if (registrationStatus) {
    upsertProfilingAnswer(profilingAnswers, 'question-3', [toOption(registrationStatus)]);
  }
  if (revenueTier) {
    upsertProfilingAnswer(profilingAnswers, 'question-4', [toOption(revenueTier)]);
  }

  const profiling =
    profilingAnswers.length > 0
      ? {
          answers: profilingAnswers,
          ...(typeof existingProfiling?.isICP === 'boolean' ? { isICP: existingProfiling.isICP } : {}),
          ...(existingProfiling?.tier ? { tier: existingProfiling.tier } : {}),
        }
      : undefined;

  return {
    answers: Object.fromEntries(
      Object.entries(mergedAnswers)
        .map(([key, value]) => [key, asString(value) ?? String(value ?? '').trim()])
        .filter(([, value]) => value.length > 0)
    ),
    business,
    profiling,
    step: nextStep,
    completed: missingRequired.length === 0,
  };
}

function setIfString<K extends keyof BusinessProfile>(
  target: Partial<BusinessProfile>,
  key: K,
  value: unknown
): void {
  const parsed = asString(value);
  if (parsed) (target as Record<string, unknown>)[key] = parsed;
}

function setIfBoundedArray<K extends keyof BusinessProfile>(
  target: Partial<BusinessProfile>,
  key: K,
  value: unknown,
  max: number
): void {
  const parsed = normalizeBoundedArray(value, max);
  if (parsed && parsed.length > 0) (target as Record<string, unknown>)[key] = parsed;
}

export function normalizeBusinessUpdate(input: z.infer<typeof BusinessUpdateSchema> | null | undefined): Partial<BusinessProfile> | undefined {
  if (!input || typeof input !== 'object') return undefined;

  const normalized: Partial<BusinessProfile> = {};

  setIfString(normalized, 'category', input.category);
  setIfString(normalized, 'revenue_tier', input.revenue_tier);
  setIfString(normalized, 'city', input.city);
  setIfString(normalized, 'registration_status', input.registration_status);
  setIfString(normalized, 'business_name', input.business_name);
  setIfString(normalized, 'business_description', input.business_description);
  setIfBoundedArray(normalized, 'service_channels', input.service_channels, 20);
  setIfBoundedArray(normalized, 'pain_points', input.pain_points, 3);
  setIfBoundedArray(normalized, 'kyte_features_used', input.kyte_features_used, 5);

  if (input.seeded_from_clinic != null) {
    normalized.seeded_from_clinic = input.seeded_from_clinic;
  }

  return Object.keys(normalized).length > 0 ? normalized : undefined;
}

async function markSessionMemoryWritten(
  userId: string,
  userProfileService: UserProfileService,
  profile: UserProfile | null,
  ctx: Pick<AppRunContext, 'aid' | 'uid' | 'wid' | 'cache'>
): Promise<void> {
  try {
    const cache = ctx.cache as SessionCacheArg;
    const aid = asString(profile?.aid) ?? asString(ctx.aid) ?? userId;
    const uid = asString(profile?.uid) ?? asString(ctx.uid) ?? userId;
    const wid = asString(profile?.wid) ?? asString(ctx.wid) ?? userId;

    const sessionId =
      asString(profile?.session?.sessionId) ??
      (await userProfileService.ensureSessionId(
        userId,
        cache,
        { aid, uid, wid }
      ));

    const existingSTM = await memoryApiClient.getSTM(sessionId).catch(() => null);
    const slots = {
      ...(existingSTM?.slots ?? {}),
      memory_written: true,
    };

    await memoryApiClient.putSTM({
      session_id: sessionId,
      aid,
      uid,
      wid,
      slots,
      mode: 'append',
    });
  } catch (error) {
    logger.warn('Failed to mark STM memory_written slot', {
      userId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

type ProfileUpdateFlags = {
  hasVgfLevel: boolean;
  hasCompletedSteps: boolean;
  shouldUpdateVgf: boolean;
  shouldUpdateInsight: boolean;
  shouldUpdateBusiness: boolean;
  shouldUpdateOnboarding: boolean;
};

class ServiceUnavailableError extends Error {}

function resolveProfileUpdateFlags(
  params: UpdateUserProfileParams,
  businessInsight: string,
  businessUpdate: Partial<BusinessProfile> | undefined,
  onboardingUpdate: NormalizedOnboardingPayload | undefined
): ProfileUpdateFlags {
  const hasVgfLevel = params.vgf_level !== undefined && params.vgf_level !== null;
  const hasCompletedSteps = Array.isArray(params.completed_steps);
  const shouldUpdateVgf = hasVgfLevel || hasCompletedSteps;

  return {
    hasVgfLevel,
    hasCompletedSteps,
    shouldUpdateVgf,
    shouldUpdateInsight: businessInsight.length > 0,
    shouldUpdateBusiness: !!businessUpdate,
    shouldUpdateOnboarding: !!onboardingUpdate,
  };
}

function resolveBusinessInsight(params: UpdateUserProfileParams): string {
  return typeof params.business_insight === 'string' ? params.business_insight.trim() : '';
}

function hasNoProfileUpdates(flags: ProfileUpdateFlags): boolean {
  return !flags.shouldUpdateVgf && !flags.shouldUpdateInsight && !flags.shouldUpdateBusiness && !flags.shouldUpdateOnboarding;
}

function hasAnyAnswerChange(
  newAnswers: Record<string, string>,
  existingAnswers: Record<string, unknown> | null
): boolean {
  if (!existingAnswers) return Object.keys(newAnswers).length > 0;
  return Object.keys(newAnswers).some((key) => {
    const existing = asString(existingAnswers[key]);
    const next = newAnswers[key];
    return next !== existing;
  });
}

function requireUserProfileService(ctx: Pick<AppRunContext, 'userProfileService'>): UserProfileService {
  const service = validateService<UserProfileService>(ctx, 'userProfileService');
  if (!service) {
    throw new ServiceUnavailableError('UserProfileService not available');
  }
  return service;
}

function buildVgfUpdate(
  params: UpdateUserProfileParams,
  profile: UserProfile | null,
  flags: Pick<ProfileUpdateFlags, 'hasVgfLevel' | 'hasCompletedSteps' | 'shouldUpdateVgf'>
): VgfProgress | undefined {
  if (!flags.shouldUpdateVgf) return undefined;

  const currentVgf = profile?.progress?.vgf;
  const resolvedLevel = Math.min(
    3,
    Math.max(0, Math.max(currentVgf?.level ?? 0, flags.hasVgfLevel ? params.vgf_level ?? 0 : currentVgf?.level ?? 0))
  ) as 0 | 1 | 2 | 3;
  const mergedCompletedSteps = Array.from(
    new Set([
      ...normalizeCompletedSteps(currentVgf?.completed_steps),
      ...normalizeCompletedSteps(flags.hasCompletedSteps ? params.completed_steps ?? undefined : undefined),
    ])
  );

  return {
    level: resolvedLevel,
    completed_steps: mergedCompletedSteps,
    last_updated: new Date().toISOString(),
  };
}

function buildProfileUpdates(input: {
  params: UpdateUserProfileParams;
  profile: UserProfile | null;
  businessInsight: string;
  businessUpdate: Partial<BusinessProfile> | undefined;
  onboardingUpdate: NormalizedOnboardingPayload | undefined;
  flags: ProfileUpdateFlags;
  hasOnboardingAnswerChanges: boolean;
}): { updates: Partial<UserProfile>; updatedVgf?: VgfProgress } {
  const { params, profile, businessInsight, businessUpdate, onboardingUpdate, flags, hasOnboardingAnswerChanges } = input;
  const updates: Partial<UserProfile> = {};

  const updatedVgf = buildVgfUpdate(params, profile, flags);
  if (updatedVgf) {
    updates.progress = {
      ...(profile?.progress ?? {}),
      vgf: updatedVgf,
    };
  }

  if (flags.shouldUpdateInsight) {
    updates.preferences = {
      ...(profile?.preferences ?? {}),
      businessInsight,
    };
  }

  if (flags.shouldUpdateBusiness && businessUpdate) {
    updates.business = businessUpdate;
  }

  if (flags.shouldUpdateOnboarding && onboardingUpdate) {
    // Idempotent re-write: answers/step/profiling are written even when values
    // match existing data (the agent submitted an onboarding payload). The
    // last_memory_written_at timestamp below is gated to actual answer changes
    // so downstream consumers can distinguish real updates from re-submissions.
    updates.progress = {
      ...(updates.progress ?? profile?.progress ?? {}),
      onboarding_answers: onboardingUpdate.answers,
      onboarding_step: onboardingUpdate.step,
      onboarding_completed: onboardingUpdate.completed,
    };

    updates.business = {
      ...(updates.business ?? {}),
      ...(onboardingUpdate.business ?? {}),
    };

    if (onboardingUpdate.profiling) {
      updates.profiling = onboardingUpdate.profiling;
    }
  }

  const hasContentUpdate = flags.shouldUpdateVgf || flags.shouldUpdateInsight || flags.shouldUpdateBusiness || hasOnboardingAnswerChanges;
  if (hasContentUpdate) {
    updates.meta = {
      ...(profile?.meta ?? {}),
      last_memory_written_at: new Date().toISOString(),
    };
  }

  return {
    updates,
    updatedVgf,
  };
}

function buildSemanticLtmText(input: {
  businessInsight: string;
  businessUpdate: Partial<BusinessProfile> | undefined;
  onboardingUpdate: NormalizedOnboardingPayload | undefined;
  flags: Pick<ProfileUpdateFlags, 'shouldUpdateInsight' | 'shouldUpdateOnboarding'>;
}): string {
  if (input.flags.shouldUpdateInsight) return input.businessInsight;
  if (input.flags.shouldUpdateOnboarding) {
    return `Onboarding answers updated: ${JSON.stringify(input.onboardingUpdate?.answers ?? {})}`;
  }
  return `Business profile updated: ${JSON.stringify(input.businessUpdate)}`;
}

async function createSemanticProfileUpdateEntry(input: {
  userId: string;
  updatedProfile: UserProfile;
  businessInsight: string;
  businessUpdate: Partial<BusinessProfile> | undefined;
  onboardingUpdate: NormalizedOnboardingPayload | undefined;
  flags: Pick<ProfileUpdateFlags, 'shouldUpdateInsight' | 'shouldUpdateBusiness' | 'shouldUpdateOnboarding'>;
}): Promise<void> {
  if (!input.flags.shouldUpdateInsight && !input.flags.shouldUpdateBusiness && !input.flags.shouldUpdateOnboarding) return;

  const aid = asString(input.updatedProfile.aid) ?? input.userId;
  const uid = asString(input.updatedProfile.uid) ?? input.userId;
  const wid = asString(input.updatedProfile.wid) ?? input.userId;
  const textChunk = buildSemanticLtmText({
    businessInsight: input.businessInsight,
    businessUpdate: input.businessUpdate,
    onboardingUpdate: input.onboardingUpdate,
    flags: input.flags,
  });

  await memoryApiClient.createLTM({
    aid,
    uid,
    wid,
    memoryType: 'semantic',
    textChunk,
    tags: ['profile_update'],
  }).catch((err) => {
    if (process.env.NODE_ENV !== 'test') {
      logger.warn('Failed to create LTM entry after profile update', {
        userId: input.userId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}

export const updateUserProfileTool = tool({
  name: 'update_user_profile',
  description: 'Update business insights, conversational onboarding answers, and merchant journey progress in the user profile',
  parameters: UpdateUserProfileParamsSchema,
  strict: true as true,
  async execute(params: UpdateUserProfileParams, runContext: RunContext<AppRunContext> | undefined) {
    try {
      const ctx = getToolCtx(runContext);
      const userProfileService = requireUserProfileService(ctx);
      const userId = requireUserId(ctx);
      const cache = ctx.cache as ProfileCacheArg;
      const businessInsight = resolveBusinessInsight(params);
      const profile = await userProfileService.getUserProfile(
        userId,
        cache
      );
      const businessUpdate = normalizeBusinessUpdate(params.business);
      const onboardingUpdate = normalizeOnboardingUpdate(params.onboarding, profile);
      const flags = resolveProfileUpdateFlags(params, businessInsight, businessUpdate, onboardingUpdate);

      if (hasNoProfileUpdates(flags)) {
        return createSuccessResponse('No profile updates were provided.');
      }
      const existingOnboardingAnswers = asRecord(profile?.progress?.onboarding_answers) ?? null;
      const hasOnboardingAnswerChanges = onboardingUpdate
        ? hasAnyAnswerChange(onboardingUpdate.answers, existingOnboardingAnswers)
        : false;
      const { updates, updatedVgf } = buildProfileUpdates({
        params,
        profile,
        businessInsight,
        businessUpdate,
        onboardingUpdate,
        flags,
        hasOnboardingAnswerChanges,
      });

      const updatedProfile = await userProfileService.updateUserProfile(
        userId,
        updates,
        {
          cache,
          existingProfile: profile ?? undefined,
        }
      );
      await Promise.allSettled([
        markSessionMemoryWritten(userId, userProfileService, updatedProfile, ctx),
        createSemanticProfileUpdateEntry({
          userId,
          updatedProfile,
          businessInsight,
          businessUpdate,
          onboardingUpdate,
          flags,
        }),
      ]);

      return createSuccessResponse('User profile updated successfully.', {
        data: {
          updated: {
            vgf: updatedVgf,
            business_insight: flags.shouldUpdateInsight ? businessInsight : undefined,
            business: flags.shouldUpdateBusiness ? businessUpdate : undefined,
            onboarding: flags.shouldUpdateOnboarding ? onboardingUpdate : undefined,
            last_memory_written_at: updatedProfile.meta?.last_memory_written_at,
          },
        },
      });
    } catch (error) {
      if (error instanceof ServiceUnavailableError) {
        return createErrorFromException(error, 'SERVICE_UNAVAILABLE');
      }
      return createErrorFromException(error, 'PROFILE_UPDATE_FAILED');
    }
  },
});
