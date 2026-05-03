import { tool, type RunContext } from '@openai/agents';
import { z } from 'zod';

import { validateSkillDefinition } from '../../agents/skills/SkillValidator.js';
import { cloneSkillDefinition } from '../../shared/types/Skill.js';
import { hasSkillManagementAccess, type AppRunContext } from '../../shared/types/AppRunContext.js';
import { createErrorFromException, createErrorResponse, createSuccessResponse } from '../utilities/responseUtils.js';
import { formatValidationErrors, getStoredSkillDefinitions, getSkillToolContext, saveProfileSkills, upsertSkill, type ValidationErrors } from './shared.js';
import { INVALID_SKILL_DRAFT, PUBLISH_SKILL_FAILED, SKILL_NOT_FOUND } from './errorCodes.js';

const PublishSkillParamsSchema = z
  .object({
    id: z.string().trim().min(1),
  })
  .strict();

export const publishSkillTool = tool<typeof PublishSkillParamsSchema, AppRunContext>({
  name: 'publish_skill',
  description: 'Publish an existing user-authored skill after validation.',
  parameters: PublishSkillParamsSchema,
  strict: true as true,
  isEnabled: async ({ runContext }) => hasSkillManagementAccess(runContext),
  async execute(
    params: z.infer<typeof PublishSkillParamsSchema>,
    runContext: RunContext<AppRunContext> | undefined
  ) {
    try {
      const access = getSkillToolContext(runContext);
      if ('error' in access) {
        return access.error;
      }

      const currentSkills = getStoredSkillDefinitions(access.ctx);
      const existingSkill = currentSkills.find((skill) => skill.id === params.id);
      if (!existingSkill) {
        return createErrorResponse(SKILL_NOT_FOUND, 'Skill not found.');
      }

      const validated = validateSkillDefinition({
        ...existingSkill,
        status: 'published',
      });
      if (!validated.ok) {
        return createErrorResponse(INVALID_SKILL_DRAFT, formatValidationErrors(validated as ValidationErrors));
      }

      const publishedSkill = { ...validated.value, status: 'published' } as const;
      const nextSkills = upsertSkill(currentSkills, publishedSkill);
      const updatedProfile = await saveProfileSkills(access.ctx, access.userId, nextSkills);
      if ('success' in updatedProfile && updatedProfile.success === false) {
        return updatedProfile;
      }

      return createSuccessResponse('Skill published.', {
        data: {
          skill: cloneSkillDefinition(publishedSkill),
          skills: updatedProfile.skills ?? nextSkills,
        },
      });
    } catch (error) {
      return createErrorFromException(error, PUBLISH_SKILL_FAILED);
    }
  },
});
