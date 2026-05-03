import { tool, type RunContext } from '@openai/agents';
import { z } from 'zod';

import { hasSkillManagementAccess, type AppRunContext } from '../../shared/types/AppRunContext.js';
import { createErrorFromException, createSuccessResponse } from '../utilities/responseUtils.js';
import { TEST_SKILL_DRAFT_FAILED } from './errorCodes.js';
import { buildDraftPreview, DraftSkillInputSchema, getSkillToolContext } from './shared.js';

export const TestSkillDraftParamsSchema = z
  .object({
    message: z.string().trim().min(1),
    skill: DraftSkillInputSchema,
  })
  .strict();

export const testSkillDraftTool = tool<typeof TestSkillDraftParamsSchema, AppRunContext>({
  name: 'test_skill_draft',
  description: 'Build a SKILLS_CONTRACT preview for a draft user-authored skill.',
  parameters: TestSkillDraftParamsSchema,
  strict: true as true,
  isEnabled: async ({ runContext }) => hasSkillManagementAccess(runContext),
  async execute(
    params: z.infer<typeof TestSkillDraftParamsSchema>,
    runContext: RunContext<AppRunContext> | undefined
  ) {
    try {
      const access = getSkillToolContext(runContext);
      if ('error' in access) {
        return access.error;
      }

      const preview = buildDraftPreview(params.message, params.skill, {
        operatorSkillManagement: hasSkillManagementAccess(runContext),
      });
      if (typeof preview !== 'string') {
        return preview;
      }

      return createSuccessResponse('Skill draft preview built.', {
        data: { preview },
      });
    } catch (error) {
      return createErrorFromException(error, TEST_SKILL_DRAFT_FAILED);
    }
  },
});
