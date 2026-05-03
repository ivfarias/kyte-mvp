import { z } from 'zod';
import { UserError } from '@openai/agents';
import { WidSchema } from './identity/schemas.js';
import type { IdentityContext } from './identity/Identity.js';
import type { UserProfile } from './UserProfile.js';
import { SUBSCRIPTION_PLANS, SUBSCRIPTION_STATUSES, isPremiumEligible } from './UserProfile.js';
import { asString } from '../utils/stringHelpers.js';

export interface FeatureFlags {
  [key: string]: boolean | string | number | undefined;
}

export interface LoggerLike {
  debug?: (message: string, context?: Record<string, unknown>) => void;
  info?: (message: string, context?: Record<string, unknown>) => void;
  warn?: (message: string, context?: Record<string, unknown>) => void;
  error?: (message: string, error?: Error, context?: Record<string, unknown>) => void;
}

export interface ProductsService {
  [method: string]: unknown;
}

export interface CartService {
  [method: string]: unknown;
}

export interface UserProfileServiceContext {
  getUserProfile?(...args: unknown[]): Promise<UserProfile | null>;
  updateUserProfile?(...args: unknown[]): Promise<UserProfile>;
  ensureSessionId?(...args: unknown[]): Promise<string>;
  ensureSessionContext?(...args: unknown[]): Promise<unknown>;
  loadConversationThread?(...args: unknown[]): Promise<unknown>;
  saveConversationThread?(...args: unknown[]): Promise<void>;
}

export interface CacheServiceContext {
  get?<T>(key: string): T | undefined;
  set?<T>(key: string, value: T, ttl?: number): void;
  acquireLock?(key: string, ttlMs: number): string | null;
  releaseLock?(key: string, token: string): void;
  has?(key: string): boolean;
  delete?(key: string): void;
  clear?(): void;
  getUserProfile?(userId: string): unknown;
  setUserProfile?(userId: string, profile: unknown, ttl?: number): void;
  invalidateUserProfile?(userId: string): void;
  getConversationThread?(userId: string, sessionId: string | null): unknown;
  setConversationThread?(userId: string, sessionId: string | null, thread: unknown, ttl?: number): void;
  isProcessed?(messageId: string): boolean;
  markProcessed?(messageId: string, ttlMs?: number): void;
}

export type StoreData = Record<string, unknown> | string;
export type StorefrontSummary = Record<string, unknown> | string;
export const SKILL_MANAGEMENT_DEV_MODE_FLAG = 'skillManagementDevMode';
const FeatureFlagValueSchema = z.union([
  z.boolean(),
  z.string(),
  z.number(),
  z.undefined(),
]);
const SkillManagementFlagsSchema = z
  .object({
    canManageSkills: z.boolean().optional(),
  })
  .catchall(FeatureFlagValueSchema);
const SkillManagementMetadataSchema = z
  .object({
    canManageSkills: z.boolean().optional(),
  })
  .catchall(z.unknown());

export const AppRunContextSchema = z
  .object({
    userId: z
      .union([z.string(), z.number()])
      .transform((v) => String(v).trim())
      .pipe(z.string().min(1)),
    sessionId: z
      .union([z.string(), z.number()])
      .transform((v) => String(v).trim())
      .optional(),
    wid: WidSchema.optional(),
    userProfile: z.custom<UserProfile | null>((v) => v === null || (typeof v === 'object' && v !== null)).optional().nullable(),
    userProfileService: z.custom<UserProfileServiceContext>((v) => typeof v === 'object' && v !== null).optional(),
    productsService: z.custom<ProductsService>((v) => typeof v === 'object' && v !== null).optional(),
    cartService: z.custom<CartService>((v) => typeof v === 'object' && v !== null).optional(),
    storeData: z.custom<StoreData>((v) => typeof v === 'string' || (typeof v === 'object' && v !== null)).optional(),
    storefrontSummary: z.custom<StorefrontSummary>((v) => typeof v === 'string' || (typeof v === 'object' && v !== null)).optional(),
    requestId: z.string().optional(),
    cache: z.custom<CacheServiceContext>((v) => typeof v === 'object' && v !== null).optional(),
    session: z.custom<{ userId?: string; [k: string]: unknown } | null>((v) => v === null || (typeof v === 'object' && v !== null)).optional().nullable(),
    latestUserMessage: z.string().optional(),
    conversationHistory: z.array(z.unknown()).optional(),
    preferences: z
      .object({
        language: z.string().trim().min(1).optional(),
      })
      .catchall(z.unknown())
      .optional(),
    flags: SkillManagementFlagsSchema.optional(),
    metadata: SkillManagementMetadataSchema.nullable().optional(),
    /**
     * Canonical plan value - normalized at HTTP handler boundary (Phase 3).
     * Only canonical plans accepted: free | pro | grow | prime
     * Wire aliases like "complete" -> "prime" are normalized before reaching AppRunContext.
     */
    requestPlan: z.enum(SUBSCRIPTION_PLANS).optional(),
    /**
     * Canonical status value - normalized at HTTP handler boundary (Phase 3).
     * Only canonical statuses accepted: trial | paid | free | churn | expired | tolerance
     * Wire aliases like "active" -> "paid" are normalized before reaching AppRunContext.
     */
    requestPlanStatus: z.enum(SUBSCRIPTION_STATUSES).optional(),
  })
  .strict();

