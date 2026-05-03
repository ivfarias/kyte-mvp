import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Canonical authored source for VGF level definitions and trigger categories.
// Edit method-levels.data.json to change behavioral selections — not this file.
const METHOD_DATA = JSON.parse(
  readFileSync(path.join(__dirname, 'content', 'method-levels.data.json'), 'utf8')
) as {
  levels: Record<string, { focus: string; nextActions: string[] }>;
  triggerCategories: string[];
  maxNextActionsDisplayed: number;
  maxTriggersDisplayed: number;
  triggerUnlockLevel: number;
};


export type VgfLevel = 0 | 1 | 2 | 3;

export interface MethodContractInput {
  level: VgfLevel;
  completedSteps: string[];
}

function normalizeSteps(steps: string[]): string[] {
  const normalized = steps
    .map((step) => (typeof step === 'string' ? step.trim() : ''))
    .filter((step) => step.length > 0);

  return Array.from(new Set(normalized));
}

export function buildMethodContract(input: MethodContractInput): string {
  const levelData = METHOD_DATA.levels[String(input.level)];
  const definition = levelData ?? METHOD_DATA.levels['0'];

  const completedSteps = normalizeSteps(input.completedSteps ?? []);
  const completedSet = new Set(completedSteps);

  const nextActions = definition.nextActions
    .filter((step) => !completedSet.has(step))
    .slice(0, METHOD_DATA.maxNextActionsDisplayed);

  const unlockedTriggers =
    input.level < METHOD_DATA.triggerUnlockLevel
      ? 'none'
      : METHOD_DATA.triggerCategories
          .slice(0, METHOD_DATA.maxTriggersDisplayed)
          .join(',');

  const factLines = [
    `level=${input.level}`,
    `focus=${definition.focus}`,
    `completed_steps=${completedSteps.length > 0 ? completedSteps.join(',') : 'none'}`,
    `next_actions=${nextActions.length > 0 ? nextActions.join(',') : 'none'}`,
    `unlocked_triggers=${unlockedTriggers}`,
  ];

  return [
    '<facts>',
    ...factLines,
    '</facts>',
  ].join('\n');
}
