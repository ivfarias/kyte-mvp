import type { SkillDefinition } from '../../shared/types/Skill.js';
import type { HeartbeatContractInput } from '../contracts/heartbeat.contract.js';
import type {
  BuiltinSkillConditions,
  BuiltinSkillDefinition,
  ResolvedSkill,
} from './types.js';

/**
 * Minimal shape needed by the shared matching helpers.
 * Both TurnAnalysis and ResolveBuiltinSkillsInput can satisfy this interface.
 */
export interface SkillMatchingContext {
  heartbeatContext: HeartbeatContractInput | null | undefined;
  heartbeatInvocation: boolean;
}

export function hasRuntimeConditions(conditions: BuiltinSkillConditions | undefined): boolean {
  return Boolean(
    conditions &&
      (conditions.requiresHeartbeatInvocation !== undefined ||
        (conditions.heartbeatActionTypes?.length ?? 0) > 0 ||
        conditions.requiresOperatorSkillManagement !== undefined)
  );
}

export function matchesRuntimeConditions(
  skill: BuiltinSkillDefinition,
  context: SkillMatchingContext,
  operatorSkillManagement: boolean
): boolean {
  const conditions = skill.when;
  if (!hasRuntimeConditions(conditions)) return false;

  const heartbeatContext = context.heartbeatContext;

  if (conditions?.requiresHeartbeatInvocation !== undefined) {
    if (context.heartbeatInvocation !== conditions.requiresHeartbeatInvocation) {
      return false;
    }
  }

  if ((conditions?.heartbeatActionTypes?.length ?? 0) > 0) {
    if (!heartbeatContext || !conditions?.heartbeatActionTypes?.includes(heartbeatContext.actionType)) {
      return false;
    }
  }

  if (conditions?.requiresOperatorSkillManagement !== undefined) {
    if (operatorSkillManagement !== conditions.requiresOperatorSkillManagement) {
      return false;
    }
  }

  return true;
}

export function userSkillToResolved(skill: SkillDefinition): ResolvedSkill {
  return {
    id: skill.id,
    name: skill.name,
    source: 'user',
    priority: skill.priority,
    allowedTools: skill.allowedTools,
    requiresToolProof: false,
    matchSources: ['text'],
    rules: [
      `pursue this goal: ${skill.behavior.goal}`,
      ...skill.behavior.doRules.map((rule) => `do: ${rule}`),
      ...skill.behavior.dontRules.map((rule) => `do not: ${rule}`),
    ],
  };
}
