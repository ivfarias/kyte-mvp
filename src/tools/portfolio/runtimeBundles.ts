import { hasOperatorSkillAuthoringIntent } from '../../agents/skills/builtin/operator/index.js';
import type { PortfolioToolBundle } from './constants.js';

export interface ResolvePortfolioToolBundlesInput {
  latestUserMessage: string;
  canManageSkills: boolean;
}

const EMAIL_ADDRESS_PATTERN = /\b[^\s@]+@[^\s@]+\.[^\s@]+\b/i;
const SHORT_CONFIRMATION_PATTERN = /^(kyte_connected|sim|ok|isso|quero|pode ser|yes|my e-?mail|meu e-?mail)\b/i;

const EXPLICIT_RESEARCH_REQUEST_PATTERN =
  /\b(google|pesquise|pesquisar|busque online|busca online|search online|web search|na internet|code interpreter)\b/i;

export function hasExplicitResearchRequest(message: string): boolean {
  return EXPLICIT_RESEARCH_REQUEST_PATTERN.test(message.trim());
}

export function isLikelyKyteFlowContinuation(message: string): boolean {
  const normalized = message.trim().toLowerCase();
  if (!normalized) return false;
  if (EMAIL_ADDRESS_PATTERN.test(normalized)) return true;
  if (SHORT_CONFIRMATION_PATTERN.test(normalized)) return true;
  return false;
}

export function resolvePortfolioToolBundles(
  input: ResolvePortfolioToolBundlesInput
): PortfolioToolBundle[] {
  const bundles: PortfolioToolBundle[] = ['core', 'heartbeat'];

  if (input.canManageSkills && hasOperatorSkillAuthoringIntent(input.latestUserMessage)) {
    bundles.push('operator_skill_management');
  }

  if (hasExplicitResearchRequest(input.latestUserMessage)) {
    bundles.push('research_tools');
  }

  return bundles;
}
