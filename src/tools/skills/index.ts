import type { Tool } from '@openai/agents';

import { deleteSkillTool } from './deleteSkill.tool.js';
import { listSkillsTool } from './listSkills.tool.js';
import { publishSkillTool } from './publishSkill.tool.js';
import { saveSkillDraftTool } from './saveSkillDraft.tool.js';
import { testSkillDraftTool } from './testSkillDraft.tool.js';

const asUnknownTool = <TContext,>(tool: Tool<TContext>): Tool => tool as unknown as Tool;

export function buildSkillManagementTools(): Tool[] {
  return [
    asUnknownTool(listSkillsTool),
    asUnknownTool(saveSkillDraftTool),
    asUnknownTool(publishSkillTool),
    asUnknownTool(deleteSkillTool),
    asUnknownTool(testSkillDraftTool),
  ];
}

export {
  deleteSkillTool,
  listSkillsTool,
  publishSkillTool,
  saveSkillDraftTool,
  testSkillDraftTool,
};
