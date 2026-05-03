import type { RuntimeSelection } from './types.js';
import { PORTFOLIO_TOOL_NAMES } from '../../tools/portfolio/constants.js';
import { SKILL_MANAGEMENT_TOOL_NAMES } from '../../tools/skills/constants.js';
import { isInternalTool } from '../contracts/toolRegistry.js';

const TOOL_FRIENDLY_NAMES: Record<string, string> = {
  get_user_profile: 'View store profile',
  update_user_profile: 'Update store profile',
  search_kyte_docs: 'Search Kyte docs',
  get_kyte_price: 'Check Kyte pricing',
  connect_kyte_account: 'Connect Kyte account',
  get_kyte_upgrade_link: 'Kyte plan upgrade link',
  query_kyte_store:
    'Query Kyte store data (products, sales, customers, inventory, financials, pay-later, coupons, team)',
  schedule_reminder: 'Schedule reminders',
  list_reminders: 'View reminders',
  delete_reminder: 'Remove reminders',
  ingest_user_file: 'Read uploaded files',
  web_search: 'Web search',
  code_interpreter: 'Code interpreter',
  list_skills: 'List skills',
  save_skill_draft: 'Save skill draft',
  test_skill_draft: 'Test skill draft',
  publish_skill: 'Publish skill',
  delete_skill: 'Delete skill',
};

const KYTE_FEATURE_DESCRIPTIONS = [
  'Sales and online payments',
  'Inventory control',
  'Payment management',
] as const;

const OPERATOR_SKILL_TOOLS: Set<string> = new Set(SKILL_MANAGEMENT_TOOL_NAMES);

const ACTION_TOOLS: Set<string> = new Set(['connect_kyte_account', 'get_kyte_upgrade_link']);

const EXPERTISE_DOMAINS = [
  'Digital marketing and online sales',
  'Finance and cash flow management',
  'Operations and inventory management',
  'Customer retention and loyalty',
] as const;

if (process.env.NODE_ENV !== 'production') {
  for (const toolName of PORTFOLIO_TOOL_NAMES) {
    if (!TOOL_FRIENDLY_NAMES[toolName] && !isInternalTool(toolName)) {
      console.warn(`[CapabilityRenderer] Missing friendly name for portfolio tool: "${toolName}"`);
    }
  }
}

function kyteAccessLabel(_runtimeSelection: RuntimeSelection): string | null {
  return null;
}

function kyteDataAccessLabel(_runtimeSelection: RuntimeSelection): string | null {
  return null;
}

function section(name: string, lines: string[]): string {
  return `${name}\n${lines.length > 0 ? lines.join('\n') : '- none'}`;
}

export function renderCapabilityFacts(input: { runtimeSelection: RuntimeSelection }): string {
  const { runtimeSelection } = input;

  const availableTools = Array.from(
    new Set(
      runtimeSelection.exposedToolNames
        .filter((toolName) => !isInternalTool(toolName) && !OPERATOR_SKILL_TOOLS.has(toolName) && !ACTION_TOOLS.has(toolName))
        .map((toolName) => TOOL_FRIENDLY_NAMES[toolName])
        .filter((toolName): toolName is string => Boolean(toolName))
    )
  ).map((toolName) => `- ${toolName}`);

  const expertiseDomains = EXPERTISE_DOMAINS.map((domain) => `- ${domain}`);

  const accessLabel = kyteAccessLabel(runtimeSelection);
  const kyteFeatures: string[] = [];
  if (accessLabel) {
    kyteFeatures.push(
      ...KYTE_FEATURE_DESCRIPTIONS.map((feature) => `- ${feature} | ${accessLabel}`)
    );
  }
  const dataAccessLabel = kyteDataAccessLabel(runtimeSelection);
  if (dataAccessLabel) {
    kyteFeatures.push(`- Store data queries (sales, products, customers, stock, finances, coupons, team) | ${dataAccessLabel}`);
  }

  const result = [
    section('AVAILABLE_TOOLS', availableTools),
    section('EXPERTISE_DOMAINS', expertiseDomains),
  ];

  if (kyteFeatures.length > 0) {
    result.push(section('WITH_KYTE_CONNECTION', kyteFeatures));
  }

  return result.join('\n\n');
}
