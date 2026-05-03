export type HeartbeatTriggerType = 'cron' | 'event' | 'poll';
export type HeartbeatRuleStatus = 'active' | 'paused' | 'completed';
export type HeartbeatRuleActionType = 'reminder' | 'report' | 'operation';

export interface HeartbeatRule {
  id: string;
  userId: string;
  trigger: HeartbeatTriggerType;
  schedule?: string;
  timeZone?: string;
  intervalMs?: number;
  eventName?: string;
  condition?: string;
  action: string;
  actionType?: HeartbeatRuleActionType;
  payload?: Record<string, unknown>;
  status: HeartbeatRuleStatus;
  createdAt: string;
  lastFiredAt?: string;
  nextFireAt?: string;
}
