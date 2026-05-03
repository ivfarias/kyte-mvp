import type { HeartbeatRule } from '../../../shared/types/HeartbeatRule.js';
import {
  heartbeatRuleRepository,
  type HeartbeatRuleUpdates,
} from '../repositories/HeartbeatRuleRepository.js';

function cloneRule(rule: HeartbeatRule): HeartbeatRule {
  return { ...rule };
}

export interface HeartbeatRuleStore {
  insert(rule: HeartbeatRule): Promise<HeartbeatRule>;
  findDue(now: Date): Promise<HeartbeatRule[]>;
  updateAfterFire(
    userId: string,
    id: string,
    lastFiredAt: string,
    nextFireAt?: string,
    status?: HeartbeatRule['status']
  ): Promise<void>;
  findByUserId(userId: string): Promise<HeartbeatRule[]>;
  delete(userId: string, id: string): Promise<boolean>;
  update(userId: string, id: string, updates: HeartbeatRuleUpdates): Promise<HeartbeatRule | null>;
}

export class HeartbeatRuleService {
  constructor(private readonly repository: HeartbeatRuleStore = heartbeatRuleRepository) {}

  async addRule(userId: string, rule: HeartbeatRule): Promise<HeartbeatRule> {
    const normalizedRule: HeartbeatRule = {
      ...rule,
      userId,
    };
    const created = await this.repository.insert(normalizedRule);
    return cloneRule(created);
  }

  async getRules(userId: string): Promise<HeartbeatRule[]> {
    const rules = await this.repository.findByUserId(userId);
    return rules.map(cloneRule);
  }

  async deleteRule(userId: string, ruleId: string): Promise<boolean> {
    return this.repository.delete(userId, ruleId);
  }

  async updateRule(userId: string, ruleId: string, updates: HeartbeatRuleUpdates): Promise<HeartbeatRule | null> {
    const updated = await this.repository.update(userId, ruleId, updates);
    return updated ? cloneRule(updated) : null;
  }

  async updateAfterFire(
    userId: string,
    ruleId: string,
    lastFiredAt: string,
    nextFireAt?: string,
    status?: HeartbeatRule['status']
  ): Promise<void> {
    await this.repository.updateAfterFire(userId, ruleId, lastFiredAt, nextFireAt, status);
  }

  async getDueRules(now: Date = new Date()): Promise<HeartbeatRule[]> {
    const due = await this.repository.findDue(now);
    return due.map(cloneRule);
  }
}

export const heartbeatRuleService = new HeartbeatRuleService();
