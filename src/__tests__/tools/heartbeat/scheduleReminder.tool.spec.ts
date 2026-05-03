import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { HeartbeatRuleService } from '../../../infrastructure/persistence/services/HeartbeatRuleService.js';
import {
  scheduleReminderParamsSchema,
  scheduleReminderTool,
} from '../../../tools/heartbeat/scheduleReminder.tool.js';
import { createInMemoryRuleStore } from '../../helpers/heartbeatStoreFixture.js';

describe('schedule_reminder tool', () => {
  const userId = 'merchant-123';
  type ScheduleReminderInvoker = {
    invoke: (
      args: { context: Record<string, unknown> },
      rawParams: string
    ) => Promise<Record<string, unknown>>;
  };
  const invokableScheduleReminderTool = scheduleReminderTool as unknown as ScheduleReminderInvoker;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const invoke = async (
    params: Record<string, unknown>,
    context: Record<string, unknown>
  ) => {
    return invokableScheduleReminderTool.invoke({ context }, JSON.stringify(params));
  };

  it('creates a cron reminder rule for the current user', async () => {
    vi.setSystemTime(new Date('2026-03-01T08:00:00.000Z'));

    const heartbeatRuleService = new HeartbeatRuleService(createInMemoryRuleStore());

    const result = await invoke(
      {
        action: 'Send me a weekly recap every Monday',
        trigger: 'cron',
        schedule: '0 9 * * 1',
        intervalMs: null,
      },
      { userId, heartbeatRuleService }
    );

    expect(result.success).toBe(true);
    const rules = await heartbeatRuleService.getRules(userId);
    expect(rules).toHaveLength(1);
    expect(rules[0]?.trigger).toBe('cron');
    expect(rules[0]?.timeZone).toBe('UTC');
    expect(rules[0]?.actionType).toBe('reminder');
    expect(rules[0]?.nextFireAt).toBeTruthy();
  });

  it('accepts ISO-like local datetime schedules and normalizes to runnable nextFireAt', async () => {
    vi.setSystemTime(new Date('2026-03-12T15:23:00.000Z'));

    const heartbeatRuleService = new HeartbeatRuleService(createInMemoryRuleStore());
    const brazilUserId = '5511991604758';

    const result = await invoke(
      {
        action: 'Lembrar de montar teste',
        trigger: 'cron',
        schedule: '2026-03-12T12:30:00',
        intervalMs: null,
      },
      { userId: brazilUserId, heartbeatRuleService }
    );

    expect(result.success).toBe(true);
    const rules = await heartbeatRuleService.getRules(brazilUserId);
    expect(rules).toHaveLength(1);
    expect(rules[0]?.schedule).toBe('2026-03-12T15:30:00.000Z');
    expect(rules[0]?.nextFireAt).toBe('2026-03-12T15:30:00.000Z');
  });

  it('returns an error when cron trigger has no schedule', async () => {
    const heartbeatRuleService = new HeartbeatRuleService(createInMemoryRuleStore());

    const result = await invoke(
      {
        action: 'Check sales',
        trigger: 'cron',
        schedule: null,
        intervalMs: null,
      },
      { userId, heartbeatRuleService }
    );

    expect(result.success).toBe(false);
    expect(result.error).toBe('INVALID_HEARTBEAT_RULE');
  });

  it('returns an error when cron schedule is not parseable', async () => {
    const heartbeatRuleService = new HeartbeatRuleService(createInMemoryRuleStore());

    const result = await invoke(
      {
        action: 'Check sales',
        trigger: 'cron',
        schedule: 'today around lunch',
        intervalMs: null,
      },
      { userId, heartbeatRuleService }
    );

    expect(result.success).toBe(false);
    expect(result.error).toBe('INVALID_HEARTBEAT_RULE');
  });

  it('creates a poll reminder rule when interval is provided', async () => {
    vi.setSystemTime(new Date('2026-03-01T08:00:00.000Z'));

    const heartbeatRuleService = new HeartbeatRuleService(createInMemoryRuleStore());

    const result = await invoke(
      {
        action: 'Alert me if I have not registered any sales today',
        trigger: 'poll',
        schedule: null,
        intervalMs: 120000,
      },
      { userId, heartbeatRuleService }
    );

    expect(result.success).toBe(true);
    const rules = await heartbeatRuleService.getRules(userId);
    expect(rules).toHaveLength(1);
    expect(rules[0]?.intervalMs).toBe(120000);
    expect(rules[0]?.actionType).toBe('reminder');
    expect(rules[0]?.nextFireAt).toBe('2026-03-01T08:02:00.000Z');
  });

  it('creates a report rule with payload context', async () => {
    vi.setSystemTime(new Date('2026-03-01T08:00:00.000Z'));

    const heartbeatRuleService = new HeartbeatRuleService(createInMemoryRuleStore());
    const payload = {
      reportType: 'sales_summary',
      periodDays: '7',
    };

    const result = await invoke(
      {
        action: 'Generate my weekly summary report',
        trigger: 'cron',
        schedule: '0 9 * * 1',
        intervalMs: null,
        actionType: 'report',
        payload,
      },
      { userId, heartbeatRuleService }
    );

    expect(result.success).toBe(true);
    const rules = await heartbeatRuleService.getRules(userId);
    expect(rules).toHaveLength(1);
    expect(rules[0]?.actionType).toBe('report');
    expect(rules[0]?.payload).toEqual(payload);
  });

  it('creates an operation rule with payload context', async () => {
    vi.setSystemTime(new Date('2026-03-01T08:00:00.000Z'));

    const heartbeatRuleService = new HeartbeatRuleService(createInMemoryRuleStore());
    const payload = {
      operation: 'sync_inventory',
      source: 'erp',
    };

    const result = await invoke(
      {
        action: 'Run inventory sync operation',
        trigger: 'poll',
        schedule: null,
        intervalMs: 60000,
        actionType: 'operation',
        payload,
      },
      { userId, heartbeatRuleService }
    );

    expect(result.success).toBe(true);
    const rules = await heartbeatRuleService.getRules(userId);
    expect(rules).toHaveLength(1);
    expect(rules[0]?.actionType).toBe('operation');
    expect(rules[0]?.payload).toEqual(payload);
  });

  it('exports an OpenAI-compatible payload schema for function tools', () => {
    const jsonSchema = z.toJSONSchema(scheduleReminderParamsSchema) as {
      properties?: Record<string, unknown>;
    };
    const payloadSchema = jsonSchema.properties?.payload as
      | { anyOf?: Array<{ type?: string; additionalProperties?: { type?: string }; propertyNames?: unknown }> }
      | undefined;

    expect(payloadSchema).toBeDefined();
    const objectBranch = payloadSchema?.anyOf?.find((branch) => branch.type === 'object');
    expect(objectBranch).toBeDefined();
    expect(objectBranch?.additionalProperties?.type).toBe('string');
    expect(objectBranch && 'propertyNames' in objectBranch).toBe(false);
  });
});
