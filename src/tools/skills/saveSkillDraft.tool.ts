import { tool, type RunContext } from '@openai/agents';
import { z } from 'zod';

import { cloneSkillDefinition } from '../../shared/types/Skill.js';
import { hasSkillManagementAccess, type AppRunContext } from '../../shared/types/AppRunContext.js';
import { createErrorFromException, createSuccessResponse } from '../utilities/responseUtils.js';
import { SAVE_SKILL_DRAFT_FAILED } from './errorCodes.js';
import {
  DraftSkillInputSchema,
  getStoredSkillDefinitions,
  getSkillToolContext,
  saveProfileSkills,
  upsertSkill,
  validateDraftSkill,
} from './shared.js';

export const SaveSkillDraftParamsSchema = z
  .object({
    skill: DraftSkillInputSchema,
  })
  .strict();

export const saveSkillDraftTool = tool<typeof SaveSkillDraftParamsSchema, AppRunContext>({
  name: 'save_skill_draft',
  description: 'Validate and save a draft user-authored skill to the current profile.',
  parameters: SaveSkillDraftParamsSchema,
  strict: true as true,
  isEnabled: async ({ runContext }) => hasSkillManagementAccess(runContext),
  async execute(
    params: z.infer<typeof SaveSkillDraftParamsSchema>,
    runContext: RunContext<AppRunContext> | undefined
  ) {
    try {
      const access = getSkillToolContext(runContext);
      if ('error' in access) {
        return access.error;
      }

      const validated = validateDraftSkill(params.skill);
      if (!validated.ok) {
        return validated.error;
      }

      const nextSkills = upsertSkill(getStoredSkillDefinitions(access.ctx), validated.value);
      const updatedProfile = await saveProfileSkills(access.ctx, access.userId, nextSkills);
      if ('success' in updatedProfile && updatedProfile.success === false) {
        return updatedProfile;
      }

      return createSuccessResponse('Skill draft saved.', {
        data: {
          skill: cloneSkillDefinition(validated.value),
          skills: updatedProfile.skills ?? nextSkills,
        },
      });
    } catch (error) {
      return createErrorFromException(error, SAVE_SKILL_DRAFT_FAILED);
    }
  },
});
