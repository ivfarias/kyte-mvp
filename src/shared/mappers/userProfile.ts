import { z } from 'zod';

import type {
  ConversationState,
  ConversationStateLastToolOutcome,
  UserProfile,
  UserProfilePreferences,
  UserProfileProgress,
  VgfProgress,
  BusinessProfile,
  UserProfileMeta,
  UserProfileProfiling,
  ProfilingAnswer,
  ProfilingOption,
  SubscriptionInfo,
} from '../types/UserProfile.js';
import {
  createConversationState,
  normalizeSubscriptionPlan,
  normalizeSubscriptionStatus,
  isSubscriptionRecurrence,
} from '../types/UserProfile.js';
import { PartialConversationStateSchema } from '../types/conversation/Session.js';
import { cloneSkillDefinition, type SkillDefinition, SkillDefinitionSchema } from '../types/Skill.js';
import { asString } from '../utils/stringHelpers.js';

const NullableStringOrDate = z.union([z.string(), z.date()]).optional().nullable();

const RemotePreferencesSchema = z
  .object({
    language: z.string().trim().min(1).optional(),
    businessName: z.string().optional(),
    displayName: z.string().optional(),
    businessDescription: z.string().optional(),
    businessInsight: z.string().optional(),
    business_insight: z.string().optional(),
    userLocation: z.record(z.string(), z.unknown()).optional(),
    business: z.unknown().optional(),
  })
  .partial()
  .passthrough();

const RemoteProgressSchema = z
  .object({
    last_message_at: NullableStringOrDate,
    last_proactive_at: NullableStringOrDate,
    proactive_opt_out: z.boolean().optional(),
    onboarding_answers: z.record(z.string(), z.unknown()).optional(),
    onboarding_step: z.string().optional(),
    onboarding_completed: z.boolean().optional(),
    vgf: z
      .object({
        level: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
        completed_steps: z.array(z.string()).optional(),
        last_updated: z.string().optional(),
      })
      .partial()
      .optional(),
  })
  .partial();

const RemoteBusinessSchema = z
  .object({
    category: z.string().optional(),
    service_channels: z.array(z.string()).optional(),
    revenue_tier: z.string().optional(),
    city: z.string().optional(),
    registration_status: z.string().optional(),
    pain_points: z.array(z.string()).optional(),
    kyte_features_used: z.array(z.string()).optional(),
    business_name: z.string().optional(),
    business_description: z.string().optional(),
    seeded_from_clinic: z.boolean().optional(),
  })
  .partial();

const RemoteMetaSchema = z
  .object({
    onboarding_acknowledged: z.boolean().optional(),
    onboarding_acknowledged_at: NullableStringOrDate,
    last_memory_written_at: NullableStringOrDate,
  })
  .partial();

const RemoteProfilingOptionSchema = z
  .object({
    id: z.string().optional(),
    label: z.string().optional(),
  })
  .partial();

const RemoteProfilingAnswerSchema = z
  .object({
    stepId: z.string().optional(),
    selectedOptions: z.array(RemoteProfilingOptionSchema).optional(),
  })
  .partial();

const RemoteProfilingSchema = z
  .object({
    answers: z.array(RemoteProfilingAnswerSchema).optional(),
    isICP: z.boolean().optional(),
    tier: z.union([z.literal('prime'), z.literal('grow'), z.literal('pro')]).optional(),
  })
  .partial();

const RemoteSessionSchema = z
  .object({
    sessionId: z.string().trim().min(1).optional(),
    userId: z.string().trim().min(1).optional(),
    lastMessageAt: NullableStringOrDate,
    lastTraceId: z.string().optional(),
    lastRunId: z.string().optional(),
    lastResponseId: z.string().optional(),
    conversationState: PartialConversationStateSchema.optional(),
  })
  .partial();

const RemoteSubscriptionSchema = z
  .object({
    plan: z.string().optional(),
    status: z.string().optional(),
    buy_date: z.string().optional(),
    buyDate: z.string().optional(),
    end_date: z.string().optional(),
    endDate: z.string().optional(),
    tolerance_date: z.string().optional(),
    toleranceDate: z.string().optional(),
    toleranceEndDate: z.string().optional(),
    recurrence: z.string().optional(),
  })
  .partial();

