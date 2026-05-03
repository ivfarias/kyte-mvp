import { tool, type RunContext } from '@openai/agents';
import { z } from 'zod';

import { hasSkillManagementAccess, type AppRunContext } from '../../shared/types/AppRunContext.js';
import { createErrorFromException, createErrorResponse, createSuccessResponse } from '../utilities/responseUtils.js';
import { getStoredSkillDefinitions, getSkillToolContext, removeSkill, saveProfileSkills } from './shared.js';
import { DELETE_SKILL_FAILED, SKILL_NOT_FOUND } from './errorCodes.js';

const DeleteSkillParamsSchema = z
  .object({
    id: z.string().trim().min(1),
  })
  .strict();

export const deleteSkillTool = tool<typeof DeleteSkillParamsSchema, AppRunContext>({
  name: 'delete_skill',
  description: 'Delete a saved user-authored skill from the current profile.',
  parameters: DeleteSkillParamsSchema,
  strict: true as true,
  isEnabled: async ({ runContext }) => hasSkillManagementAccess(runContext),
  async execute(
    params: z.infer<typeof DeleteSkillParamsSchema>,
    runContext: RunContext<AppRunContext> | undefined
  ) {
    try {
      const access = getSkillToolContext(runContext);
      if ('error' in access) {
        return access.error;
      }

      const currentSkills = getStoredSkillDefinitions(access.ctx);
      if (!currentSkills.some((skill) => skill.id === params.id)) {
        return createErrorResponse(SKILL_NOT_FOUND, 'Skill not found.');
      }

      const nextSkills = removeSkill(currentSkills, params.id);
      const updatedProfile = await saveProfileSkills(access.ctx, access.userId, nextSkills);
      if ('success' in updatedProfile && updatedProfile.success === false) {
        return updatedProfile;
      }

      return createSuccessResponse('Skill deleted.', {
        data: { skills: updatedProfile.skills ?? nextSkills },
      });
    } catch (error) {
      return createErrorFromException(error, DELETE_SKILL_FAILED);
    }
  },
});
