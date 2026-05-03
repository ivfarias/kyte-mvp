import { describe, expect, it, vi } from 'vitest';

import {
  HeartbeatRuleRepository,
  type HeartbeatRuleUpdates,
} from '../../../../infrastructure/persistence/repositories/HeartbeatRuleRepository.js';
import type { HeartbeatRule } from '../../../../shared/types/HeartbeatRule.js';

type RuleDocument = HeartbeatRule & { _id?: string };
type RuleFilter = Record<string, unknown>;
type RuleCollectionLike = Awaited<ReturnType<HeartbeatRuleRepository['collectionFactory']>>;

function buildRule(overrides: Partial<HeartbeatRule> = {}): HeartbeatRule {
  return {
    id: overrides.id ?? 'rule-1',
    userId: overrides.userId ?? 'merchant-1',
    trigger: overrides.trigger ?? 'poll',
    schedule: overrides.schedule,
    intervalMs: overrides.intervalMs ?? 60_000,
    eventName: overrides.eventName,
    condition: overrides.condition,
    action: overrides.action ?? 'Ping merchant',
    actionType: overrides.actionType,
    payload: overrides.payload,
    status: overrides.status ?? 'active',
    createdAt: overrides.createdAt ?? '2026-03-01T00:00:00.000Z',
    lastFiredAt: overrides.lastFiredAt,
    nextFireAt: overrides.nextFireAt,
  };
}

