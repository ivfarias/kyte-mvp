import { describe, it, expect, vi, beforeEach } from 'vitest';
import { HeartbeatRuleRepository } from '../../../../infrastructure/persistence/repositories/HeartbeatRuleRepository.js';

vi.mock('../../../../infrastructure/db/prisma.js', () => {
  const mockFindMany = vi.fn();
  const mockCreate = vi.fn();
  const mockUpdate = vi.fn();
  return {
    prisma: {
      heartbeatRule: {
        create: mockCreate,
        findMany: mockFindMany,
        update: mockUpdate,
      },
    },
    _mockFindMany: mockFindMany,
    _mockCreate: mockCreate,
    _mockUpdate: mockUpdate,
  };
});

import { prisma } from '../../../../infrastructure/db/prisma.js';

function mockPrisma() {
  return prisma as unknown as {
    heartbeatRule: {
      create: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
  };
}

describe('HeartbeatRuleRepository (Prisma)', () => {
  let repo: HeartbeatRuleRepository;

  beforeEach(() => {
    repo = new HeartbeatRuleRepository();
    vi.clearAllMocks();
  });

  it('create stores a heartbeat rule', async () => {
    const rule = { id: 'rule-1', tenantId: 't_1', wid: 'w_1', cronExpr: '*/5 * * * *', message: 'Ping', active: true };
    mockPrisma().heartbeatRule.create.mockResolvedValue(rule);
    const result = await repo.create('t_1', 'w_1', '*/5 * * * *', 'Ping');
    expect(result.id).toBe('rule-1');
  });

  it('findByTenantAndWid returns active rules for tenant+wid', async () => {
    const rules = [
      { id: 'rule-1', tenantId: 't_1', wid: 'w_1', cronExpr: '*/5 * * * *', message: 'Ping', active: true },
    ];
    mockPrisma().heartbeatRule.findMany.mockResolvedValue(rules);
    const result = await repo.findByTenantAndWid('t_1', 'w_1');
    expect(result).toHaveLength(1);
  });

  it('delete soft-deletes by setting active=false', async () => {
    mockPrisma().heartbeatRule.update.mockResolvedValue({ id: 'rule-1', active: false });
    await repo.delete('rule-1');
    expect(mockPrisma().heartbeatRule.update).toHaveBeenCalledWith({
      where: { id: 'rule-1' },
      data: { active: false },
    });
  });
});
