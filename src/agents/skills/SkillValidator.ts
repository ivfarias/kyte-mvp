import {
  cloneSkillDefinition,
  parseSkillDefinitions,
  SkillDefinitionSchema,
  type SkillDefinition,
} from '../../shared/types/Skill.js';
import { PORTFOLIO_USER_SKILL_ALLOWED_TOOL_NAMES } from '../../tools/portfolio/constants.js';

const INJECTION_MARKERS = [
  '<system',
  '<tool',
  '<section id=',
  '<facts>',
  '<directives>',
  '<policy>',
  'AGENTS_CONTRACT',
  'SOUL_CONTRACT',
  'KYTE_GATE_CONTRACT',
  'SKILLS_CONTRACT',
] as const;

export type SkillValidationResult =
  | { ok: true; value: SkillDefinition }
  | { ok: false; errors: string[] };
const ALLOWED_PORTFOLIO_TOOLS = new Set<string>(PORTFOLIO_USER_SKILL_ALLOWED_TOOL_NAMES);

export function validateSkillDefinition(input: unknown): SkillValidationResult {
  const parsed = SkillDefinitionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((issue) => issue.message) };
  }

  const skill = parsed.data;
  const normalized: SkillDefinition = {
    ...skill,
    allowedTools: skill.allowedTools.filter((tool) => ALLOWED_PORTFOLIO_TOOLS.has(tool)),
    triggers: {
      ...(skill.triggers.intents ? { intents: [...new Set(skill.triggers.intents)] } : {}),
      ...(skill.triggers.keywords ? { keywords: [...new Set(skill.triggers.keywords)] } : {}),
      ...(skill.triggers.channels ? { channels: [...new Set(skill.triggers.channels)] } : {}),
    },
  };

  const errors: string[] = [];

  if (skill.allowedTools.some((tool) => !ALLOWED_PORTFOLIO_TOOLS.has(tool))) {
    errors.push('allowedTools must be registered for portfolio user skills');
  }

  if (normalized.allowedTools.length === 0 && skill.allowedTools.length > 0) {
    errors.push('allowedTools contains no registered tools after filtering');
  }

  if (
    skill.status === 'published' &&
    !(normalized.triggers.intents?.length || normalized.triggers.keywords?.length)
  ) {
    errors.push('published skills must define at least one trigger');
  }

  const textBlob = JSON.stringify(normalized).toLowerCase();
  if (INJECTION_MARKERS.some((marker) => textBlob.includes(marker.toLowerCase()))) {
    errors.push('skill content contains prompt-injection markers');
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: normalized };
}

export function sanitizeSkillDefinitions(input: unknown): SkillDefinition[] {
  return parseSkillDefinitions(input).flatMap((skill) => {
    const validated = validateSkillDefinition(skill);
    return validated.ok ? [cloneSkillDefinition(validated.value)] : [];
  });
}
