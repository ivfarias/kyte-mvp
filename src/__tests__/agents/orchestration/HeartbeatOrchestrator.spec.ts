import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  HeartbeatOrchestrator,
  computeNextFireAtForRule,
} from '../../../agents/orchestration/HeartbeatOrchestrator.js';
import { HeartbeatRuleService } from '../../../infrastructure/persistence/services/HeartbeatRuleService.js';
import type { HeartbeatRule } from '../../../shared/types/HeartbeatRule.js';
import { createInMemoryRuleStore } from '../../helpers/heartbeatStoreFixture.js';

function createRule(overrides: Partial<HeartbeatRule>): HeartbeatRule {
  return {
    id: overrides.id ?? 'rule-1',
    userId: overrides.userId ?? 'merchant-1',
    trigger: overrides.trigger ?? 'poll',
    intervalMs: overrides.intervalMs ?? 60_000,
    timeZone: overrides.timeZone,
    action: overrides.action ?? 'Check your sales now',
    status: overrides.status ?? 'active',
    createdAt: overrides.createdAt ?? '2026-03-01T00:00:00.000Z',
    nextFireAt: overrides.nextFireAt,
    schedule: overrides.schedule,
    eventName: overrides.eventName,
    condition: overrides.condition,
    actionType: overrides.actionType,
    payload: overrides.payload,
    lastFiredAt: overrides.lastFiredAt,
  };
}

