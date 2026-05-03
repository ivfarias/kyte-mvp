import type { SkillDefinition } from '../../shared/types/Skill.js';
import type { AppRunContext } from '../../shared/types/AppRunContext.js';
import { matchTriggers, normalizeMatchingText } from '../../shared/utils/text.js';
import { hasHeartbeatReminderIntent } from '../../shared/utils/heartbeatReminderIntent.js';
import { KAI_CAPABILITY_LISTING_SKILL_ID } from '../../tools/skills/constants.js';
import { hasExplicitResearchRequest } from '../../tools/portfolio/runtimeBundles.js';
import { getBuiltinSkills } from '../skills/BuiltinSkillRegistry.js';
import { hasOperatorSkillAuthoringIntent } from '../skills/builtin/operator/index.js';
import type { HeartbeatContractInput } from '../contracts/heartbeat.contract.js';
import type { TurnAnalysis, TurnPrimaryIntent } from './types.js';
import { classifyIntent, type SemanticIntent } from './SemanticIntentClassifier.js';

function shouldRunSemanticArbitration(input: { deterministicResult: TurnAnalysis }): boolean {
  return input.deterministicResult.primaryIntent === 'general';
}

function resolveBuiltinTextCandidates(normalizedMessage: string): {
  builtinTextCandidateIds: string[];
  specialistSkillCandidateIds: string[];
  capabilityListRequest: boolean;
} {
  const builtinTextCandidateIds = getBuiltinSkills()
    .filter((skill) => matchTriggers(skill.textTriggers, normalizedMessage).count > 0)
    .map((skill) => skill.id);

  const specialistSkillCandidateIds = builtinTextCandidateIds.filter((id) => id.startsWith('expertise_'));

  return {
    builtinTextCandidateIds,
    specialistSkillCandidateIds,
    capabilityListRequest: builtinTextCandidateIds.includes(KAI_CAPABILITY_LISTING_SKILL_ID),
  };
}

function resolveUserSkillCandidates(
  normalizedMessage: string,
  skills: readonly SkillDefinition[]
): string[] {
  return skills
    .filter((skill) => {
      if (skill.status !== 'published') return false;
      const triggers = [...(skill.triggers.keywords ?? []), ...(skill.triggers.intents ?? [])];
      return matchTriggers(triggers, normalizedMessage).count > 0;
    })
    .map((skill) => skill.id);
}

function resolvePrimaryIntent(input: {
  capabilityListRequest: boolean;
  operatorSkillManagementRequest: boolean;
  heartbeatInvocation: boolean;
  heartbeatReminderRequest: boolean;
  researchRequest: boolean;
  specialistSkillCandidateIds: string[];
}): TurnPrimaryIntent {
  if (input.capabilityListRequest) return 'capability_listing';
  if (input.operatorSkillManagementRequest) return 'operator_skill_management';
  if (input.heartbeatInvocation) return 'heartbeat_invocation';
  if (input.heartbeatReminderRequest) return 'heartbeat_management';
  if (input.researchRequest) return 'research';
  if (input.specialistSkillCandidateIds.length > 0) return 'specialist';
  return 'general';
}

function applySemanticOverride(input: {
  analysis: TurnAnalysis;
  semantic: SemanticIntent;
}): TurnAnalysis {
  const semanticSpecialistId = input.semantic.specialistSkillId;
  const specialistSkillCandidateIds = Array.from(
    new Set([
      ...input.analysis.specialistSkillCandidateIds,
      ...(semanticSpecialistId ? [semanticSpecialistId] : []),
    ])
  );
  const semanticArbitration = {
    relationship: input.semantic.relationship,
    specialistSkillId: input.semantic.specialistSkillId,
  };

  switch (input.semantic.primaryDomain) {
    case 'skill_management':
      return {
        ...input.analysis,
        primaryIntent: 'operator_skill_management',
        operatorSkillManagementRequest: true,
        semanticArbitration,
      };
    case 'capability_query':
      return {
        ...input.analysis,
        primaryIntent: 'capability_listing',
        capabilityListRequest: true,
        builtinTextCandidateIds: Array.from(
          new Set([...input.analysis.builtinTextCandidateIds, KAI_CAPABILITY_LISTING_SKILL_ID])
        ),
        semanticArbitration,
      };
    case 'specialist':
      return {
        ...input.analysis,
        primaryIntent: 'specialist',
        builtinTextCandidateIds: Array.from(
          new Set([...input.analysis.builtinTextCandidateIds, ...specialistSkillCandidateIds])
        ),
        specialistSkillCandidateIds,
        semanticArbitration,
      };
    case 'general':
    default:
      return {
        ...input.analysis,
        semanticArbitration,
      };
  }
}

export async function analyzeTurn(input: {
  message: string;
  runContext: AppRunContext;
  userSkills: readonly SkillDefinition[];
  operatorSkillManagement: boolean;
  cachedPendingUserIntent: string | null;
  heartbeatContext: HeartbeatContractInput | null;
  recentContext?: string;
}): Promise<TurnAnalysis> {
  const latestUserMessage = input.message;
  const normalizedMessage = normalizeMatchingText(latestUserMessage);
  const locale =
    input.runContext.preferences?.language?.trim() ||
    input.runContext.languagePreference?.trim() ||
    'pt-BR';
  const heartbeatInvocation = input.heartbeatContext !== null;
  const heartbeatReminderRequest = hasHeartbeatReminderIntent(latestUserMessage);
  const operatorSkillManagementRequest = hasOperatorSkillAuthoringIntent(latestUserMessage);
  const researchRequest = hasExplicitResearchRequest(latestUserMessage);

  const {
    builtinTextCandidateIds,
    specialistSkillCandidateIds,
    capabilityListRequest,
  } = resolveBuiltinTextCandidates(normalizedMessage);

  const userSkillCandidateIds = resolveUserSkillCandidates(normalizedMessage, input.userSkills);

  const deterministicResult: TurnAnalysis = {
    locale,
    latestUserMessage,
    normalizedMessage,
    primaryIntent: resolvePrimaryIntent({
      capabilityListRequest,
      operatorSkillManagementRequest,
      heartbeatInvocation,
      heartbeatReminderRequest,
      researchRequest,
      specialistSkillCandidateIds,
    }),
    capabilityListRequest,
    operatorSkillManagementRequest,
    researchRequest,
    heartbeatInvocation,
    heartbeatReminderRequest,
    heartbeatContext: input.heartbeatContext,
    builtinTextCandidateIds,
    specialistSkillCandidateIds,
    userSkillCandidateIds,
    mixedIntent: {
      crossDomainSpecialist: false,
    },
    semanticArbitration: null,
  };

  if (!shouldRunSemanticArbitration({ deterministicResult })) {
    return deterministicResult;
  }

  const semantic = await classifyIntent({
    message: latestUserMessage,
    recentContext: input.recentContext ?? '',
    locale,
  });

  if (semantic.confidence < 0.6) {
    return deterministicResult;
  }

  if (
    semantic.primaryDomain === 'general' &&
    semantic.relationship !== 'mixed_goal'
  ) {
    return deterministicResult;
  }

  return applySemanticOverride({
    analysis: deterministicResult,
    semantic,
  });
}