export const RemoteUserProfileSchema = z
  .object({
    _id: z.string().optional(),
    aid: z.string().trim().min(1).optional().nullable(),
    uid: z.string().trim().min(1).optional().nullable(),
    wid: z.string().trim().min(1).optional().nullable(),
    active: z.boolean().optional(),
    kyte_user: z.boolean().optional(),
    preferences: RemotePreferencesSchema.optional().nullable(),
    progress: RemoteProgressSchema.optional().nullable(),
    business: RemoteBusinessSchema.optional().nullable(),
    meta: RemoteMetaSchema.optional().nullable(),
    profiling: RemoteProfilingSchema.optional().nullable(),
    session: RemoteSessionSchema.optional().nullable(),
    subscription: RemoteSubscriptionSchema.optional().nullable(),
    skills: z.array(SkillDefinitionSchema).optional().nullable(),
    updatedAt: NullableStringOrDate,
    creationDate: NullableStringOrDate,
    dateCreation: NullableStringOrDate,
  })
  .passthrough();

export type RemoteUserProfile = z.infer<typeof RemoteUserProfileSchema>;
export type RemotePreferences = z.infer<typeof RemotePreferencesSchema> | null | undefined;
export type RemoteProgress = z.infer<typeof RemoteProgressSchema> | null | undefined;
export type RemoteBusiness = z.infer<typeof RemoteBusinessSchema> | null | undefined;
export type RemoteMeta = z.infer<typeof RemoteMetaSchema> | null | undefined;
export type RemoteProfiling = z.infer<typeof RemoteProfilingSchema> | null | undefined;
export type RemoteSubscription = z.infer<typeof RemoteSubscriptionSchema> | null | undefined;
export type RemoteSkills = SkillDefinition[] | null | undefined;

function fromApiConversationState(remote: unknown): ConversationState | undefined {
  if (!remote || typeof remote !== 'object' || Array.isArray(remote)) {
    return undefined;
  }

  const raw = remote as Record<string, unknown>;
  const pendingUserIntent = asString(raw.pendingUserIntent) ?? null;
  const postConnectFeature = asString(raw.postConnectFeature) ?? null;

  let lastToolOutcome: ConversationStateLastToolOutcome | null = null;
  if (raw.lastToolOutcome && typeof raw.lastToolOutcome === 'object' && !Array.isArray(raw.lastToolOutcome)) {
    const candidate = raw.lastToolOutcome as Record<string, unknown>;
    if (
      typeof candidate.tool === 'string' &&
      (candidate.status === 'success' || candidate.status === 'error') &&
      typeof candidate.summary === 'string' &&
      typeof candidate.at === 'string'
    ) {
      lastToolOutcome = {
        tool: candidate.tool.trim(),
        status: candidate.status,
        summary: candidate.summary.trim(),
        at: candidate.at,
      };
    }
  }

  return createConversationState({
    activeWorkflow:
      raw.activeWorkflow === 'kyte_connect' ||
      raw.activeWorkflow === 'post_connect' ||
      raw.activeWorkflow === 'onboarding'
        ? raw.activeWorkflow
        : undefined,
    pendingUserIntent,
    awaitingField: raw.awaitingField === 'email' ? 'email' : undefined,
    postConnectFeature,
    lastToolOutcome,
  });
}

export function parseRemoteUserProfile(payload: unknown): RemoteUserProfile {
  return RemoteUserProfileSchema.parse(payload ?? {});
}

/**
 * Normalizes epoch-like numbers to milliseconds by detecting the precision tier.
 *
 * Tier thresholds (based on absolute value):
 * - >= 1e18  → nanoseconds:      divide by 1_000_000  (e.g. 1_700_000_000_000_000_000 → 1_700_000_000_000)
 * - >= 1e15  → microseconds:     divide by 1_000        (e.g. 1_700_000_000_000_000 → 1_700_000_000)
 * - >= 1e12  → milliseconds:     pass through unchanged
 * - >= 1e9   → seconds:          multiply by 1_000      (e.g. 1_700_000_000 → 1_700_000_000_000)
 * - >= 1e5   → seconds [1e5, 1e9):  multiply by 1_000      (e.g. 86_400_000 → 86_400_000_000)
 * - <  1e5   → already ms:       pass through unchanged
 */
function normalizeEpochValue(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  if (value === 0) return 0;

  const abs = Math.abs(value);

  if (abs >= 1e18) {
    return Math.trunc(value / 1_000_000);
  }

  if (abs >= 1e15) {
    return Math.trunc(value / 1_000);
  }

  if (abs >= 1e12) {
    return value;
  }

  if (abs >= 1e5) {
    return value * 1000;
  }

  return value;
}