describe('HeartbeatOrchestrator.tick', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('fires due rules and updates lastFiredAt/nextFireAt', async () => {
    vi.setSystemTime(new Date('2026-03-01T09:00:00.000Z'));

    const service = new HeartbeatRuleService(createInMemoryRuleStore());
    await service.addRule(
      'merchant-1',
      createRule({
        id: 'due-rule',
        trigger: 'poll',
        intervalMs: 300_000,
        nextFireAt: '2026-03-01T08:59:00.000Z',
      })
    );

    const send = vi.fn().mockResolvedValue(undefined);
    const orchestrator = new HeartbeatOrchestrator(service, send);

    const fired = await orchestrator.tick();

    expect(fired).toBe(1);
    expect(send).toHaveBeenCalledWith(
      'merchant-1',
      expect.objectContaining({
        action: 'Check your sales now',
        actionType: 'reminder',
      }),
      expect.objectContaining({ id: 'due-rule' })
    );
    const updated = (await service.getRules('merchant-1'))[0];
    expect(updated?.lastFiredAt).toBe('2026-03-01T09:00:00.000Z');
    expect(updated?.nextFireAt).toBe('2026-03-01T09:05:00.000Z');
  });

  it('skips future or paused rules', async () => {
    vi.setSystemTime(new Date('2026-03-01T09:00:00.000Z'));

    const service = new HeartbeatRuleService(createInMemoryRuleStore());
    await service.addRule(
      'merchant-1',
      createRule({
        id: 'future-active',
        nextFireAt: '2026-03-01T09:10:00.000Z',
      })
    );
    await service.addRule(
      'merchant-1',
      createRule({
        id: 'due-paused',
        status: 'paused',
        nextFireAt: '2026-03-01T08:59:00.000Z',
      })
    );

    const send = vi.fn().mockResolvedValue(undefined);
    const orchestrator = new HeartbeatOrchestrator(service, send);

    const fired = await orchestrator.tick();

    expect(fired).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it('appends serialized payload context for report action type', async () => {
    vi.setSystemTime(new Date('2026-03-01T09:00:00.000Z'));

    const service = new HeartbeatRuleService(createInMemoryRuleStore());
    await service.addRule(
      'merchant-1',
      createRule({
        id: 'report-rule',
        trigger: 'poll',
        intervalMs: 300_000,
        nextFireAt: '2026-03-01T08:59:00.000Z',
        actionType: 'report',
        payload: {
          reportType: 'weekly_sales',
          includeRefunds: true,
        },
      })
    );

    const send = vi.fn().mockResolvedValue(undefined);
    const orchestrator = new HeartbeatOrchestrator(service, send);
    const fired = await orchestrator.tick();

    expect(fired).toBe(1);
    expect(send).toHaveBeenCalledWith(
      'merchant-1',
      expect.objectContaining({
        action: `Check your sales now\n\nPayload context (structured data for this execution):\n${JSON.stringify(
          {
            reportType: 'weekly_sales',
            includeRefunds: true,
          },
          null,
          2
        )}`,
        actionType: 'report',
        payload: {
          reportType: 'weekly_sales',
          includeRefunds: true,
        },
      }),
      expect.objectContaining({ id: 'report-rule', actionType: 'report' })
    );
  });

  it('keeps action unchanged when actionType is undefined (backward compatibility)', async () => {
    vi.setSystemTime(new Date('2026-03-01T09:00:00.000Z'));

    const service = new HeartbeatRuleService(createInMemoryRuleStore());
    await service.addRule(
      'merchant-1',
      createRule({
        id: 'legacy-rule',
        trigger: 'poll',
        intervalMs: 300_000,
        nextFireAt: '2026-03-01T08:59:00.000Z',
        actionType: undefined,
      })
    );

    const send = vi.fn().mockResolvedValue(undefined);
    const orchestrator = new HeartbeatOrchestrator(service, send);
    const fired = await orchestrator.tick();

    expect(fired).toBe(1);
    expect(send).toHaveBeenCalledWith(
      'merchant-1',
      expect.objectContaining({
        action: 'Check your sales now',
        actionType: 'reminder',
      }),
      expect.objectContaining({ id: 'legacy-rule', actionType: undefined })
    );
  });

  it('passes operation rules so caller can run fire-and-forget forwarding', async () => {
    vi.setSystemTime(new Date('2026-03-01T09:00:00.000Z'));

    const service = new HeartbeatRuleService(createInMemoryRuleStore());
    await service.addRule(
      'merchant-1',
      createRule({
        id: 'operation-rule',
        trigger: 'poll',
        intervalMs: 300_000,
        nextFireAt: '2026-03-01T08:59:00.000Z',
        actionType: 'operation',
      })
    );

    const processMessage = vi.fn().mockResolvedValue('operation completed');
    const forwardToUser = vi.fn().mockResolvedValue(undefined);
    const send = vi.fn().mockImplementation(async (_userId: string, execution: { action: string }, rule: HeartbeatRule) => {
      const response = await processMessage(execution.action);
      if (rule.actionType === 'operation') {
        return;
      }
      if (response?.trim()) {
        await forwardToUser(response);
      }
    });

    const orchestrator = new HeartbeatOrchestrator(service, send);
    const fired = await orchestrator.tick();

    expect(fired).toBe(1);
    expect(send).toHaveBeenCalledWith(
      'merchant-1',
      expect.objectContaining({
        action: 'Check your sales now',
        actionType: 'operation',
      }),
      expect.objectContaining({ id: 'operation-rule', actionType: 'operation' })
    );
    expect(processMessage).toHaveBeenCalledTimes(1);
    expect(forwardToUser).not.toHaveBeenCalled();
  });

  it('marks absolute one-shot cron schedules as completed after fire', async () => {
    vi.setSystemTime(new Date('2026-03-01T09:00:00.000Z'));

    const service = new HeartbeatRuleService(createInMemoryRuleStore());
    await service.addRule(
      'merchant-1',
      createRule({
        id: 'absolute-once',
        trigger: 'cron',
        intervalMs: undefined,
        schedule: '2026-03-01T09:00:00.000Z',
        timeZone: 'UTC',
        nextFireAt: '2026-03-01T08:59:00.000Z',
      })
    );

    const send = vi.fn().mockResolvedValue(undefined);
    const orchestrator = new HeartbeatOrchestrator(service, send);

    const fired = await orchestrator.tick();

    expect(fired).toBe(1);
    const updated = (await service.getRules('merchant-1'))[0];
    expect(updated?.status).toBe('completed');
    expect(updated?.nextFireAt).toBeUndefined();
  });

  // Regression: previously tick() had no try/catch around send(), so when send() rejected,
  // updateAfterFire was never called and the rule's lastFiredAt/nextFireAt were left stale.
  // This test verifies updateAfterFire is called even when send() throws.
  it('calls updateAfterFire even when send() rejects (regression for silent self-fix)', async () => {
    vi.setSystemTime(new Date('2026-03-01T09:00:00.000Z'));

    const service = new HeartbeatRuleService(createInMemoryRuleStore());
    await service.addRule(
      'merchant-1',
      createRule({
        id: 'failing-rule',
        trigger: 'poll',
        intervalMs: 300_000,
        nextFireAt: '2026-03-01T08:59:00.000Z',
      })
    );

    const send = vi.fn().mockRejectedValue(new Error('delivery failed'));
    const orchestrator = new HeartbeatOrchestrator(service, send);

    const fired = await orchestrator.tick();

    // send() failed but was handled — Promise.allSettled still marks it fulfilled
    // because the catch block resolved the promise. The rule is still considered
    // "fired" by the orchestrator (fired=1), but lastFiredAt must be set so the
    // rule does not fire again on the next tick.
    expect(fired).toBe(1);
    // updateAfterFire must have been called so lastFiredAt is not left null
    const updated = (await service.getRules('merchant-1'))[0];
    expect(updated?.lastFiredAt).toBe('2026-03-01T09:00:00.000Z');
  });
});

describe('computeNextFireAtForRule', () => {
  it('supports absolute local datetime schedule using rule timezone', () => {
    const now = new Date('2026-03-12T15:23:00.000Z');
    const rule = createRule({
      trigger: 'cron',
      intervalMs: undefined,
      schedule: '2026-03-12T12:30:00',
      timeZone: 'America/Sao_Paulo',
    });

    const next = computeNextFireAtForRule(rule, now);

    expect(next).toBe('2026-03-12T15:30:00.000Z');
  });
});

describe('computeNextFireAtForRule timezone handling', () => {
  it('uses rule timezone for cron schedules', () => {
    const now = new Date('2026-03-03T19:41:41.440Z');
    const rule = createRule({
      trigger: 'cron',
      schedule: '0 17 * * *',
      intervalMs: undefined,
      userId: '5511991604758',
      timeZone: 'America/Sao_Paulo',
    });

    const next = computeNextFireAtForRule(rule, now);
    expect(next).toBe('2026-03-03T20:00:00.000Z');
  });

  it('falls back to user locale timezone when rule timezone is missing', () => {
    const now = new Date('2026-03-03T19:41:41.440Z');
    const rule = createRule({
      trigger: 'cron',
      schedule: '0 17 * * *',
      intervalMs: undefined,
      userId: '5511991604758',
      timeZone: undefined,
    });

    const next = computeNextFireAtForRule(rule, now);
    expect(next).toBe('2026-03-03T20:00:00.000Z');
  });
});
