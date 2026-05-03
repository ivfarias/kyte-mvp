import type { SkillDefinition } from '../../shared/types/Skill.js';
import { cloneSkillDefinition } from '../../shared/types/Skill.js';
import type { UserProfile } from '../../shared/types/UserProfile.js';
import { getBuiltinSkills } from '../skills/BuiltinSkillRegistry.js';
import {
  hasRuntimeConditions,
  matchesRuntimeConditions,
  userSkillToResolved,
} from '../skills/builtinSkillMatching.js';
import type {
  BuiltinSkillConditions,
  ResolvedBuiltinSkill,
  ResolvedSkill,
} from '../skills/types.js';
import type { PromptSource, RuntimeSelection, TurnAnalysis } from './types.js';
import { PORTFOLIO_TOOL_NAMES_BY_BUNDLE, type PortfolioToolBundle } from '../../tools/portfolio/constants.js';
import { hasSideEffectCapableToolExposure, isStrictToolProofTurn } from './ToolProofPolicy.js';

function serializeConditions(conditions: BuiltinSkillConditions): string {
  const parts: string[] = [];
  if (conditions.requiresHeartbeatInvocation !== undefined) {
    parts.push(`requiresHeartbeat=${conditions.requiresHeartbeatInvocation}`);
  }
  if (conditions.heartbeatActionTypes?.length) {
    parts.push(`heartbeatActionTypes=${conditions.heartbeatActionTypes.join(',')}`);
  }
  if (conditions.requiresOperatorSkillManagement !== undefined) {
    parts.push(`operatorSkillMgmt=${conditions.requiresOperatorSkillManagement}`);
  }
  return parts.join(' ');
}

function resolveBuiltinSkillsFromAnalysis(input: {
  analysis: TurnAnalysis;
  operatorSkillManagement: boolean;
}): ResolvedBuiltinSkill[] {
  const textCandidateIds = new Set(input.analysis.builtinTextCandidateIds);

  // Use indexed sort to avoid transient __runtimeWeight/__textWeight tagging
  return getBuiltinSkills()
    .flatMap((skill): { skill: ResolvedBuiltinSkill; runtimeWeight: number; textWeight: number }[] => {
      const textMatch = textCandidateIds.has(skill.id);

      if (hasRuntimeConditions(skill.when)) {
        // Only evaluate runtime match when skill actually has runtime conditions
        const runtimeMatch = matchesRuntimeConditions(skill, input.analysis, input.operatorSkillManagement);
        if (!runtimeMatch) return [];

        return [{
          skill: {
            ...skill,
            matchSources: [
              'runtime' as const,
              ...(textMatch ? ['text' as const] : []),
            ],
            activationConditions: skill.when ? serializeConditions(skill.when) : undefined,
            triggerSemantics: skill.textTriggers?.length
              ? skill.textTriggers.join(' | ')
              : undefined,
          },
          runtimeWeight: 1,
          textWeight: textMatch ? 1 : 0,
        }];
      }

      if (!textMatch) return [];

      return [{
        skill: {
          ...skill,
          matchSources: ['text' as const],
          activationConditions: undefined,
          triggerSemantics: skill.textTriggers?.length
            ? skill.textTriggers.join(' | ')
            : undefined,
        },
        runtimeWeight: 0,
        textWeight: 1,
      }];
    })
    .sort((left, right) => {
      if (right.runtimeWeight !== left.runtimeWeight) {
        return right.runtimeWeight - left.runtimeWeight;
      }
      if (right.skill.priority !== left.skill.priority) {
        return right.skill.priority - left.skill.priority;
      }
      if (right.textWeight !== left.textWeight) {
        return right.textWeight - left.textWeight;
      }
      return left.skill.id.localeCompare(right.skill.id);
    })
    .map(({ skill }) => skill);
}

