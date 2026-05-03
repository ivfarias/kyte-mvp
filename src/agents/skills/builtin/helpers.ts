import type { BuiltinSkillDefinition } from '../types.js';

export function freezeBuiltinSkill(skill: BuiltinSkillDefinition): BuiltinSkillDefinition {
  return Object.freeze({
    ...skill,
    allowedTools: Object.freeze([...skill.allowedTools]),
    textTriggers: skill.textTriggers ? Object.freeze([...skill.textTriggers]) : undefined,
    when: skill.when
      ? Object.freeze({
          ...skill.when,
          heartbeatActionTypes: skill.when.heartbeatActionTypes
            ? Object.freeze([...skill.when.heartbeatActionTypes])
            : undefined,
        })
      : undefined,
    behavior: skill.behavior ? Object.freeze({ ...skill.behavior }) : undefined,
    rules: Object.freeze([...skill.rules]),
  });
}

export function freezeBuiltinSkills(skills: readonly BuiltinSkillDefinition[]): readonly BuiltinSkillDefinition[] {
  return Object.freeze(skills.map(freezeBuiltinSkill)) as readonly BuiltinSkillDefinition[];
}
