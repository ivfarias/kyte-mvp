import { tool, type RunContext } from '@openai/agents';
import { z } from 'zod';

import { UserProfileService } from '../../infrastructure/persistence/services/UserProfileService.js';
import { getToolCtx, requireUserId, type AppRunContext } from '../../shared/types/AppRunContext.js';
import { createErrorFromException, createSuccessResponse } from '../utilities/responseUtils.js';
import { validateService } from '../utilities/serviceUtils.js';

const ParamsSchema = z.object({}).strict();

export const getUserProfileTool = tool<typeof ParamsSchema, AppRunContext>({
  name: 'get_user_profile',
  description: 'Retrieve business context only when the current run context does not already include the profile details needed to answer',
  parameters: ParamsSchema,
  strict: true as true,
  isEnabled: async ({ runContext }) => {
    const ctx = getToolCtx(runContext);
    return !ctx?.userProfile;
  },
  async execute(_params: {}, runContext: RunContext<AppRunContext> | undefined) {
    try {
      const ctx = getToolCtx(runContext);
      const userId = requireUserId(ctx);
      const userProfileService = validateService<UserProfileService>(ctx, 'userProfileService');

      if (!userProfileService) {
        return createErrorFromException(new Error('UserProfileService not available'), 'SERVICE_UNAVAILABLE');
      }

      const profile = await userProfileService.getUserProfile(
        userId,
        ctx.cache as Parameters<UserProfileService['getUserProfile']>[1]
      );
      return createSuccessResponse(
        'User profile retrieved for analysis',
        { data: { profile } }
      );
    } catch (error) {
      return createErrorFromException(error, 'PROFILE_FETCH_FAILED');
    }
  },
});