export function asDate(value: unknown): Date | undefined {
  if (value === null || value === undefined) return undefined;
  if (value instanceof Date) return value;

  if (typeof value === 'number') {
    const normalized = normalizeEpochValue(value);
    if (normalized !== null) {
      const parsed = new Date(normalized);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed;
      }
    }
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;

    if (/^-?\d+$/.test(trimmed)) {
      const numericValue = Number(trimmed);
      const normalized = normalizeEpochValue(numericValue);
      if (normalized !== null) {
        const parsed = new Date(normalized);
        if (!Number.isNaN(parsed.getTime())) {
          return parsed;
        }
      }
    }

    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }

  const withValueOf =
    typeof value === 'object' && value !== null
      ? value as { valueOf?: () => unknown }
      : null;
  if (typeof withValueOf?.valueOf === 'function') {
    const primitive = withValueOf.valueOf();
    if (primitive !== value) {
      return asDate(primitive);
    }
  }

  const parsed = new Date(value as string | number | Date);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

export function asIso(value: unknown): string | undefined {
  if (!value) return undefined;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  return undefined;
}


function mergeBoundedStringArrays(base: unknown, updates: unknown, maxItems: number): string[] | undefined {
  const normalized = [
    ...(Array.isArray(base) ? base : []),
    ...(Array.isArray(updates) ? updates : []),
  ]
    .map((item) => asString(item))
    .filter((item): item is string => typeof item === 'string');
  if (normalized.length === 0) return undefined;
  return Array.from(new Set(normalized)).slice(0, maxItems);
}

export function fromApiSkills(remote: RemoteSkills): SkillDefinition[] | undefined {
  if (!Array.isArray(remote)) return undefined;
  return remote.map((skill) => cloneSkillDefinition(skill));
}

export function fromApiBusiness(remote: unknown): BusinessProfile | undefined {
  const parsed = RemoteBusinessSchema.safeParse(remote ?? {});
  if (!parsed.success) return undefined;
  const business = parsed.data;

  const mapped: BusinessProfile = {};

  const category = asString(business.category);
  if (category) mapped.category = category;

  const serviceChannels = mergeBoundedStringArrays([], business.service_channels, 20);
  if (serviceChannels && serviceChannels.length > 0) {
    mapped.service_channels = serviceChannels;
  }

  const revenueTier = asString(business.revenue_tier);
  if (revenueTier) mapped.revenue_tier = revenueTier;

  const city = asString(business.city);
  if (city) mapped.city = city;

  const registrationStatus = asString(business.registration_status);
  if (registrationStatus) mapped.registration_status = registrationStatus;

  const painPoints = mergeBoundedStringArrays([], business.pain_points, 3);
  if (painPoints && painPoints.length > 0) {
    mapped.pain_points = painPoints;
  }

  const kyteFeaturesUsed = mergeBoundedStringArrays([], business.kyte_features_used, 5);
  if (kyteFeaturesUsed && kyteFeaturesUsed.length > 0) {
    mapped.kyte_features_used = kyteFeaturesUsed;
  }

  const businessName = asString(business.business_name);
  if (businessName) mapped.business_name = businessName;

  const businessDescription = asString(business.business_description);
  if (businessDescription) mapped.business_description = businessDescription;

  if (typeof business.seeded_from_clinic === 'boolean') {
    mapped.seeded_from_clinic = business.seeded_from_clinic;
  }

  return Object.keys(mapped).length > 0 ? mapped : undefined;
}

function normalizeProfilingOptions(options: unknown): ProfilingOption[] {
  if (!Array.isArray(options)) return [];
  const normalized: ProfilingOption[] = [];
  for (const option of options) {
    const parsed = RemoteProfilingOptionSchema.safeParse(option ?? {});
    if (!parsed.success) continue;
    const id = asString(parsed.data.id);
    const label = asString(parsed.data.label);
    if (!id || !label) continue;
    normalized.push({ id, label });
  }
  return normalized;
}

function normalizeProfilingAnswers(answers: unknown): ProfilingAnswer[] {
  if (!Array.isArray(answers)) return [];
  const normalized: ProfilingAnswer[] = [];
  for (const answer of answers) {
    const parsed = RemoteProfilingAnswerSchema.safeParse(answer ?? {});
    if (!parsed.success) continue;
    const stepId = asString(parsed.data.stepId);
    if (!stepId) continue;
    const selectedOptions = normalizeProfilingOptions(parsed.data.selectedOptions);
    if (selectedOptions.length === 0) continue;
    normalized.push({ stepId, selectedOptions });
  }
  return normalized;
}

