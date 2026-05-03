import type { SkillDefinition } from './Skill.js';

export const CONVERSATION_ACTIVE_WORKFLOWS = [
  'none',
  'kyte_connect',
  'post_connect',
  'onboarding',
] as const;
export type ConversationActiveWorkflow = (typeof CONVERSATION_ACTIVE_WORKFLOWS)[number];

export const CONVERSATION_AWAITING_FIELDS = ['none', 'email'] as const;
export type ConversationAwaitingField = (typeof CONVERSATION_AWAITING_FIELDS)[number];

const KNOWN_POST_CONNECT_FEATURES = new Set(['inventory_control', 'online_payment']);

export const SUBSCRIPTION_PLANS = ['free', 'pro', 'grow', 'prime'] as const;
export type SubscriptionPlan = (typeof SUBSCRIPTION_PLANS)[number];

export const SUBSCRIPTION_STATUSES = [
  'trial',
  'paid',
  'free',
  'churn',
  'expired',
  'tolerance',
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const SUBSCRIPTION_RECURRENCES = ['monthly', 'yearly'] as const;
export type SubscriptionRecurrence = (typeof SUBSCRIPTION_RECURRENCES)[number];

const SUBSCRIPTION_PLAN_SET = new Set<string>(SUBSCRIPTION_PLANS);
const SUBSCRIPTION_STATUS_SET = new Set<string>(SUBSCRIPTION_STATUSES);
const SUBSCRIPTION_RECURRENCE_SET = new Set<string>(SUBSCRIPTION_RECURRENCES);
const SUBSCRIPTION_PLAN_ALIASES: Record<string, SubscriptionPlan> = {
  complete: 'prime',
};
const SUBSCRIPTION_STATUS_ALIASES: Record<string, SubscriptionStatus> = {
  active: 'paid',
};

export interface UserProfilePreferences {
  language?: string;
  businessName?: string;
  displayName?: string;
  businessDescription?: string;
  businessInsight?: string;
  userLocation?: Record<string, unknown>;
  business?: BusinessProfile;
}

export interface SubscriptionInfo {
  plan: SubscriptionPlan;
  status: SubscriptionStatus;
  buyDate?: string;
  endDate?: string;
  toleranceDate?: string;
  recurrence?: SubscriptionRecurrence;
}

export interface VgfProgress {
  level: 0 | 1 | 2 | 3;
  completed_steps: string[];
  last_updated: string;
}

export interface UserProfileProgress {
  last_message_at?: Date;
  last_proactive_at?: Date;
  proactive_opt_out?: boolean;
  onboarding_answers?: Record<string, unknown>;
  onboarding_step?: string;
  onboarding_completed?: boolean;
  vgf?: VgfProgress;
}

export interface ProfilingOption {
  id: string;
  label: string;
}

export interface ProfilingAnswer {
  stepId: string;
  selectedOptions: ProfilingOption[];
}

export interface UserProfileProfiling {
  answers: ProfilingAnswer[];
  isICP?: boolean;
  tier?: 'prime' | 'grow' | 'pro';
}

export interface BusinessProfile {
  category?: string;
  service_channels?: string[];
  revenue_tier?: string;
  city?: string;
  registration_status?: string;
  pain_points?: string[];
  kyte_features_used?: string[];
  business_name?: string;
  business_description?: string;
  seeded_from_clinic?: boolean;
}

export interface UserProfileMeta {
  onboarding_acknowledged?: boolean;
  onboarding_acknowledged_at?: Date | string;
  last_memory_written_at?: Date | string;
  greeted_at?: Date | string;
}

export interface ConversationStateLastToolOutcome {
  tool: string;
  status: 'success' | 'error';
  summary: string;
  at: string;
}

export const POST_CONNECT_CONNECTION_KINDS = ['new_user', 'existing_user', 'login_completed'] as const;
export type PostConnectConnectionKind = (typeof POST_CONNECT_CONNECTION_KINDS)[number];

export interface ConversationState {
  activeWorkflow: ConversationActiveWorkflow;
  pendingUserIntent: string | null;
  awaitingField: ConversationAwaitingField;
  postConnectFeature: string | null;
  postConnectConnectionKind?: PostConnectConnectionKind;
  lastToolOutcome: ConversationStateLastToolOutcome | null;
}

export const DEFAULT_CONVERSATION_STATE: ConversationState = {
  activeWorkflow: 'none',
  pendingUserIntent: null,
  awaitingField: 'none',
  postConnectFeature: null,
  lastToolOutcome: null,
};

export function createConversationState(
  overrides: Partial<ConversationState> = {}
): ConversationState {
  return {
    ...DEFAULT_CONVERSATION_STATE,
    ...overrides,
    lastToolOutcome: overrides.lastToolOutcome ?? DEFAULT_CONVERSATION_STATE.lastToolOutcome,
  };
}

export function normalizePostConnectFeatureKey(
  featureKey: string | null | undefined,
  fallback: string | null
): string | null {
  return typeof featureKey === 'string' && KNOWN_POST_CONNECT_FEATURES.has(featureKey)
    ? featureKey
    : fallback;
}

export function isSubscriptionPlan(value: string | null | undefined): value is SubscriptionPlan {
  return typeof value === 'string' && SUBSCRIPTION_PLAN_SET.has(value);
}

export function isSubscriptionStatus(value: string | null | undefined): value is SubscriptionStatus {
  return typeof value === 'string' && SUBSCRIPTION_STATUS_SET.has(value);
}

export function isSubscriptionRecurrence(
  value: string | null | undefined
): value is SubscriptionRecurrence {
  return typeof value === 'string' && SUBSCRIPTION_RECURRENCE_SET.has(value);
}

/** Returns true for users eligible for premium AI features (prime plan or trial status). */
export function isPremiumEligible(
  plan: string | null | undefined,
  status: string | null | undefined
): boolean {
  return plan === 'prime' || status === 'trial';
}

export function normalizeSubscriptionPlan(
  value: string | null | undefined
): SubscriptionPlan | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (isSubscriptionPlan(trimmed)) return trimmed;
  return SUBSCRIPTION_PLAN_ALIASES[trimmed] ?? null;
}

export function normalizeSubscriptionStatus(
  value: string | null | undefined
): SubscriptionStatus | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (isSubscriptionStatus(trimmed)) return trimmed;
  return SUBSCRIPTION_STATUS_ALIASES[trimmed] ?? null;
}

export interface UserProfile {
  _id: string;
  aid?: string | null;
  uid?: string | null;
  wid?: string | null;
  active: boolean;
  kyte_user: boolean;
  identities?: string[];
  subscription?: SubscriptionInfo;
  creationDate: Date;
  updatedAt: Date;
  preferences?: UserProfilePreferences;
  profiling?: UserProfileProfiling;
  business?: BusinessProfile;
  meta?: UserProfileMeta;
  session?: {
    sessionId: string;
    userId: string;
    lastTraceId?: string;
    lastRunId?: string;
    lastMessageAt?: Date;
    lastResponseId?: string;
    conversationState?: ConversationState;
  };
  progress?: UserProfileProgress;
  skills?: SkillDefinition[];
}
