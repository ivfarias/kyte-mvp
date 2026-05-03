import type { BuiltinSkillDefinition } from '../../types.js';
import { KAI_CAPABILITY_LISTING_SKILL_ID } from '../../../../tools/skills/constants.js';

export const CAPABILITY_SKILL: BuiltinSkillDefinition = {
  id: KAI_CAPABILITY_LISTING_SKILL_ID,
  name: 'Kai capability listing',
  source: 'builtin',
  priority: 200,
  userFacing: false,
  mandateFile: 'capability-listing.mandate.md',
  allowedTools: [],
  textTriggers: [
    'liste suas skills',
    'quais skills',
    'suas capacidades',
    'o que voce pode fazer',
    'o que kai pode fazer',
    'suas funcionalidades',
    'list your skills',
    'what can you do',
    'qué puedes hacer',
    'que puedes hacer',
    'cuáles son tus capacidades',
    'cuales son tus capacidades',
    'tus funcionalidades',
    'lista tus habilidades',
    'lo que puedes hacer',
  ],
  behavior: {
    goal: 'give a factual, grounded capability report based on the active runtime',
    responseStyle: 'short_practical',
    questionPolicy: 'avoid_questions_when_possible',
    toolPolicy: 'prefer_existing_context',
  },
  rules: [
    'list only capabilities that correspond to actual exposed tools, skills, or advisory expertise areas in this turn',
    'do not invent capabilities that have no corresponding tool or skill',
    'if the user explicitly asks about a capability not listed, answer factually in one sentence without inventing it',
    'keep the list factual, concise, and in plain language',
  ],
};