export function fromApiProfiling(remote: unknown): UserProfileProfiling | undefined {
  const parsed = RemoteProfilingSchema.safeParse(remote ?? {});
  if (!parsed.success) return undefined;

  const profiling: UserProfileProfiling = {
    answers: normalizeProfilingAnswers(parsed.data.answers),
  };

  if (typeof parsed.data.isICP === 'boolean') {
    profiling.isICP = parsed.data.isICP;
  }

  if (parsed.data.tier) {
    profiling.tier = parsed.data.tier;
  }

  return profiling.answers.length > 0 || profiling.isICP !== undefined || profiling.tier !== undefined
    ? profiling
    : undefined;
}

export function fromApiMeta(remote: unknown): UserProfileMeta | undefined {
  const parsed = RemoteMetaSchema.safeParse(remote ?? {});
  if (!parsed.success) return undefined;

  const meta: UserProfileMeta = {};
  if (typeof parsed.data.onboarding_acknowledged === 'boolean') {
    meta.onboarding_acknowledged = parsed.data.onboarding_acknowledged;
  }

  const onboardingAcknowledgedAt = asDate(parsed.data.onboarding_acknowledged_at) ?? asIso(parsed.data.onboarding_acknowledged_at);
  if (onboardingAcknowledgedAt) {
    meta.onboarding_acknowledged_at = onboardingAcknowledgedAt;
  }

  const lastMemoryWrittenAt = asDate(parsed.data.last_memory_written_at) ?? asIso(parsed.data.last_memory_written_at);
  if (lastMemoryWrittenAt) {
    meta.last_memory_written_at = lastMemoryWrittenAt;
  }

  return Object.keys(meta).length > 0 ? meta : undefined;
}

export function fromApiSubscription(remote: RemoteSubscription): SubscriptionInfo | undefined {
  if (!remote || typeof remote !== 'object') {
    return undefined;
  }

  const plan = normalizeSubscriptionPlan(asString(remote.plan));
  const status = normalizeSubscriptionStatus(asString(remote.status));
  if (!plan || !status) {
    return undefined;
  }

  const subscription: SubscriptionInfo = {
    plan,
    status,
  };

  const buyDate = asString(remote.buyDate) ?? asString(remote.buy_date);
  if (buyDate) {
    subscription.buyDate = buyDate;
  }

  const endDate = asString(remote.endDate) ?? asString(remote.end_date);
  if (endDate) {
    subscription.endDate = endDate;
  }

  const toleranceDate =
    asString(remote.toleranceDate) ??
    asString(remote.tolerance_date) ??
    asString(remote.toleranceEndDate);
  if (toleranceDate) {
    subscription.toleranceDate = toleranceDate;
  }

  const recurrence = asString(remote.recurrence);
  if (isSubscriptionRecurrence(recurrence)) {
    subscription.recurrence = recurrence;
  }

  return subscription;
}

export function mergeBusinessProfile(
  base: BusinessProfile | undefined,
  updates: BusinessProfile | undefined
): BusinessProfile | undefined {
  if (!base && !updates) return undefined;
  if (!updates) return base ? { ...base } : undefined;

  const merged: BusinessProfile = { ...(base ?? {}) };

  const assignOptionalString = (key: keyof BusinessProfile) => {
    const raw = updates[key];
    if (raw === undefined) return;
    const normalized = asString(raw);
    if (normalized) {
      (merged as Record<string, unknown>)[key] = normalized;
    } else {
      delete (merged as Record<string, unknown>)[key];
    }
  };

  assignOptionalString('category');
  assignOptionalString('revenue_tier');
  assignOptionalString('city');
  assignOptionalString('registration_status');
  assignOptionalString('business_name');
  assignOptionalString('business_description');

  if (updates.seeded_from_clinic !== undefined) {
    if (typeof updates.seeded_from_clinic === 'boolean') {
      merged.seeded_from_clinic = updates.seeded_from_clinic;
    } else {
      delete merged.seeded_from_clinic;
    }
  }

  if (updates.service_channels !== undefined) {
    const serviceChannels = mergeBoundedStringArrays(base?.service_channels, updates.service_channels, 20);
    if (serviceChannels && serviceChannels.length > 0) merged.service_channels = serviceChannels;
    else delete merged.service_channels;
  }

  if (updates.pain_points !== undefined) {
    const painPoints = mergeBoundedStringArrays(base?.pain_points, updates.pain_points, 3);
    if (painPoints && painPoints.length > 0) merged.pain_points = painPoints;
    else delete merged.pain_points;
  }

  if (updates.kyte_features_used !== undefined) {
    const features = mergeBoundedStringArrays(base?.kyte_features_used, updates.kyte_features_used, 5);
    if (features && features.length > 0) merged.kyte_features_used = features;
    else delete merged.kyte_features_used;
  }

  return Object.keys(merged).length > 0 ? merged : undefined;
}

