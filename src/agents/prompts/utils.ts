import { buildMethodContract, type MethodContractInput, type VgfLevel } from '../contracts/method.contract.js';
import { createLogger } from '../../shared/utils/logging.js';
import { formatOneSentence } from '../../shared/utils/formatting.js';

const logger = createLogger('PromptCompliance');
const loggedLanguageWarnings = new Set<string>();
const loggedPrefixWarnings = new Set<string>();

type GuardOptions = {
  instructions: string;
  promptName: string;
  languageInstruction?: string;
  recommendedPromptPrefix?: string;
};

function containsText(haystack: string, needle: string): boolean {
  if (!needle.trim()) return true;
  return formatOneSentence(haystack).includes(formatOneSentence(needle));
}

export function applyLanguageAndPrefixGuards(options: GuardOptions): string {
  const { instructions, promptName, languageInstruction, recommendedPromptPrefix } = options;
  const trimmedLanguage = languageInstruction?.trim() ?? '';
  const trimmedPrefix = recommendedPromptPrefix?.trim() ?? '';

  const missingLanguage = trimmedLanguage && !containsText(instructions, trimmedLanguage);
  const missingPrefix = trimmedPrefix && !containsText(instructions, trimmedPrefix);

  const additions: string[] = [];

  if (missingLanguage) {
    if (!loggedLanguageWarnings.has(promptName)) {
      logger.warn('Langfuse prompt missing language instruction; injecting fallback.', {
        prompt: promptName,
      });
      loggedLanguageWarnings.add(promptName);
    }
    additions.push(trimmedLanguage);
  }

  if (missingPrefix) {
    if (!loggedPrefixWarnings.has(promptName)) {
      logger.warn('Langfuse prompt missing recommended prompt prefix; injecting fallback.', {
        prompt: promptName,
      });
      loggedPrefixWarnings.add(promptName);
    }
    additions.push(trimmedPrefix);
  }

  if (additions.length === 0) {
    return instructions;
  }

  const existing = instructions.trimStart();
  const injected = additions.join('\n');
  return existing ? `${injected}\n${existing}` : injected;
}

const VGF_FOCUS_MAP: Record<number, string> = {
  0: 'fundacao',
  1: 'criar_habitos',
  2: 'criar_rotinas',
  3: 'testar_gatilhos',
};

const FOCUS_LABEL_MAP: Record<string, string> = {
  fundacao: 'foundation',
  criar_habitos: 'build_habits',
  criar_rotinas: 'build_routines',
  testar_gatilhos: 'test_triggers',
};

type MethodContractRecord = {
  level?: string;
  focus?: string;
  next_actions?: string;
};

function normalizeVgfLevel(level: number): VgfLevel {
  return level === 1 || level === 2 || level === 3 ? level : 0;
}

function parseMethodContract(contract: string): MethodContractRecord {
  const parsed: MethodContractRecord = {};

  for (const rawLine of contract.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const separator = line.indexOf('=');
    if (separator <= 0) continue;

    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (key === 'level' || key === 'focus' || key === 'next_actions') {
      parsed[key] = value;
    }
  }

  return parsed;
}

function buildCoachingPrinciple(focusLabel: string, nextActions: string[]): string {
  const actionsText = nextActions.length > 0 ? nextActions.join(', ') : 'none';
  return [
    "Frame all advice and recommendations in the context of the shop owner's current VGF level.",
    `Current coaching focus: ${focusLabel}.`,
    `Prioritize these canonical next actions: ${actionsText}.`,
    "Always connect domain advice to the shop owner's current progression stage.",
  ].join(' ');
}

export function resolveVgfFocus(level: number): string {
  return VGF_FOCUS_MAP[level] ?? 'fundacao';
}

export function injectVgfContext(body: string, vgfLevel: string, vgfFocus: string): string {
  const numericLevel = Number(vgfLevel);
  const fallbackLevel = normalizeVgfLevel(Number.isFinite(numericLevel) ? numericLevel : 0);
  let methodInput: MethodContractInput = {
    level: Number(vgfLevel) as VgfLevel,
    completedSteps: [],
  };

  let methodContract: string;
  try {
    methodContract = buildMethodContract(methodInput);
  } catch {
    methodInput = {
      level: fallbackLevel,
      completedSteps: [],
    };
    methodContract = buildMethodContract(methodInput);
  }

  const parsed = parseMethodContract(methodContract);
  const canonicalFocus = parsed.focus ?? vgfFocus ?? resolveVgfFocus(methodInput.level);
  const focusLabel = FOCUS_LABEL_MAP[canonicalFocus] ?? 'foundation';

  const nextActions = (parsed.next_actions ?? '')
    .split(',')
    .map((action) => action.trim())
    .filter((action) => action.length > 0 && action !== 'none');

  const coachingPrinciple = buildCoachingPrinciple(focusLabel, nextActions);

  const vgfContext = `
  <vgf_context>
    <current_level>${parsed.level ?? String(methodInput.level)}</current_level>
    <focus>${focusLabel}</focus>
    <coaching_principle>
      ${coachingPrinciple}
    </coaching_principle>
  </vgf_context>`;

  return body.replace('</role_and_objective>', `</role_and_objective>${vgfContext}`);
}
