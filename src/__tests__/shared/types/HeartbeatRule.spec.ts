import { describe, expect, it } from 'vitest';

import type { HeartbeatRule } from '../../../shared/types/HeartbeatRule.js';

describe('HeartbeatRule type fields', () => {
  it('supports optional actionType and payload fields', () => {
    const rule: HeartbeatRule = {
      id: 'rule-1',
      userId: 'merchant-1',
      trigger: 'poll',
      intervalMs: 60000,
      action: 'Run internal operation',
      actionType: 'operation',
      payload: {
        operation: 'sync_inventory',
        source: 'erp',
      },
      status: 'active',
      createdAt: '2026-03-01T00:00:00.000Z',
    };

    expect(rule.actionType).toBe('operation');
    expect(rule.payload).toEqual({
      operation: 'sync_inventory',
      source: 'erp',
    });
  });
});