export function mergeUserProfileMeta(
  base: UserProfileMeta | undefined,
  updates: UserProfileMeta | undefined
): UserProfileMeta | undefined {
  if (!base && !updates) return undefined;
  if (!updates) return base ? { ...base } : undefined;

  const merged: UserProfileMeta = { ...(base ?? {}) };

  if ('onboarding_acknowledged' in updates) {
    if (typeof updates.onboarding_acknowledged === 'boolean') {
      merged.onboarding_acknowledged = updates.onboarding_acknowledged;
    } else {
      delete merged.onboarding_acknowledged;
    }
  }

  if ('onboarding_acknowledged_at' in updates) {
    const normalized = asDate(updates.onboarding_acknowledged_at) ?? asIso(updates.onboarding_acknowledged_at);
    if (normalized) {
      merged.onboarding_acknowledged_at = normalized;
    } else {
      delete merged.onboarding_acknowledged_at;
    }
  }

  if ('last_memory_written_at' in updates) {
    const normalized = asDate(updates.last_memory_written_at) ?? asIso(updates.last_memory_written_at);
    if (normalized) {
      merged.last_memory_written_at = normalized;
    } else {
      delete merged.last_memory_written_at;
    }
  }

  return Object.keys(merged).length > 0 ? merged : undefined;
}

