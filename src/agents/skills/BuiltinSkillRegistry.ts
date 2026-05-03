import type { BuiltinSkillDefinition } from './types.js';
import { HEARTBEAT_BUILTIN_SKILLS } from './builtin/heartbeat/index.js';
import { freezeBuiltinSkills } from './builtin/helpers.js';
import { OPERATOR_BUILTIN_SKILLS } from './builtin/operator/index.js';

const BUILTIN_SKILLS = freezeBuiltinSkills([
  ...HEARTBEAT_BUILTIN_SKILLS,
  ...OPERATOR_BUILTIN_SKILLS,
]);

export function getBuiltinSkills(): readonly BuiltinSkillDefinition[] {
  return BUILTIN_SKILLS;
}
