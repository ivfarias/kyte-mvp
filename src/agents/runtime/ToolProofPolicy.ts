import type { RuntimeSelection } from './types.js';
import { normalizeMatchingText } from '../../shared/utils/text.js';

const SIDE_EFFECT_TOOL_NAMES = new Set([
  'update_user_profile',
  // connect_kyte_account excluded: the tool result (connected: true/false) is
  // the authoritative proof. The LLM receives it in context and should confirm
  // only what the result reports. A regex-based claim guardrail would
  // false-positive on legitimate post-connect replies.
  'schedule_reminder',
  'delete_reminder',
  'save_skill_draft',
  'publish_skill',
  'delete_skill',
]);

const SIDE_EFFECT_CLAIM_PATTERNS: Partial<Record<string, RegExp[]>> = {
  update_user_profile: [
    /\b(atualizei|salvei|guardei|anotei|registrei)\b.{0,40}\b(perfil|cadastro|memoria)\b/,
    /\b(i updated|i saved|i noted|i recorded)\b.{0,40}\b(profile|memory)\b/,
    /\b(actualice|guarde|anote|registre)\b.{0,40}\b(perfil|memoria)\b/,
  ],
  connect_kyte_account: [],  // handled via tool result proof, not regex
  schedule_reminder: [
    /\b(lembrete agendado|agendei\b.{0,40}\blembrete)\b/,
    /\b(reminder scheduled|i scheduled\b.{0,40}\breminder)\b/,
    /\b(recordatorio programado|programe\b.{0,40}\brecordatorio)\b/,
  ],
  delete_reminder: [
    /\b(removi|apaguei|exclui)\b.{0,40}\b(lembrete|regra)\b/,
    /\b(i removed|i deleted)\b.{0,40}\b(reminder|rule)\b/,
    /\b(elimine|borre)\b.{0,40}\b(recordatorio|regla)\b/,
  ],
  save_skill_draft: [
    /\b(salvei|guardei)\b.{0,40}\b(skill|rascunho)\b/,
    /\b(i saved)\b.{0,40}\b(skill|draft)\b/,
    /\b(guarde|salve)\b.{0,40}\b(skill|borrador)\b/,
  ],
  publish_skill: [
    /\b(skill publicada|publiquei\b.{0,40}\bskill)\b/,
    /\b(skill published|i published\b.{0,40}\bskill)\b/,
    /\b(skill publicada|publique\b.{0,40}\bskill)\b/,
  ],
  delete_skill: [
    /\b(exclui|apaguei|removi)\b.{0,40}\bskill\b/,
    /\b(i deleted|i removed)\b.{0,40}\bskill\b/,
    /\b(elimine|borre|quite)\b.{0,40}\bskill\b/,
  ],
};

// Catches model output that falsely claims to have queried a read-only data tool
// when no tool call was actually made (e.g. "Eu consultei o Kyte agora").
const RETRIEVAL_CLAIM_PATTERNS: Partial<Record<string, RegExp[]>> = {
  query_kyte_store: [
    // PT: first-person past tense claim of querying Kyte or store data
    /\b(consultei|verifiquei|conferi|checquei)\b.{0,50}\b(kyte|loja|dados|vendas|estoque)\b/,
    /\bkyte\b.{0,50}\b(consultei|verifiquei|conferi|retornou|retorno foi)\b/,
    /\bi (consulted|checked|queried|verified|looked up)\b.{0,50}\b(kyte|store|data)\b/,
    /\b(consulte|verifique)\b.{0,50}\b(kyte|tienda|datos)\b/,
  ],
};

function matchesClaimPatterns(
  normalized: string,
  exposedToolNames: readonly string[],
  patterns: Partial<Record<string, RegExp[]>>
): boolean {
  return exposedToolNames.some((toolName) =>
    (patterns[toolName] ?? []).some((pattern) => pattern.test(normalized))
  );
}

export function hasSideEffectCapableToolExposure(exposedToolNames: readonly string[]): boolean {
  return exposedToolNames.some((toolName) => SIDE_EFFECT_TOOL_NAMES.has(toolName));
}

export function hasSideEffectCompletionClaim(
  text: string,
  runtimeSelection: Pick<RuntimeSelection, 'exposedToolNames'>
): boolean {
  const normalized = normalizeMatchingText(text);
  if (!normalized) return false;
  return matchesClaimPatterns(normalized, runtimeSelection.exposedToolNames, SIDE_EFFECT_CLAIM_PATTERNS);
}

export function hasRetrievalCompletionClaim(
  text: string,
  runtimeSelection: Pick<RuntimeSelection, 'exposedToolNames'>
): boolean {
  const normalized = normalizeMatchingText(text);
  if (!normalized) return false;
  return matchesClaimPatterns(normalized, runtimeSelection.exposedToolNames, RETRIEVAL_CLAIM_PATTERNS);
}

/** Checks both side-effect and retrieval claim patterns in a single normalization pass. */
export function hasAnyCompletionClaim(
  text: string,
  runtimeSelection: Pick<RuntimeSelection, 'exposedToolNames'>
): boolean {
  const normalized = normalizeMatchingText(text);
  if (!normalized) return false;
  return (
    matchesClaimPatterns(normalized, runtimeSelection.exposedToolNames, SIDE_EFFECT_CLAIM_PATTERNS) ||
    matchesClaimPatterns(normalized, runtimeSelection.exposedToolNames, RETRIEVAL_CLAIM_PATTERNS)
  );
}

/** Returns which claim type triggered the guardrail, or null if no claim matched. Used for diagnostic logging. */
export function resolveCompletionClaimType(
  text: string,
  runtimeSelection: Pick<RuntimeSelection, 'exposedToolNames'>
): 'side_effect' | 'retrieval' | null {
  const normalized = normalizeMatchingText(text);
  if (!normalized) return null;
  if (matchesClaimPatterns(normalized, runtimeSelection.exposedToolNames, SIDE_EFFECT_CLAIM_PATTERNS)) return 'side_effect';
  if (matchesClaimPatterns(normalized, runtimeSelection.exposedToolNames, RETRIEVAL_CLAIM_PATTERNS)) return 'retrieval';
  return null;
}

export function isStrictToolProofTurn(
  runtimeSelection: Pick<RuntimeSelection, 'analysis' | 'resolvedSkills'>
): boolean {
  const { analysis, resolvedSkills } = runtimeSelection;

  // Kyte gated-feature turns (primaryIntent === 'kyte', capability.allowed === false, intentMode === 'action')
  // are intentionally excluded: the model's job is to explain the upgrade path, not call tools.
  // Strict proof on those turns would suppress legitimate "you need to upgrade" responses.
  // Claim-pattern guardrails (resolveCompletionClaimType) still cover hallucinations on kyte turns.
  return (
    analysis.primaryIntent === 'heartbeat_management' ||
    resolvedSkills.some((skill) => skill.requiresToolProof === true)
  );
}
