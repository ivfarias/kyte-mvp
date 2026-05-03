import type { Tool } from '@openai/agents';
import { codeInterpreterTool, webSearchTool } from '@openai/agents-openai';
import { deleteReminderTool } from '../heartbeat/deleteReminder.tool.js';
import { listRemindersTool } from '../heartbeat/listReminders.tool.js';
import { scheduleReminderTool } from '../heartbeat/scheduleReminder.tool.js';
import { ingestUserFileTool } from '../files/ingestUserFile.tool.js';
import { getUserProfileTool } from '../profile/userProfile.tool.js';
import { updateUserProfileTool } from '../profile/updateUserProfile.tool.js';
import { buildSkillManagementTools } from '../skills/index.js';
import { PORTFOLIO_ALL_BUNDLES, type PortfolioToolBundle } from './constants.js';
import { resolveEnabledPortfolioTools, type PortfolioTenantConfig } from './exposurePolicy.js';

const asUnknownTool = <TContext,>(tool: Tool<TContext>): Tool => tool as unknown as Tool;

const PORTFOLIO_TOOL_BUILDERS: Record<PortfolioToolBundle, () => Tool[]> = {
  core: () => [
    asUnknownTool(getUserProfileTool),
    asUnknownTool(updateUserProfileTool),
    asUnknownTool(ingestUserFileTool),
  ],
  heartbeat: () => [
    asUnknownTool(scheduleReminderTool),
    asUnknownTool(listRemindersTool),
    asUnknownTool(deleteReminderTool),
  ],
  operator_skill_management: () => buildSkillManagementTools().map((tool) => asUnknownTool(tool)),
  research_tools: () => [webSearchTool(), codeInterpreterTool()],
};

function resolveActiveBundles(
  tenant?: PortfolioTenantConfig | null
): readonly PortfolioToolBundle[] {
  const bundles = tenant?.activeBundles?.length ? tenant.activeBundles : PORTFOLIO_ALL_BUNDLES;
  return Array.from(new Set(bundles));
}

export function buildPortfolioTools(tenant?: PortfolioTenantConfig | null): Tool[] {
  const activeBundles = resolveActiveBundles(tenant);
  const tools = activeBundles.flatMap((bundle) => PORTFOLIO_TOOL_BUILDERS[bundle]());
  return resolveEnabledPortfolioTools(
    tools,
    {
      ...(tenant ?? {}),
      activeBundles,
    }
  );
}
