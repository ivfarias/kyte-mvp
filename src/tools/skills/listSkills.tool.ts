import { tool, type RunContext } from '@openai/agents';
import { z } from 'zod';

import { hasSkillManagementAccess, type AppRunContext } from '../../shared/types/AppRunContext.js';
import { createErrorFromException, createSuccessResponse } from '../utilities/responseUtils.js';
import { LIST_SKILLS_FAILED } from './errorCodes.js';
import { getStoredSkillDefinitions, getSkillToolContext } from './shared.js';

const ListSkillsParamsSchema = z.object({}).strict();

export const listSkillsTool = tool<typeof ListSkillsParamsSchema, AppRunContext>({
  name: 'list_skills',
  description: 'Load user-authored skills for operator review.',
  parameters: ListSkillsParamsSchema,
  strict: true as true,
  isEnabled: async ({ runContext }) => hasSkillManagementAccess(runContext),
  async execute(_params: {}, runContext: RunContext<AppRunContext> | undefined) {
    try {
      const access = getSkillToolContext(runContext);
      if ('error' in access) {
        return access.error;
      }

      return createSuccessResponse('Skills loaded.', {
        data: { skills: getStoredSkillDefinitions(access.ctx) },
      });
    } catch (error) {
      return createErrorFromException(error, LIST_SKILLS_FAILED);
    }
  },
});
