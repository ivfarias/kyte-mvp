import type { Tool } from '@openai/agents';
import {
  PORTFOLIO_ALL_BUNDLES,
  PORTFOLIO_TOOL_NAMES_BY_BUNDLE,
  type PortfolioToolBundle,
} from './constants.js';

export interface PortfolioTenantConfig {
  disabledTools?: string[] | null;
  activeBundles?: readonly PortfolioToolBundle[] | null;
}

export function resolveEnabledPortfolioTools(tools: Tool[], tenant?: PortfolioTenantConfig | null): Tool[] {
  if (!Array.isArray(tools) || tools.length === 0) return [];
  const activeBundles = tenant?.activeBundles?.length
    ? tenant.activeBundles
    : PORTFOLIO_ALL_BUNDLES;
  const enabledToolNames = new Set(
    activeBundles.flatMap((bundle) => PORTFOLIO_TOOL_NAMES_BY_BUNDLE[bundle] ?? [])
  );
  const disabled = new Set((tenant?.disabledTools ?? []).map((name) => name.trim()).filter(Boolean));
  return tools.filter((tool) => {
    const toolName = String(tool?.name ?? '').trim();
    if (!toolName) return false;
    if (!enabledToolNames.has(toolName)) return false;
    return !disabled.has(toolName);
  });
}
