import { DEFAULT_AGENT_TYPE } from '../constants/agent.js';
import type { AppRunContext } from '../types/AppRunContext.js';
import type { UserProfile } from '../types/UserProfile.js';

export interface AgentIdentifiers {
  aid: string;
  uid: string;
  wid: string;
}

export type IsoLike = string | Date | null | undefined;

/**
 * Builds agent identifiers from RunContext, profile, or userId fallback.
 * 
 * Priority:
 * 1. RunContext (preferred - constitution compliant)
 * 2. Profile data (if available)
 * 3. userId as fallback for all three (legacy compatibility)
 * 
 * @param userId - User ID (required for fallback)
 * @param context - Optional RunContext with wid/aid/uid
 * @param profile - Optional UserProfile with wid/aid/uid
 * @param overrides - Optional partial overrides
 */
export function buildAgentIdentifiers(
  userId: string,
  options?: {
    context?: AppRunContext;
    profile?: UserProfile | null;
    overrides?: Partial<AgentIdentifiers>;
  }
): AgentIdentifiers {
  const { context, profile, overrides } = options ?? {};
  
  if (context) {
    return {
      aid: overrides?.aid ?? context.aid ?? userId,
      uid: overrides?.uid ?? context.uid ?? userId,
      wid: overrides?.wid ?? context.wid ?? userId,
    };
  }
  
  if (profile) {
    return {
      aid: overrides?.aid ?? profile.aid ?? userId,
      uid: overrides?.uid ?? profile.uid ?? userId,
      wid: overrides?.wid ?? profile.wid ?? userId,
    };
  }
  
  return {
    aid: overrides?.aid ?? userId,
    uid: overrides?.uid ?? userId,
    wid: overrides?.wid ?? userId,
  };
}

export function buildLegacyGuestIdentifiers(userId: string): AgentIdentifiers {
  return {
    aid: userId,
    uid: userId,
    wid: userId,
  };
}

export function isLegacyGuestIdentity(
  identity:
    | Partial<AgentIdentifiers>
    | Pick<UserProfile, 'aid' | 'uid' | 'wid'>
    | null
    | undefined,
  expectedWid?: string
): boolean {
  const aid = typeof identity?.aid === 'string' ? identity.aid.trim() : '';
  const uid = typeof identity?.uid === 'string' ? identity.uid.trim() : '';
  const wid = typeof identity?.wid === 'string' ? identity.wid.trim() : '';
  const matchesExpectedWid = expectedWid === undefined || wid === expectedWid.trim();

  return aid.length > 0 && aid === uid && uid === wid && matchesExpectedWid;
}

export function standardAgentType(agentType?: string | null): string {
  if (!agentType) return DEFAULT_AGENT_TYPE;
  const trimmed = agentType.trim();
  return trimmed.length > 0 ? trimmed : DEFAULT_AGENT_TYPE;
}

export function isoNow(): string {
  return new Date().toISOString();
}

export function ensureIsoTimestamp(value?: IsoLike): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      const parsed = new Date(trimmed);
      if (!Number.isNaN(parsed.valueOf())) {
        return parsed.toISOString();
      }
    }
  }
  return isoNow();
}

export function resolveCreationAndUpdateDates(input?: { creationDate?: IsoLike; updatedAt?: IsoLike }): { creationDate: string; updatedAt: string } {
  const creationDate = ensureIsoTimestamp(input?.creationDate);
  const updatedAt = input?.updatedAt ? ensureIsoTimestamp(input.updatedAt) : creationDate;
  return { creationDate, updatedAt };
}

export function normalizeToolCallId(toolCallId?: string | null): string | null {
  if (typeof toolCallId !== 'string') {
    return null;
  }
  const trimmed = toolCallId.trim();
  return trimmed.length > 0 ? trimmed : null;
}