export function fromApiPreferences(pref: RemotePreferences): UserProfilePreferences | undefined {
  if (!pref) return undefined;

  const result: UserProfilePreferences = {};

  if (typeof pref.language === 'string' && pref.language.trim()) {
    result.language = pref.language;
  }

  const copy = (value: unknown, targetKey: keyof UserProfilePreferences) => {
    if (typeof value === 'string' && value.trim()) {
      (result as Record<string, unknown>)[targetKey] = value.trim();
    }
  };

  copy(pref.businessName, 'businessName');
  copy(pref.displayName, 'displayName');
  copy(pref.businessDescription, 'businessDescription');
  copy(pref.businessInsight || pref.business_insight, 'businessInsight');
  if (pref.userLocation && typeof pref.userLocation === 'object' && !Array.isArray(pref.userLocation)) {
    result.userLocation = pref.userLocation;
  }

  const business = fromApiBusiness(pref.business);
  if (business) {
    result.business = business;
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

export function fromApiProgress(remote: RemoteProgress): UserProfileProgress {
  const progress: UserProfileProgress = {};

  if (!remote || typeof remote !== 'object') {
    return progress;
  }

  const lastMessage = asDate(remote.last_message_at);
  if (lastMessage) progress.last_message_at = lastMessage;

  const lastProactive = asDate(remote.last_proactive_at);
  if (lastProactive) progress.last_proactive_at = lastProactive;

  if (typeof remote.proactive_opt_out === 'boolean') {
    progress.proactive_opt_out = remote.proactive_opt_out;
  }

  if (remote.onboarding_answers && typeof remote.onboarding_answers === 'object' && !Array.isArray(remote.onboarding_answers)) {
    progress.onboarding_answers = remote.onboarding_answers;
  }

  if (typeof remote.onboarding_step === 'string' && remote.onboarding_step.trim().length > 0) {
    progress.onboarding_step = remote.onboarding_step.trim();
  }

  if (typeof remote.onboarding_completed === 'boolean') {
    progress.onboarding_completed = remote.onboarding_completed;
  }

  const remoteVgf = remote.vgf;
  if (remoteVgf && typeof remoteVgf === 'object') {
    const level = remoteVgf.level;
    const isValidLevel = level === 0 || level === 1 || level === 2 || level === 3;
    if (isValidLevel) {
      const completedSteps = Array.isArray(remoteVgf.completed_steps)
        ? remoteVgf.completed_steps.filter((step: unknown): step is string => typeof step === 'string')
        : [];
      const lastUpdated =
        typeof remoteVgf.last_updated === 'string' && remoteVgf.last_updated.trim().length > 0
          ? remoteVgf.last_updated
          : new Date().toISOString();
      progress.vgf = {
        level,
        completed_steps: completedSteps,
        last_updated: lastUpdated,
      };
    }
  }

  return progress;
}

export function mergePreferences(
  base: UserProfilePreferences | undefined,
  updates: UserProfilePreferences | undefined
): UserProfilePreferences | undefined {
  if (!base && !updates) return undefined;

  const merged: UserProfilePreferences = { ...(base || {}) };

  if (!updates) {
    return Object.keys(merged).length > 0 ? merged : undefined;
  }

  for (const [key, value] of Object.entries(updates)) {
    if (key === 'business') {
      const mergedBusiness = mergeBusinessProfile(base?.business, updates.business);
      if (mergedBusiness) {
        merged.business = mergedBusiness;
      } else {
        delete merged.business;
      }
      continue;
    }

    if (value === undefined || value === null) {
      delete (merged as Record<string, unknown>)[key];
      continue;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) {
        delete (merged as Record<string, unknown>)[key];
        continue;
      }
      (merged as Record<string, unknown>)[key] = trimmed;
      continue;
    }
    (merged as Record<string, unknown>)[key] = value;
  }

  return Object.keys(merged).length > 0 ? merged : undefined;
}

export function mergeProgress(
  base: UserProfileProgress,
  updates: UserProfileProgress | undefined
): UserProfileProgress {
  const result: UserProfileProgress = { ...base };

  if (!updates) return result;

  if ('last_message_at' in updates) result.last_message_at = updates.last_message_at;
  if ('last_proactive_at' in updates) result.last_proactive_at = updates.last_proactive_at;
  if ('proactive_opt_out' in updates) result.proactive_opt_out = updates.proactive_opt_out;
  if ('onboarding_answers' in updates) result.onboarding_answers = updates.onboarding_answers;
  if ('onboarding_step' in updates) result.onboarding_step = updates.onboarding_step;
  if ('onboarding_completed' in updates) result.onboarding_completed = updates.onboarding_completed;
  if ('vgf' in updates) result.vgf = updates.vgf;

  return result;
}

export function mergeUserProfile(base: UserProfile, updates: Partial<UserProfile>): UserProfile {
  const preferencesProvided = updates.preferences !== undefined;
  const mergedPreferences = mergePreferences(base.preferences, updates.preferences);
  const progressBaseline: UserProfileProgress = base.progress ?? {};
  const mergedProgress = mergeProgress(progressBaseline, updates.progress);
  const mergedBusiness = mergeBusinessProfile(base.business, updates.business);
  const mergedMeta = mergeUserProfileMeta(base.meta, updates.meta);
  const mergedProfiling =
    updates.profiling !== undefined
      ? fromApiProfiling(updates.profiling)
      : base.profiling;
  const mergedSession = updates.session
    ? {
        ...base.session,
        ...updates.session,
        conversationState:
          updates.session.conversationState !== undefined
            ? updates.session.conversationState
            : base.session?.conversationState,
      }
    : base.session;
  const mergedSkills =
    updates.skills !== undefined
      ? updates.skills.map((skill) => cloneSkillDefinition(skill))
      : base.skills?.map((skill) => cloneSkillDefinition(skill));

  const sanitizeIdentity = (
    incoming: string | null | undefined,
    current: string | null | undefined,
    userId: string | null | undefined
  ): string | null | undefined => {
    if (incoming === undefined) {
      return current;
    }

    if (incoming === null) {
      return null;
    }

    if (typeof incoming !== 'string') {
      return current ?? undefined;
    }

    const trimmed = incoming.trim();
    if (!trimmed) {
      return current;
    }

    if (userId && trimmed === userId && current && current !== userId) {
      return current;
    }

    return trimmed;
  };

  const canonicalWid =
    typeof base.wid === 'string'
      ? base.wid
      : typeof updates.wid === 'string'
        ? updates.wid
        : base.wid ?? updates.wid;

  const mergedAid = sanitizeIdentity(updates.aid, base.aid, canonicalWid);
  const mergedUid = sanitizeIdentity(updates.uid, base.uid, canonicalWid);
  const merged: UserProfile = {
    ...base,
    ...updates,
    _id: base._id,
    aid: mergedAid === undefined ? undefined : mergedAid,
    uid: mergedUid === undefined ? undefined : mergedUid,
    wid: canonicalWid === undefined ? undefined : canonicalWid,
    preferences: mergedPreferences ?? (preferencesProvided ? {} : { ...(base.preferences ?? {}) }),
    profiling: mergedProfiling,
    business: mergedBusiness ?? mergedPreferences?.business ?? undefined,
    meta: mergedMeta,
    progress: mergedProgress,
    session: mergedSession,
    skills: mergedSkills,
  };

  return merged;
}

export function toApiPreferences(
  pref: UserProfilePreferences | undefined
): Record<string, unknown> | undefined {
  const result: Record<string, unknown> = {};
  const language = pref?.language;
  if (language) {
    result.language = language;
  }

  const assignIfString = (value: unknown, key: string) => {
    if (typeof value === 'string' && value.trim()) {
      result[key] = value.trim();
    }
  };

  assignIfString(pref?.businessName, 'businessName');
  assignIfString(pref?.displayName, 'displayName');
  assignIfString(pref?.businessDescription, 'businessDescription');
  assignIfString(pref?.businessInsight, 'business_insight');
  if (pref?.userLocation && typeof pref.userLocation === 'object' && !Array.isArray(pref.userLocation)) {
    result.userLocation = pref.userLocation;
  }
  const business = toApiBusiness(pref?.business);
  if (business) {
    result.business = business;
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

export function toApiBusiness(business: BusinessProfile | undefined): Record<string, unknown> | undefined {
  if (!business) return undefined;

  const result: Record<string, unknown> = {};
  const assignIfString = (value: unknown, key: string) => {
    if (typeof value === 'string' && value.trim()) {
      result[key] = value.trim();
    }
  };

  assignIfString(business.category, 'category');
  assignIfString(business.revenue_tier, 'revenue_tier');
  assignIfString(business.city, 'city');
  assignIfString(business.registration_status, 'registration_status');
  assignIfString(business.business_name, 'business_name');
  assignIfString(business.business_description, 'business_description');

  if (Array.isArray(business.service_channels)) {
    const channels = mergeBoundedStringArrays([], business.service_channels, 20);
    if (channels && channels.length > 0) {
      result.service_channels = channels;
    }
  }

  if (Array.isArray(business.pain_points)) {
    const painPoints = mergeBoundedStringArrays([], business.pain_points, 3);
    if (painPoints && painPoints.length > 0) {
      result.pain_points = painPoints;
    }
  }

  if (Array.isArray(business.kyte_features_used)) {
    const features = mergeBoundedStringArrays([], business.kyte_features_used, 5);
    if (features && features.length > 0) {
      result.kyte_features_used = features;
    }
  }

  if (typeof business.seeded_from_clinic === 'boolean') {
    result.seeded_from_clinic = business.seeded_from_clinic;
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

export function toApiMeta(meta: UserProfileMeta | undefined): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const result: Record<string, unknown> = {};

  if (typeof meta.onboarding_acknowledged === 'boolean') {
    result.onboarding_acknowledged = meta.onboarding_acknowledged;
  }

  const onboardingAcknowledgedAt = asIso(meta.onboarding_acknowledged_at);
  if (onboardingAcknowledgedAt) {
    result.onboarding_acknowledged_at = onboardingAcknowledgedAt;
  }

  const lastMemoryWrittenAt = asIso(meta.last_memory_written_at);
  if (lastMemoryWrittenAt) {
    result.last_memory_written_at = lastMemoryWrittenAt;
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

export function toApiProfiling(profiling: UserProfileProfiling | undefined): Record<string, unknown> | undefined {
  if (!profiling) return undefined;

  const answers = Array.isArray(profiling.answers)
    ? profiling.answers
      .map((answer) => {
        const stepId = asString(answer.stepId);
        const selectedOptions = Array.isArray(answer.selectedOptions)
          ? answer.selectedOptions
            .map((option) => {
              const id = asString(option.id);
              const label = asString(option.label);
              if (!id || !label) return null;
              return { id, label };
            })
            .filter((option): option is { id: string; label: string } => option !== null)
          : [];
        if (!stepId || selectedOptions.length === 0) return null;
        return { stepId, selectedOptions };
      })
      .filter((answer): answer is { stepId: string; selectedOptions: { id: string; label: string }[] } => answer !== null)
    : [];

  const result: Record<string, unknown> = {};
  if (answers.length > 0) {
    result.answers = answers;
  }
  if (typeof profiling.isICP === 'boolean') {
    result.isICP = profiling.isICP;
  }
  if (profiling.tier) {
    result.tier = profiling.tier;
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

export function toApiProgress(progress: UserProfileProgress | undefined): Record<string, unknown> | undefined {
  if (!progress) return undefined;

  const result: Record<string, unknown> = {};

  const lastMessage = asIso(progress.last_message_at);
  if (lastMessage) result.last_message_at = lastMessage;

  const lastProactive = asIso(progress.last_proactive_at);
  if (lastProactive) result.last_proactive_at = lastProactive;

  if (typeof progress.proactive_opt_out === 'boolean') {
    result.proactive_opt_out = progress.proactive_opt_out;
  }

  if (progress.onboarding_answers && typeof progress.onboarding_answers === 'object' && !Array.isArray(progress.onboarding_answers)) {
    result.onboarding_answers = progress.onboarding_answers;
  }

  if (typeof progress.onboarding_step === 'string' && progress.onboarding_step.trim().length > 0) {
    result.onboarding_step = progress.onboarding_step.trim();
  }

  if (typeof progress.onboarding_completed === 'boolean') {
    result.onboarding_completed = progress.onboarding_completed;
  }

  const vgf = progress.vgf;
  const vgfLevel = vgf?.level;
  const hasValidLevel = vgfLevel === 0 || vgfLevel === 1 || vgfLevel === 2 || vgfLevel === 3;
  if (hasValidLevel) {
    const normalizedVgf: VgfProgress = {
      level: vgfLevel,
      completed_steps: Array.from(
        new Set(
          Array.isArray(vgf?.completed_steps)
            ? vgf.completed_steps.filter((step) => typeof step === 'string' && step.trim().length > 0)
            : []
        )
      ),
      last_updated:
        typeof vgf?.last_updated === 'string' && vgf.last_updated.trim().length > 0
          ? vgf.last_updated
          : new Date().toISOString(),
    };
    result.vgf = normalizedVgf;
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

export function toApiSkills(skills: SkillDefinition[] | undefined): SkillDefinition[] | undefined {
  if (!Array.isArray(skills)) return undefined;
  if (skills.length === 0) return [];
  return skills.map((skill) => cloneSkillDefinition(skill));
}

export function remoteToUserProfile(
  userId: string,
  ident: { aid: string; uid: string; wid: string },
  remoteInput: unknown
): UserProfile {
  const remote = parseRemoteUserProfile(remoteInput ?? {});

  const preferences = fromApiPreferences(remote?.preferences);
  const progress = fromApiProgress(remote?.progress);
  const businessFromPreferences = fromApiBusiness(remote?.preferences?.business);
  const business = mergeBusinessProfile(
    businessFromPreferences,
    fromApiBusiness(remote?.business)
  );
  const meta = fromApiMeta(remote?.meta);
  const subscription = fromApiSubscription(remote?.subscription);
  const profiling = fromApiProfiling(remote?.profiling);
  const skills = fromApiSkills(remote?.skills);
  const updatedAt = asDate(remote?.updatedAt) ?? new Date();
  const creationDate = asDate(remote?.creationDate ?? remote?.dateCreation) ?? updatedAt;
  const kyteUser = typeof remote?.kyte_user === 'boolean' ? remote.kyte_user : false;

  const profile: UserProfile = {
    _id: remote?._id ?? userId,
    aid: remote?.aid ?? ident.aid,
    uid: remote?.uid ?? ident.uid,
    wid: remote?.wid ?? ident.wid,
    active: typeof remote?.active === 'boolean' ? remote.active : true,
    kyte_user: kyteUser,
    identities: Array.isArray(remote?.identities) ? remote.identities : undefined,
    creationDate,
    updatedAt,
    preferences: preferences ?? {},
    profiling,
    business,
    meta,
    subscription,
    progress: progress ?? {},
    skills,
  };

  if (remote?.session && typeof remote.session === 'object') {
    const remoteSession = remote.session as Record<string, unknown>;
    const remoteSessionId = typeof remoteSession.sessionId === 'string' ? remoteSession.sessionId.trim() : '';
    if (remoteSessionId) {
      profile.session = {
        sessionId: remoteSessionId,
        userId: typeof remoteSession.userId === 'string' && remoteSession.userId.trim()
          ? remoteSession.userId.trim()
          : userId,
        lastTraceId: typeof remoteSession.lastTraceId === 'string' ? remoteSession.lastTraceId : undefined,
        lastRunId: typeof remoteSession.lastRunId === 'string' ? remoteSession.lastRunId : undefined,
        lastResponseId:
          typeof remoteSession.lastResponseId === 'string' ? remoteSession.lastResponseId : undefined,
        lastMessageAt: asDate(remoteSession.lastMessageAt),
        conversationState: fromApiConversationState(remoteSession.conversationState),
      };
    }
  }

  return profile;
}

export function toE164(id: string | null | undefined): string | undefined {
  const s = (id || '').trim();
  if (!s) return undefined;
  return s.startsWith('+') ? s : `+${s}`;
}
