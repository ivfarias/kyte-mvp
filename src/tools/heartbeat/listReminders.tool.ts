import { tool } from '@openai/agents';
import { z } from 'zod';

import { getToolCtx, requireUserId } from '../../shared/types/AppRunContext.js';
import { asString } from '../../shared/utils/stringHelpers.js';
import { createErrorFromException, createSuccessResponse } from '../utilities/responseUtils.js';
import { resolveRuleService } from './shared.js';

export const listRemindersTool = tool({
  name: 'list_reminders',
  description: 'List active heartbeat reminders configured for this merchant',
  parameters: z.object({}).strict(),
  strict: true as true,
  async execute(_params: {}, runContext: unknown) {
    try {
      const ctx = getToolCtx(runContext);
      const userId = requireUserId(ctx);
      const service = resolveRuleService(ctx);
      const activeRules = (await service.getRules(userId)).filter(
        (rule) => rule.status === 'active' && asString(rule.nextFireAt) !== undefined
      );

      return createSuccessResponse('Active reminders retrieved successfully.', {
        data: {
          rules: activeRules,
        },
      });
    } catch (error) {
      return createErrorFromException(error, 'LIST_REMINDERS_FAILED');
    }
  },
});