function resolveUserSkillsFromAnalysis(input: {
  analysis: TurnAnalysis;
  userSkills: readonly SkillDefinition[];
  enableUserSkills: boolean;
}): ResolvedSkill[] {
  if (!input.enableUserSkills) {
    return [];
  }

  const textCandidateIds = new Set(input.analysis.userSkillCandidateIds);

  return input.userSkills
    .filter((skill) => skill.status === 'published' && textCandidateIds.has(skill.id))
    .map((skill) => cloneSkillDefinition(skill))
    .sort((left, right) => {
      if (right.priority !== left.priority) {
        return right.priority - left.priority;
      }
      return left.id.localeCompare(right.id);
    })
    .map(userSkillToResolved);
}

function resolveActiveBundles(input: {
  analysis: TurnAnalysis;
  operatorSkillManagement: boolean;
  userProfile?: UserProfile | null;
}): PortfolioToolBundle[] {
  const bundles: PortfolioToolBundle[] = ['core', 'heartbeat'];

  if (input.operatorSkillManagement && input.analysis.operatorSkillManagementRequest) {
    bundles.push('operator_skill_management');
  }

  if (input.analysis.researchRequest) {
    bundles.push('research_tools');
  }

  return bundles;
}

function resolveExposedToolNames(activeBundles: readonly PortfolioToolBundle[]): string[] {
  return Array.from(
    new Set(activeBundles.flatMap((bundle) => PORTFOLIO_TOOL_NAMES_BY_BUNDLE[bundle] ?? []))
  ).sort((left, right) => left.localeCompare(right));
}

/** Maximum number of resolved skills passed to contract compilation.
 *  Skills are already sorted by priority (builtin > user, then by priority desc).
 *  This prevents silent mid-block truncation in ContractCompiler's character budget. */
const MAX_RESOLVED_SKILLS = 3;

function resolvePolicyFlags(input: {
  analysis: TurnAnalysis;
  exposedToolNames: readonly string[];
  resolvedSkills: readonly ResolvedSkill[];
}): RuntimeSelection['policyFlags'] {
  const requiresCapabilityEvidence = false;
  const requiresToolProof =
    isStrictToolProofTurn({ analysis: input.analysis, resolvedSkills: input.resolvedSkills as ResolvedSkill[] }) ||
    (hasSideEffectCapableToolExposure(input.exposedToolNames) && input.analysis.primaryIntent !== 'capability_listing');

  return {
    requiresToolProof,
    requiresCapabilityEvidence,
    requiresMixedIntentClarification: false,
    requiresAuthContinuation: false,
  };
}

export function resolveRuntimeSelection(input: {
  analysis: TurnAnalysis;
  userSkills: readonly SkillDefinition[];
  operatorSkillManagement: boolean;
  enableUserSkills: boolean;
  userProfile?: UserProfile | null;
  promptSource?: PromptSource;
}): RuntimeSelection {
  const operatorSkillWithIntent = input.operatorSkillManagement && input.analysis.operatorSkillManagementRequest;

  const activeBundles = resolveActiveBundles({
    analysis: input.analysis,
    operatorSkillManagement: operatorSkillWithIntent,
    userProfile: input.userProfile,
  });

  const builtin = resolveBuiltinSkillsFromAnalysis({
    analysis: input.analysis,
    operatorSkillManagement: operatorSkillWithIntent,
  });
  const user = resolveUserSkillsFromAnalysis({
    analysis: input.analysis,
    userSkills: input.userSkills,
    enableUserSkills: input.enableUserSkills,
  });

  const resolvedSkills = [...builtin, ...user].sort((left, right) => {
    if (left.source !== right.source) {
      return left.source === 'builtin' ? -1 : 1;
    }
    if (right.priority !== left.priority) {
      return right.priority - left.priority;
    }
    return left.id.localeCompare(right.id);
  });

  const cappedSkills = resolvedSkills.slice(0, MAX_RESOLVED_SKILLS);
  const exposedToolNames = resolveExposedToolNames(activeBundles);

  return {
    analysis: input.analysis,
    activeBundles,
    exposedToolNames,
    resolvedSkills: cappedSkills,
    primarySkillId: cappedSkills[0]?.id ?? null,
    deterministicRenderer: 'none',
    promptSource: input.promptSource ?? 'local_shell',
    policyFlags: resolvePolicyFlags({
      analysis: input.analysis,
      exposedToolNames,
      resolvedSkills: cappedSkills,
    }),
  };
}
