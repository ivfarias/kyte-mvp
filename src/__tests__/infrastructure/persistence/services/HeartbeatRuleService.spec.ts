import { describe, expect, it, vi } from 'vitest';

import { HeartbeatRuleService } from '../../../../infrastructure/persistence/services/HeartbeatRuleService.js';
import type { HeartbeatRule } from '../../../../shared/types/HeartbeatRule.js';
import { createInMemoryRuleStore } from '../../../helpers/heartbeatStoreFixture.js';

function makeRule(overrides: Partial<HeartbeatRule> = {}): HeartbeatRule {
  return {
    id: overrides.id ?? 'rule-1',
    userId: overrides.userId ?? 'user-1',
    trigger: overrides.trigger ?? 'poll',
    intervalMs: overrides.intervalMs ?? 60_000,
    action: overrides.action ?? 'Ping merchant',
    status: overrides.status ?? 'active',
    createdAt: overrides.createdAt ?? '2026-03-01T00:00:00.000Z',
    nextFireAt: overrides.nextFireAt,
    schedule: overrides.schedule,
    eventName: overrides.eventName,
    condition: overrides.condition,
    lastFiredAt: overrides.lastFiredAt,
  };
}

describe('HeartbeatRuleService', () => {

  it('adds and retrieves rules by user', async () => {
    const service = new HeartbeatRuleService(createInMemoryRuleStore());

    await service.addRule('merchant-1', makeRule({ id: 'a', userId: 'ignored-user' }));
    await service.addRule('merchant-2', makeRule({ id: 'b', userId: 'ignored-user' }));

    const userOneRules = await service.getRules('merchant-1');
    const userTwoRules = await service.getRules('merchant-2');

    expect(userOneRules).toHaveLength(1);
    expect(userOneRules[0]?.userId).toBe('merchant-1');
    expect(userTwoRules).toHaveLength(1);
    expect(userTwoRules[0]?.id).toBe('b');
  });

  it('deletes a rule by id for a given user', async () => {
    const service = new HeartbeatRuleService(createInMemoryRuleStore());
    await service.addRule('merchant-1', makeRule({ id: 'delete-me' }));

    expect(await service.deleteRule('merchant-1', 'delete-me')).toBe(true);
    expect(await service.getRules('merchant-1')).toEqual([]);
    expect(await service.deleteRule('merchant-1', 'missing')).toBe(false);
  });

  it('returns only active rules that are due', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-01T10:00:00.000Z'));

    const service = new HeartbeatRuleService(createInMemoryRuleStore());
    await service.addRule(
      'merchant-1',
      makeRule({
        id: 'due-active',
        nextFireAt: '2026-03-01T09:59:00.000Z',
        status: 'active',
      })
    );
    await service.addRule(
      'merchant-1',
      makeRule({
        id: 'future-active',
        nextFireAt: '2026-03-01T10:01:00.000Z',
        status: 'active',
      })
    );
    await service.addRule(
      'merchant-2',
      makeRule({
        id: 'due-paused',
        nextFireAt: '2026-03-01T09:58:00.000Z',
        status: 'paused',
      })
    );

    const due = await service.getDueRules();
    expect(due.map((rule) => rule.id)).toEqual(['due-active']);

    vi.useRealTimers();
  });
});
