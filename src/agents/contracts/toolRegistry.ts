import { buildPortfolioTools } from '../../tools/portfolio/index.js';
import {
  PORTFOLIO_ALL_BUNDLES,
  PORTFOLIO_USER_SKILL_ALLOWED_TOOL_NAMES,
} from '../../tools/portfolio/constants.js';
import type { AgentToolContractKey } from './tools.contract.js';

type NamedTool = { name: string };

const TOOL_FACTORIES_BY_AGENT: Record<AgentToolContractKey, () => NamedTool[]> = {
  portfolio: () => asNamedTools(buildPortfolioTools({ activeBundles: PORTFOLIO_ALL_BUNDLES }), 'portfolio'),
  finance: () => [],
  operations: () => [],
  retail: () => [],
  digital: () => [],
};

function asNamedTools(
  tools: Array<{ name?: unknown }>,
  agent: AgentToolContractKey
): NamedTool[] {
  return tools.map((tool, index) => {
    if (typeof tool?.name !== 'string' || !tool.name.trim()) {
      throw new Error(`Tool at index ${index} for ${agent} has invalid name`);
    }
    return { name: tool.name };
  });
}

export function getRegisteredToolsForAgent(agent: AgentToolContractKey): string[] {
  return Array.from(new Set(TOOL_FACTORIES_BY_AGENT[agent]().map((tool) => tool.name)))
    .sort((a, b) => a.localeCompare(b));
}

export function getRegisteredToolsForUserSkills(agent: AgentToolContractKey): string[] {
  if (agent !== 'portfolio') {
    return getRegisteredToolsForAgent(agent);
  }
  return [...PORTFOLIO_USER_SKILL_ALLOWED_TOOL_NAMES].sort((a, b) => a.localeCompare(b));
}

// Compact descriptor for a known tool — used by buildToolsContract to emit brief, structured rows.
export interface CompactToolDescriptor {
  purpose: string;
  when: string;
  criticalConstraint?: string;
  /** When true, the tool is excluded from the TOOLS contract section — the model can still call it
   *  but it will not be described to users or appear in capability listings. */
  internal?: boolean;
}

// Registry of known Kai tools with compact metadata.
// Unknown tools fall back to name + description in buildToolsContract.
const COMPACT_TOOL_REGISTRY: Record<string, CompactToolDescriptor> = {
  connect_kyte_account: {
    purpose: 'Create or reconnect Kyte access via WhatsApp and email verification',
    when: 'only_after_real_email',
    criticalConstraint: 'never_invent_email',
  },
  get_user_profile: {
    purpose: 'Retrieve business context when current run context lacks needed details',
    when: 'context_missing',
  },
  update_user_profile: {
    purpose: 'Save business insights, onboarding answers, and journey progress',
    when: 'explicit_save_or_stable_fact',
  },
  suggest_kyte: {
    purpose: 'Suggest Kyte by classifying user needs into a JTBD benefit message',
    when: 'user_has_matching_business_challenge',
    internal: true,
  },
  ingest_user_file: {
    purpose: 'Retrieve structured data from the most recent WhatsApp file upload',
    when: 'user_sent_file',
  },
  schedule_reminder: {
    purpose: 'Schedule a proactive reminder or recurring check for this merchant',
    when: 'user_requests_reminder',
  },
  list_reminders: {
    purpose: 'List active heartbeat reminders for this merchant',
    when: 'user_asks_about_reminders',
  },
  delete_reminder: {
    purpose: 'Delete a heartbeat reminder by id',
    when: 'user_cancels_reminder',
  },
  get_kyte_price: {
    purpose: "Get Kyte plan prices for the user's country (Pro/Grow/Prime)",
    when: 'user_asks_pricing',
  },
  get_kyte_upgrade_link: {
    purpose: 'Get personalized Kyte upgrade link for this account',
    when: 'user_ready_to_upgrade',
  },
  search_kyte_docs: {
    purpose: 'Vector-search Kyte documentation for the most relevant chunks',
    when: 'user_asks_product_question',
  },
  query_kyte_store: {
    purpose: "Query the user's Kyte store data",
    when: 'user_asks_about_their_data',
  },
};

/** Returns the compact descriptor for a known tool, or null if the tool is not in the registry. */
export function getCompactToolDescriptor(toolName: string): CompactToolDescriptor | null {
  return COMPACT_TOOL_REGISTRY[toolName] ?? null;
}

/** Returns true when the tool should be hidden from users (TOOLS contract section and capability listings). */
export function isInternalTool(toolName: string): boolean {
  return COMPACT_TOOL_REGISTRY[toolName]?.internal === true;
}
