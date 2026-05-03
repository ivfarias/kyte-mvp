import { tool } from '@openai/agents';
import { z } from 'zod';

import { getToolCtx, requireUserId } from '../../shared/types/AppRunContext.js';
import { createErrorFromException, createSuccessResponse } from '../utilities/responseUtils.js';
import { resolveRuleService } from './shared.js';

const DeleteReminderParamsSchema = z
  .object({
    ruleId: z.string().trim().min(1),
  })
  .strict();

export const deleteReminderTool = tool({
  name: 'delete_reminder',
  description: 'Delete a heartbeat reminder by id for this merchant',
  parameters: DeleteReminderParamsSchema,
  strict: true as true,
  async execute(params: z.infer<typeof DeleteReminderParamsSchema>, runContext: unknown) {
    try {
      const ctx = getToolCtx(runContext);
      const userId = requireUserId(ctx);
      const service = resolveRuleService(ctx);
      const deleted = await service.deleteRule(userId, params.ruleId);

      if (!deleted) {
        return createErrorFromException(new Error(`Rule '${params.ruleId}' was not found.`), 'RULE_NOT_FOUND');
      }

      return createSuccessResponse('Reminder deleted successfully.', {
        data: {
          ruleId: params.ruleId,
        },
      });
    } catch (error) {
      return createErrorFromException(error, 'DELETE_REMINDER_FAILED');
    }
  },
});
