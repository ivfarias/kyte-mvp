import type { SkillDefinition } from '../../shared/types/Skill.js';
import { matchTriggers, normalizeMatchingText } from '../../shared/utils/text.js';
import { getBuiltinSkills } from './BuiltinSkillRegistry.js';
import {
  hasRuntimeConditions,
  matchesRuntimeConditions,
  userSkillToResolved,
} from './builtinSkillMatching.js';
import type {
  ResolveBuiltinSkillsInput,
  ResolveSkillsInput,
  ResolvedSkill,
  ResolvedBuiltinSkill,
} from './types.js';

const DEFAULT_RESOLVED_SKILL_LIMIT = 3;

function clampLimit(limit: number | undefined): number {
  return limit != null && Number.isFinite(limit) && limit > 0
    ? Math.trunc(limit)
    : DEFAULT_RESOLVED_SKILL_LIMIT;
}

function resolveUserSkills(input: {
  message: string;
  skills: readonly SkillDefinition[];
  limit: number;
}): ResolvedSkill[] {
  if (input.skills.length === 0 || input.limit <= 0) {
    return [];
  }

  const normalizedMessage = normalizeMatchingText(input.message);

  return input.skills
    .flatMap((skill): (ResolvedSkill & { __textWeight: number })[] => {
      if (skill.status !== 'published') return [];

      const textMatchCount = matchTriggers([...(skill.triggers.keywords ?? []), ...(skill.triggers.intents ?? [])], normalizedMessage).count;
      if (textMatchCount === 0) return [];

      return [{
        ...userSkillToResolved(skill),
        __textWeight: textMatchCount,
      }];
    })
    .sort((left, right) => {
      if (right.priority !== left.priority) {
        return right.priority - left.priority;
      }
      if (right.__textWeight !== left.__textWeight) {
        return right.__textWeight - left.__textWeight;
      }
      return left.id.localeCompare(right.id);
    })
    .slice(0, input.limit)
    .map(({ __textWeight: _textWeight, ...skill }) => skill);
}

export function resolveBuiltinSkills(input: ResolveBuiltinSkillsInput): ResolvedBuiltinSkill[] {
  const skills = input.skills ?? getBuiltinSkills();
  const limit = clampLimit(input.limit);
  const hasTextTriggeredSkills = skills.some((skill) => (skill.textTriggers?.length ?? 0) > 0);
  const hasRuntimeOnlySkills = skills.some((skill) => hasRuntimeConditions(skill.when));

  if (!input.heartbeatContext && !hasTextTriggeredSkills && !hasRuntimeOnlySkills) {
    return [];
  }

  const normalizedMessage = hasTextTriggeredSkills ? normalizeMatchingText(input.message) : '';

  const resolved = skills
    .map((skill) => {
      const runtimeMatch = matchesRuntimeConditions(skill, {
        heartbeatContext: input.heartbeatContext,
        heartbeatInvocation: input.heartbeatInvocation ?? Boolean(input.heartbeatContext),
      }, Boolean(input.operatorSkillManagement));
      const textMatchCount = matchTriggers(skill.textTriggers, normalizedMessage).count;
      const textMatch = textMatchCount > 0;

      const hasRuntime = hasRuntimeConditions(skill.when);
      if (hasRuntime ? !runtimeMatch : !textMatch) {
        return null;
      }

      const matchSources: ResolvedBuiltinSkill['matchSources'] = [];
      if (runtimeMatch) matchSources.push('runtime');
      if (textMatch) matchSources.push('text');

      return {
        ...skill,
        matchSources,
        __runtimeWeight: runtimeMatch ? 1 : 0,
        __textWeight: textMatchCount,
      };
    })
    .filter((skill): skill is ResolvedBuiltinSkill & { __runtimeWeight: number; __textWeight: number } => skill !== null)
    .sort((left, right) => {
      if (right.__runtimeWeight !== left.__runtimeWeight) {
        return right.__runtimeWeight - left.__runtimeWeight;
      }
      if (right.priority !== left.priority) {
        return right.priority - left.priority;
      }
      if (right.__textWeight !== left.__textWeight) {
        return right.__textWeight - left.__textWeight;
      }
      return left.id.localeCompare(right.id);
    })
    .slice(0, limit)
    .map(({ __runtimeWeight: _runtimeWeight, __textWeight: _textWeight, ...skill }) => skill);

  return resolved;
}

export function resolveSkills(input: ResolveSkillsInput): ResolvedSkill[] {
  const limit = clampLimit(input.limit);
  const userSkillsEnabled = input.enableUserSkills ?? true;
  const builtin = resolveBuiltinSkills({
    message: input.message,
    heartbeatContext: input.heartbeatContext,
    heartbeatInvocation: input.heartbeatInvocation,
    operatorSkillManagement: input.operatorSkillManagement,
    limit,
  });

  if (!userSkillsEnabled) {
    return builtin.slice(0, limit);
  }

  const userSkills = input.userSkills ?? [];
  const remainingBudget = limit - builtin.length;

  if (remainingBudget > 0) {
    const user = resolveUserSkills({
      message: input.message,
      skills: userSkills,
      limit: remainingBudget,
    });
    if (user.length > 0) {
      return [...builtin, ...user].slice(0, limit);
    }
  }

  if (builtin.length >= limit && limit >= 2) {
    const fallbackUser = resolveUserSkills({
      message: input.message,
      skills: userSkills,
      limit: 1,
    });
    if (fallbackUser.length > 0) {
      return [...builtin.slice(0, limit - 1), ...fallbackUser];
    }
  }

  return builtin.slice(0, limit);
}
