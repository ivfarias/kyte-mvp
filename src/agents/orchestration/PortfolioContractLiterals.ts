const LTM_MAX_ENTRIES = 10;

import type { LTMEntry } from '../../infrastructure/external/clients/memory/MemoryApiClient.js';
import type {
  ConversationState,
  ConversationStateLastToolOutcome,
  UserProfile,
} from '../../shared/types/UserProfile.js';
import { buildOnboardingStatus } from '../../shared/utils/ClinicProfileMapper.js';

function buildMemoryToolOutcome(
  outcome: ConversationStateLastToolOutcome | null | undefined
): Omit<ConversationStateLastToolOutcome, 'at'> | null {
  if (!outcome) return null;

  return {
    tool: outcome.tool,
    status: outcome.status,
    summary: outcome.summary,
  };
}

function buildMemoryConversationState(
  state: ConversationState | null | undefined
): Omit<ConversationState, 'lastToolOutcome'> & {
  lastToolOutcome: Omit<ConversationStateLastToolOutcome, 'at'> | null;
} | null {
  if (!state) return null;

  return {
    activeWorkflow: state.activeWorkflow,
    pendingUserIntent: state.pendingUserIntent,
    awaitingField: state.awaitingField,
    postConnectFeature: state.postConnectFeature,
    lastToolOutcome: buildMemoryToolOutcome(state.lastToolOutcome),
  };
}

export function buildMemoryLiteral(profile: UserProfile | null): string {
  const onboardingStatus = buildOnboardingStatus(profile);
  return JSON.stringify({
    preferences: profile?.preferences ?? {},
    progress: profile?.progress ?? {},
    meta: profile?.meta ?? {},
    session: {
      conversationState: buildMemoryConversationState(profile?.session?.conversationState),
    },
    business: profile?.business ?? {},
    profiling: profile?.profiling ?? {},
    onboarding_answers: onboardingStatus.answers,
    onboarding_status: {
      missing_required: onboardingStatus.missingRequired,
      completed: onboardingStatus.completed,
    },
  });
}

export function buildLtmLiteral(entries: LTMEntry[]): string {
  if (!Array.isArray(entries) || entries.length === 0) return '';
  return entries
    .slice(0, LTM_MAX_ENTRIES)
    .map((entry) => {
      const textChunk = typeof entry.textChunk === 'string' ? entry.textChunk.trim() : '';
      if (!textChunk) return '';
      const stamp = entry.updatedAt ?? entry.creationDate ?? entry.timestamp ?? '';
      return stamp ? `[${stamp}] ${textChunk}` : textChunk;
    })
    .filter((entry) => entry.length > 0)
    .join('\n');
}
