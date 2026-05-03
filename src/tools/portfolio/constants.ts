import { SKILL_MANAGEMENT_TOOL_NAMES } from '../skills/constants.js';

export const PORTFOLIO_TOOL_BUNDLES = [
  'core',
  'heartbeat',
  'operator_skill_management',
  'research_tools',
] as const;
export type PortfolioToolBundle = (typeof PORTFOLIO_TOOL_BUNDLES)[number];

export const PORTFOLIO_TOOL_NAMES_BY_BUNDLE: Record<PortfolioToolBundle, readonly string[]> = {
  core: ['get_user_profile', 'update_user_profile', 'ingest_user_file'],
  heartbeat: ['schedule_reminder', 'list_reminders', 'delete_reminder'],
  operator_skill_management: [...SKILL_MANAGEMENT_TOOL_NAMES],
  research_tools: ['web_search', 'code_interpreter'],
};

export const PORTFOLIO_ALL_BUNDLES = PORTFOLIO_TOOL_BUNDLES;

export const PORTFOLIO_TOOL_NAMES = PORTFOLIO_ALL_BUNDLES.flatMap(
  (bundle) => PORTFOLIO_TOOL_NAMES_BY_BUNDLE[bundle]
) as readonly string[];

const SKILL_MANAGEMENT_TOOL_NAME_SET = new Set<string>(SKILL_MANAGEMENT_TOOL_NAMES);

export const PORTFOLIO_USER_SKILL_ALLOWED_TOOL_NAMES = PORTFOLIO_TOOL_NAMES.filter(
  (name) => !SKILL_MANAGEMENT_TOOL_NAME_SET.has(name)
);