function createCollectionMock(seed: RuleDocument[] = []) {
  const documents: RuleDocument[] = seed.map((doc) => ({ ...doc }));

  const matchDocument = (document: RuleDocument, filter: RuleFilter): boolean => {
    const orFilters = Array.isArray(filter.$or) ? (filter.$or as RuleFilter[]) : null;
    if (orFilters) {
      const rest: RuleFilter = { ...filter };
      delete rest.$or;
      const orMatch = orFilters.some((subFilter) => matchDocument(document, subFilter));
      if (!orMatch) return false;
      if (Object.keys(rest).length === 0) return true;
      return matchDocument(document, rest);
    }

    return Object.entries(filter).every(([key, expected]) => {
      if (expected && typeof expected === 'object' && '$lte' in expected) {
        const value = (document as Record<string, unknown>)[key];
        const threshold = (expected as { $lte?: unknown }).$lte;
        return typeof value === 'string' && typeof threshold === 'string' && value <= threshold;
      }
      if (expected && typeof expected === 'object' && '$exists' in expected) {
        const hasKey = Object.prototype.hasOwnProperty.call(document, key);
        return (expected as { $exists?: unknown }).$exists ? hasKey : !hasKey;
      }
      return (document as Record<string, unknown>)[key] === expected;
    });
  };

  const applyUpdate = (document: RuleDocument, update: { $set?: Record<string, unknown>; $unset?: Record<string, unknown> }) => {
    if (update.$set) {
      for (const [key, value] of Object.entries(update.$set)) {
        (document as Record<string, unknown>)[key] = value;
      }
    }
    if (update.$unset) {
      for (const key of Object.keys(update.$unset)) {
        delete (document as Record<string, unknown>)[key];
      }
    }
  };

  return {
    createIndex: vi.fn().mockResolvedValue('status_nextFireAt_idx'),
    insertOne: vi.fn().mockImplementation(async (doc: RuleDocument) => {
      documents.push({ ...doc, _id: String(documents.length + 1) });
      return { acknowledged: true, insertedId: String(documents.length) };
    }),
    find: vi.fn().mockImplementation((filter: RuleFilter) => {
      const filtered = documents.filter((document) => matchDocument(document, filter));
      const sorted = [...filtered];
      return {
        sort: (sortSpec?: Record<string, 1 | -1>) => {
          if (sortSpec && Object.keys(sortSpec).length > 0) {
            const [field, direction] = Object.entries(sortSpec)[0] as [string, 1 | -1];
            sorted.sort((a, b) => {
              const av = String((a as Record<string, unknown>)[field] ?? '');
              const bv = String((b as Record<string, unknown>)[field] ?? '');
              return direction === 1 ? av.localeCompare(bv) : bv.localeCompare(av);
            });
          }
          return {
            limit: (limitValue: number) => ({
              toArray: async () => sorted.slice(0, limitValue).map((doc) => ({ ...doc })),
            }),
            toArray: async () => sorted.map((doc) => ({ ...doc })),
          };
        },
      };
    }),
    updateOne: vi.fn().mockImplementation(async (
      filter: RuleFilter,
      update: { $set?: Record<string, unknown>; $unset?: Record<string, unknown> }
    ) => {
      const target = documents.find((document) => matchDocument(document, filter));
      if (!target) return { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
      applyUpdate(target, update);
      return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
    }),
    deleteOne: vi.fn().mockImplementation(async (filter: RuleFilter) => {
      const index = documents.findIndex((document) => matchDocument(document, filter));
      if (index === -1) return { acknowledged: true, deletedCount: 0 };
      documents.splice(index, 1);
      return { acknowledged: true, deletedCount: 1 };
    }),
    findOne: vi.fn().mockImplementation(async (filter: RuleFilter) => {
      const found = documents.find((document) => matchDocument(document, filter));
      return found ? { ...found } : null;
    }),
    docs: documents,
  };
}

describe('HeartbeatRuleRepository', () => {
  it('inserts and lists rules for a user', async () => {
    const collection = createCollectionMock();
    const repository = new HeartbeatRuleRepository({
      collectionFactory: async () => collection as unknown as RuleCollectionLike,
    });

    const created = await repository.insert(buildRule({ id: 'rule-a', userId: 'merchant-1' }));
    const fetched = await repository.findByUserId('merchant-1');

    expect(created.id).toBe('rule-a');
    expect(fetched).toHaveLength(1);
    expect(fetched[0]?.id).toBe('rule-a');
    expect(fetched[0]).not.toHaveProperty('_id');
  });

  it('returns due rules sorted by nextFireAt', async () => {
    const collection = createCollectionMock([
      { ...buildRule({ id: 'future', nextFireAt: '2026-03-01T10:02:00.000Z' }) },
      { ...buildRule({ id: 'due-2', nextFireAt: '2026-03-01T10:01:00.000Z' }) },
      { ...buildRule({ id: 'due-1', nextFireAt: '2026-03-01T10:00:00.000Z' }) },
      { ...buildRule({ id: 'paused', status: 'paused', nextFireAt: '2026-03-01T09:59:00.000Z' }) },
    ]);
    const repository = new HeartbeatRuleRepository({
      collectionFactory: async () => collection as unknown as RuleCollectionLike,
    });

    const due = await repository.findDue(new Date('2026-03-01T10:01:00.000Z'));
    expect(due.map((rule) => rule.id)).toEqual(['due-1', 'due-2']);
  });

  it('updates lastFiredAt/nextFireAt after fire', async () => {
    const collection = createCollectionMock([
      {
        ...buildRule({
          id: 'rule-1',
          userId: 'merchant-1',
          nextFireAt: '2026-03-01T10:00:00.000Z',
        }),
      },
    ]);
    const repository = new HeartbeatRuleRepository({
      collectionFactory: async () => collection as unknown as RuleCollectionLike,
    });

    await repository.updateAfterFire('merchant-1', 'rule-1', '2026-03-01T10:00:00.000Z', '2026-03-01T10:05:00.000Z');
    const updated = await repository.findByUserId('merchant-1');

    expect(updated[0]?.lastFiredAt).toBe('2026-03-01T10:00:00.000Z');
    expect(updated[0]?.nextFireAt).toBe('2026-03-01T10:05:00.000Z');
  });

  it('updates after fire by user + id scope pair', async () => {
    const collection = createCollectionMock([
      {
        ...buildRule({
          id: 'shared-id',
          userId: 'merchant-1',
          nextFireAt: '2026-03-01T10:00:00.000Z',
        }),
      },
      {
        ...buildRule({
          id: 'shared-id',
          userId: 'merchant-2',
          nextFireAt: '2026-03-01T10:00:00.000Z',
        }),
      },
    ]);
    const repository = new HeartbeatRuleRepository({
      collectionFactory: async () => collection as unknown as RuleCollectionLike,
    });

    await repository.updateAfterFire(
      'merchant-1',
      'shared-id',
      '2026-03-01T10:00:00.000Z',
      '2026-03-01T10:05:00.000Z'
    );

    const updatedMerchantOne = await repository.findByUserId('merchant-1');
    const unchangedMerchantTwo = await repository.findByUserId('merchant-2');

    expect(updatedMerchantOne[0]?.lastFiredAt).toBe('2026-03-01T10:00:00.000Z');
    expect(updatedMerchantOne[0]?.nextFireAt).toBe('2026-03-01T10:05:00.000Z');
    expect(unchangedMerchantTwo[0]?.lastFiredAt).toBeUndefined();
  });

  it('deletes rules by user + id pair', async () => {
    const collection = createCollectionMock([
      { ...buildRule({ id: 'rule-1', userId: 'merchant-1' }) },
      { ...buildRule({ id: 'rule-1', userId: 'merchant-2' }) },
    ]);
    const repository = new HeartbeatRuleRepository({
      collectionFactory: async () => collection as unknown as RuleCollectionLike,
    });

    const deleted = await repository.delete('merchant-1', 'rule-1');
    const remainingMerchantOne = await repository.findByUserId('merchant-1');
    const remainingMerchantTwo = await repository.findByUserId('merchant-2');

    expect(deleted).toBe(true);
    expect(remainingMerchantOne).toHaveLength(0);
    expect(remainingMerchantTwo).toHaveLength(1);
  });

  it('updates a specific rule and returns the updated model', async () => {
    const collection = createCollectionMock([
      { ...buildRule({ id: 'rule-1', userId: 'merchant-1', nextFireAt: '2026-03-01T10:00:00.000Z' }) },
    ]);
    const repository = new HeartbeatRuleRepository({
      collectionFactory: async () => collection as unknown as RuleCollectionLike,
    });

    const updates: HeartbeatRuleUpdates = {
      status: 'paused',
      nextFireAt: undefined,
    };

    const updated = await repository.update('merchant-1', 'rule-1', updates);

    expect(updated?.status).toBe('paused');
    expect(updated?.nextFireAt).toBeUndefined();
    expect(updated?.id).toBe('rule-1');
  });

  it('round-trips actionType and payload fields through persistence', async () => {
    const collection = createCollectionMock();
    const repository = new HeartbeatRuleRepository({
      collectionFactory: async () => collection as unknown as RuleCollectionLike,
    });

    await repository.insert(
      buildRule({
        id: 'typed-rule',
        userId: 'merchant-1',
        actionType: 'report',
        payload: {
          reportType: 'daily',
          includeReturns: false,
        },
      })
    );

    const fetched = await repository.findByUserId('merchant-1');
    expect(fetched).toHaveLength(1);
    expect(fetched[0]?.actionType).toBe('report');
    expect(fetched[0]?.payload).toEqual({
      reportType: 'daily',
      includeReturns: false,
    });
  });

  it('updates and unsets actionType/payload fields', async () => {
    const collection = createCollectionMock([
      {
        ...buildRule({
          id: 'rule-typed-update',
          userId: 'merchant-1',
          actionType: 'operation',
          payload: { operation: 'sync_products' },
        }),
      },
    ]);
    const repository = new HeartbeatRuleRepository({
      collectionFactory: async () => collection as unknown as RuleCollectionLike,
    });

    const updated = await repository.update('merchant-1', 'rule-typed-update', {
      actionType: 'report',
      payload: { reportType: 'weekly' },
    });

    expect(updated?.actionType).toBe('report');
    expect(updated?.payload).toEqual({ reportType: 'weekly' });

    const unset = await repository.update('merchant-1', 'rule-typed-update', {
      actionType: undefined,
      payload: undefined,
    });

    expect(unset?.actionType).toBeUndefined();
    expect(unset?.payload).toBeUndefined();
  });

});
