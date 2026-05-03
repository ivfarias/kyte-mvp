import type { HeartbeatRuleActionType, HeartbeatTriggerType } from '../../shared/types/HeartbeatRule.js';

export interface HeartbeatContractInput {
  actionType: HeartbeatRuleActionType;
  action: string;
  ruleId: string;
  trigger: HeartbeatTriggerType;
  schedule?: string;
  timeZone?: string;
  payload?: Record<string, unknown>;
}

export function buildHeartbeatContract(input: HeartbeatContractInput | null): string {
  if (!input) return '';

  const factLines = [
    'invocation=proactive',
    `action_type=${input.actionType}`,
    `trigger=${input.trigger}`,
    `rule_id=${input.ruleId}`,
  ];

  if (input.schedule) factLines.push(`schedule=${input.schedule}`);
  if (input.timeZone) factLines.push(`timezone=${input.timeZone}`);
  if (input.action) factLines.push(`action=${input.action}`);

  if (input.payload && Object.keys(input.payload).length > 0) {
    try {
      factLines.push(`payload=${JSON.stringify(input.payload)}`);
    } catch {
      console.warn('[heartbeat] payload serialization failed, omitting from facts');
    }
  }

  return [
    '<facts>',
    ...factLines,
    '</facts>',
  ].join('\n');
}
