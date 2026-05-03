import { normalizeMatchingText } from '../../../../shared/utils/text.js';
import type { BuiltinSkillDefinition } from '../../types.js';

export const OPERATOR_SKILL_AUTHORING_TEXT_TRIGGERS = [
  'crie uma skill',
  'criar habilidade',
  'editar skill',
  'editar habilidade',
  'publicar skill',
  'publicar habilidade',
  'teste a skill',
  'teste a habilidade',
  'listar skills',
  'listar habilidades',
  'minhas skills',
  'minhas habilidades',
  'apagar skill',
  'apagar habilidade',
  'deletar skill',
  'deletar habilidade',
] as const;

const NORMALIZED_TEXT_TRIGGERS = OPERATOR_SKILL_AUTHORING_TEXT_TRIGGERS
  .map((trigger) => normalizeMatchingText(trigger))
  .filter((trigger): trigger is string => Boolean(trigger));

const ACTION_PATTERNS = [
  /\bcri(ar|e|ando)?\b/,
  /\bedit(ar|e)?\b/,
  /\bpublic(ar|a)?\b/,
  /\btest(ar|e)?\b/,
  /\blist(ar|e)?\b/,
  /\bapag(ar|ue)?\b/,
  /\bdelet(ar|e)?\b/,
  /\bremov(er|a)?\b/,
  /\bcreate\b/,
  /\bmake\b/,
  /\bedit\b/,
  /\bpublish\b/,
  /\btest\b/,
  /\blist\b/,
  /\bdelete\b/,
  /\bremove\b/,
  /\bcre(ar|e)\b/,
  /\belimin(ar|e)\b/,
  /\bborr(ar|e)\b/,
] as const;

const OBJECT_PATTERNS = [
  /\bskill(s)?\b/,
  /\bhabilidade(s)?\b/,
  /\bautomac(a|ao|oes)\b/,
  /\bautomation(s)?\b/,
  /\brotina(s)?\b/,
  /\broutine(s)?\b/,
] as const;

export function hasOperatorSkillAuthoringIntent(message: string): boolean {
  const normalizedMessage = normalizeMatchingText(message);

  if (
    NORMALIZED_TEXT_TRIGGERS.some((trigger) =>
      normalizedMessage.includes(trigger)
    )
  ) {
    return true;
  }

  return (
    ACTION_PATTERNS.some((pattern) => pattern.test(normalizedMessage)) &&
    OBJECT_PATTERNS.some((pattern) => pattern.test(normalizedMessage))
  );
}

export const OPERATOR_BUILTIN_SKILLS: readonly BuiltinSkillDefinition[] = [
  {
    id: 'operator_skill_authoring',
    name: 'Operator skill authoring',
    source: 'builtin',
    priority: 240,
    allowedTools: ['list_skills', 'save_skill_draft', 'test_skill_draft', 'publish_skill', 'delete_skill'],
    requiresToolProof: true,
    textTriggers: OPERATOR_SKILL_AUTHORING_TEXT_TRIGGERS,
    when: {
      requiresOperatorSkillManagement: true,
    },
    behavior: {
      goal: 'author and publish operator skills safely',
      responseStyle: 'short_practical',
      questionPolicy: 'ask_at_most_one_missing_detail',
      toolPolicy: 'prefer_existing_context',
    },
    rules: [
      'use list_skills before editing an existing skill',
      'save changes as a draft before publishing',
      'use test_skill_draft to preview contract behavior before publish',
      'never publish a skill without explicit operator intent',
      'never suggest operator-only tools to non-operator users',
    ],
  },
] satisfies BuiltinSkillDefinition[];