export type AppRunContext = z.infer<typeof AppRunContextSchema> & {
  userProfile?: UserProfile | null;
  userProfileService?: UserProfileServiceContext;
  productsService?: ProductsService;
  cartService?: CartService;
  storeData?: StoreData;
  storefrontSummary?: StorefrontSummary;
  cache?: CacheServiceContext;
  timestamp?: number;
  session?: { userId?: string; [k: string]: unknown } | null;
  metadata?: Record<string, unknown> | null;
  flags?: FeatureFlags;
  logger?: LoggerLike;
  languagePreference?: string;
  latestUserMessage?: string;
  onboardingAnswers?: Record<string, unknown> | null;
  recentInsights?: string[];
  /** Canonical plan values only - normalized at boundary */
  requestPlan?: 'free' | 'pro' | 'grow' | 'prime';
  /** Canonical status values only - normalized at boundary */
  requestPlanStatus?: 'trial' | 'paid' | 'free' | 'churn' | 'expired' | 'tolerance';
} & IdentityContext;

export type MutableRunContext = AppRunContext & Record<string, unknown>;

type RunContextEnvelope = {
  context?: unknown;
};

export function createToolContextEnvelope(context: unknown): { runContext: RunContextEnvelope; context: unknown } {
  return {
    runContext: { context },
    context,
  };
}

function unwrapContext(input: unknown): unknown {
  if (typeof input !== 'object' || input === null) return input;
  if (!('context' in input)) return input;
  return (input as RunContextEnvelope).context ?? input;
}

export function getToolCtx(runContext: unknown): AppRunContext {
  // Handle double-nesting: invoke() wraps context, so we might have { context: { context: actualContext } }.
  const direct = unwrapContext(runContext);
  const nested = unwrapContext(direct);
  return (nested ?? direct) as AppRunContext;
}

function hasBooleanFlag(record: unknown, key: string): boolean {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return false;
  }
  return (record as Record<string, unknown>)[key] === true;
}

export function hasSkillManagementAccess(input: unknown): boolean {
  const ctx = getToolCtx(input);
  const plan = ctx?.requestPlan ?? ctx?.userProfile?.subscription?.plan;
  const status = ctx?.requestPlanStatus ?? ctx?.userProfile?.subscription?.status;
  return (
    isPremiumEligible(plan, status) ||
    hasBooleanFlag(ctx?.flags, 'canManageSkills') ||
    hasBooleanFlag(ctx?.metadata, 'canManageSkills') ||
    hasBooleanFlag(ctx?.flags, SKILL_MANAGEMENT_DEV_MODE_FLAG) ||
    hasBooleanFlag(ctx?.metadata, SKILL_MANAGEMENT_DEV_MODE_FLAG)
  );
}

function getTrimmedIdentityValue(
  ctx: AppRunContext
): string | undefined {
  return asString(ctx?.wid);
}

function requireIdentityValue(
  input: unknown,
  errorMessage: string
): string {
  const ctx = getToolCtx(input);
  const value = getTrimmedIdentityValue(ctx);
  if (!value) throw new UserError(errorMessage);
  return value;
}

export function requireUserId(input: unknown): string {
  const ctx = getToolCtx(input);
  const raw = ctx?.userId;
  const val = typeof raw === 'number' ? String(raw).trim() : asString(raw) ?? '';
  if (!val) throw new UserError('userId is required in context');
  return val;
}

export function requireWid(input: unknown): string {
  return requireIdentityValue(input, 'WhatsApp ID (wid) is required in context');
}


export function getWid(input: unknown): string | undefined {
  return getTrimmedIdentityValue(getToolCtx(input));
}

