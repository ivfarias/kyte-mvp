import { REMINDER_TRIGGERS } from '../../../../shared/utils/heartbeatReminderIntent.js';
import type { BuiltinSkillDefinition } from '../../types.js';

export const HEARTBEAT_BUILTIN_SKILLS: readonly BuiltinSkillDefinition[] = [
  {
    id: 'heartbeat_proactive_followup',
    name: 'Heartbeat proactive follow-up',
    source: 'builtin',
    priority: 305,
    userFacing: false,
    allowedTools: [],
    when: {
      requiresHeartbeatInvocation: true,
      heartbeatActionTypes: ['reminder'],
    },
    rules: [
      'treat HEARTBEAT as a scheduled proactive follow-up, not as a fresh user request',
      'deliver the requested reminder or check-in directly and briefly',
      'do not ask the user to schedule the same reminder again unless the scheduled context is missing',
    ],
  },
  {
    id: 'heartbeat_reminder_management',
    name: 'Heartbeat reminder management',
    source: 'builtin',
    priority: 250,
    allowedTools: ['schedule_reminder', 'list_reminders', 'delete_reminder'],
    requiresToolProof: true,
    textTriggers: REMINDER_TRIGGERS,
    behavior: {
      goal: 'handle reminder management directly in the current conversation',
      responseStyle: 'short_practical',
      questionPolicy: 'ask_at_most_one_missing_detail',
      toolPolicy: 'use_tools_only_when_needed',
    },
    rules: [
      'handle reminder requests directly with heartbeat tools inside the current agent',
      'confirm a reminder only after schedule_reminder succeeds and returns a rule id',
      'before editing or deleting a reminder, list active reminders and act only on an explicit rule id',
    ],
  },
] satisfies BuiltinSkillDefinition[];
