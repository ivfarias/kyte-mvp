import { tool } from '@openai/agents';
import { z } from 'zod';

import { computeNextFireAtForRule } from '../../agents/orchestration/HeartbeatOrchestrator.js';
import { getToolCtx, requireUserId } from '../../shared/types/AppRunContext.js';
import type {
  HeartbeatRule,
  HeartbeatRuleActionType,
  HeartbeatTriggerType,
} from '../../shared/types/HeartbeatRule.js';
import { generateOperationalId } from '../../shared/utils/id.js';
import { getLocaleInfoByUserId } from '../../shared/utils/locale.js';
import { createLogger, maskId } from '../../shared/utils/logging.js';
import { asString } from '../../shared/utils/stringHelpers.js';
import {
  isCronExpression,
  normalizeAbsoluteScheduleToIso,
} from '../../shared/utils/heartbeatSchedule.js';
import { createErrorFromException, createSuccessResponse } from '../utilities/responseUtils.js';
import { resolveRuleService } from './shared.js';

const scheduleReminderLogger = createLogger('ScheduleReminderTool');

export const scheduleReminderParamsSchema = z
  .object({
    action: z.string().trim().min(1),
    trigger: z.enum(['cron', 'poll']),
    schedule: z.string().trim().min(1).nullable(),
    intervalMs: z.number().int().positive().nullable(),
    actionType: z.enum(['reminder', 'report', 'operation']).optional().nullable(),
    payload: z.object({}).catchall(z.string()).optional().nullable(),
  })
  .strict();

function validateTriggerInputs(
  trigger: HeartbeatTriggerType,
  schedule: string | null,
  intervalMs: number | null
): string | null {
  if (trigger === 'cron' && !schedule) {
    return "A cron reminder requires a 'schedule' value.";
  }
  if (trigger === 'poll' && intervalMs === null) {
    return "A poll reminder requires an 'intervalMs' value.";
  }
  return null;
}

type NormalizedCronSchedule = {
  schedule: string;
  isAbsolute: boolean;
};

function normalizeCronScheduleInput(
  rawSchedule: string,
  timeZone: string
): NormalizedCronSchedule | null {
  const schedule = asString(rawSchedule);
  if (!schedule) return null;
  if (isCronExpression(schedule)) return { schedule, isAbsolute: false };
  const absoluteIso = normalizeAbsoluteScheduleToIso(schedule, timeZone);
  if (!absoluteIso) return null;
  return { schedule: absoluteIso, isAbsolute: true };
}

export const scheduleReminderTool = tool({
  name: 'schedule_reminder',
  description: 'Schedule a proactive reminder or recurring check for this merchant',
  parameters: scheduleReminderParamsSchema,
  strict: true as true,
  async execute(params: z.infer<typeof scheduleReminderParamsSchema>, runContext: unknown) {
    try {
      const ctx = getToolCtx(runContext);
      const userId = requireUserId(ctx);
      const service = resolveRuleService(ctx);
      const validationIssue = validateTriggerInputs(params.trigger, params.schedule, params.intervalMs);

      if (validationIssue) {
        return createErrorFromException(new Error(validationIssue), 'INVALID_HEARTBEAT_RULE');
      }

      const isCron = params.trigger === 'cron';
      const isPoll = params.trigger === 'poll';
      const now = new Date();
      const actionType: HeartbeatRuleActionType = params.actionType ?? 'reminder';

      let cronTimeZone: string | undefined;
      let normalizedCronSchedule: NormalizedCronSchedule | null = null;

      if (isCron) {
        cronTimeZone = getLocaleInfoByUserId(userId)?.timezone ?? 'UTC';
        normalizedCronSchedule = params.schedule
          ? normalizeCronScheduleInput(params.schedule, cronTimeZone)
          : null;

        if (!normalizedCronSchedule) {
          return createErrorFromException(
            new Error("Invalid cron schedule. Use a 5-field cron expression or an absolute datetime (ISO/local)."),
            'INVALID_HEARTBEAT_RULE'
          );
        }
      }

      const baseRule: HeartbeatRule = {
        id: generateOperationalId('heartbeat'),
        userId,
        trigger: params.trigger,
        schedule: normalizedCronSchedule?.schedule,
        timeZone: cronTimeZone,
        intervalMs: isPoll ? params.intervalMs ?? undefined : undefined,
        action: params.action.trim(),
        actionType,
        payload: params.payload ?? undefined,
        status: 'active',
        createdAt: now.toISOString(),
      };

      const nextFireAt = computeNextFireAtForRule(baseRule, now);
      if (!nextFireAt) {
        return createErrorFromException(
          new Error('Could not compute next fire time from the provided schedule.'),
          'INVALID_HEARTBEAT_RULE'
        );
      }
      const createdRule = await service.addRule(userId, { ...baseRule, nextFireAt });

      scheduleReminderLogger.info('Reminder rule created', {
        userId: maskId(userId),
        ruleId: createdRule.id,
        trigger: createdRule.trigger,
        schedule: createdRule.schedule,
        timeZone: createdRule.timeZone,
        nextFireAt: createdRule.nextFireAt,
        scheduleKind: normalizedCronSchedule?.isAbsolute ? 'absolute' : 'cron',
      });

      return createSuccessResponse('Reminder scheduled successfully.', {
        data: { rule: createdRule },
      });
    } catch (error) {
      return createErrorFromException(error, 'SCHEDULE_REMINDER_FAILED');
    }
  },
});
