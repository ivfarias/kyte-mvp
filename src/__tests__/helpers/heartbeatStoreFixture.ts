import type { HeartbeatRule } from '../../shared/types/HeartbeatRule.js';
import type { HeartbeatRuleStore } from '../../infrastructure/persistence/services/HeartbeatRuleService.js';
import type { HeartbeatRuleUpdates } from '../../infrastructure/persistence/repositories/HeartbeatRuleRepository.js';

export function createInMemoryRuleStore(): HeartbeatRuleStore {
  const rules = new Map<string, HeartbeatRule[]>();

  const clone = (rule: HeartbeatRule): HeartbeatRule => ({ ...rule });

  const resolveRule = (userId: string, ruleId: string): HeartbeatRule | null => {
    const userRules = rules.get(userId) ?? [];
    return userRules.find((rule) => rule.id === ruleId) ?? null;
  };

  const applyUpdates = (rule: HeartbeatRule, updates: HeartbeatRuleUpdates): HeartbeatRule => ({
    ...rule,
    ...updates,
    id: rule.id,
    userId: rule.userId,
    createdAt: rule.createdAt,
  });

  return {
    async insert(rule: HeartbeatRule): Promise<HeartbeatRule> {
      const userRules = rules.get(rule.userId) ?? [];
      userRules.push(clone(rule));
      rules.set(rule.userId, userRules);
      return clone(rule);
    },
    async findDue(now: Date): Promise<HeartbeatRule[]> {
      const nowMs = now.getTime();
      const due: HeartbeatRule[] = [];
      for (const userRules of rules.values()) {
        for (const rule of userRules) {
          if (rule.status !== 'active' || !rule.nextFireAt) continue;
          const parsed = Date.parse(rule.nextFireAt);
          if (Number.isNaN(parsed) || parsed > nowMs) continue;
          due.push(clone(rule));
        }
      }
      return due;
    },
    async updateAfterFire(
      userId: string,
      id: string,
      lastFiredAt: string,
      nextFireAt?: string,
      status?: HeartbeatRule['status']
    ): Promise<void> {
      const userRules = rules.get(userId) ?? [];
      const rule = userRules.find((entry) => entry.id === id);
      if (!rule) return;
      const updated = {
        ...rule,
        lastFiredAt,
        ...(typeof nextFireAt === 'string' ? { nextFireAt } : { nextFireAt: undefined }),
        ...(status ? { status } : {}),
      };
      rules.set(userId, userRules.map((entry) => (entry.id === id ? updated : entry)));
    },
    async findByUserId(userId: string): Promise<HeartbeatRule[]> {
      return (rules.get(userId) ?? []).map(clone);
    },
    async delete(userId: string, id: string): Promise<boolean> {
      const userRules = rules.get(userId) ?? [];
      const nextRules = userRules.filter((rule) => rule.id !== id);
      if (nextRules.length === userRules.length) return false;
      if (nextRules.length === 0) {
        rules.delete(userId);
      } else {
        rules.set(userId, nextRules);
      }
      return true;
    },
    async update(userId: string, id: string, updates: HeartbeatRuleUpdates): Promise<HeartbeatRule | null> {
      const current = resolveRule(userId, id);
      if (!current) return null;
      const next = applyUpdates(current, updates);
      const userRules = rules.get(userId) ?? [];
      rules.set(
        userId,
        userRules.map((rule) => (rule.id === id ? next : rule))
      );
      return clone(next);
    },
  };
}
