import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TenantRepository } from '../../infrastructure/persistence/repositories/TenantRepository.js';

// Must be top-level so vitest can hoist the mock factory
vi.mock('../../infrastructure/db/prisma.js', () => ({
  prisma: {
    tenant: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { prisma } from '../../infrastructure/db/prisma.js';

describe('TenantRepository', () => {
  let repo: TenantRepository;

  beforeEach(() => {
    repo = new TenantRepository();
    vi.clearAllMocks();
  });

  it('findByPhoneNumberId returns null when not found', async () => {
    mockPrisma().tenant.findUnique.mockResolvedValue(null);
    const result = await repo.findByPhoneNumberId('unknown');
    expect(result).toBeNull();
  });

  it('findByPhoneNumberId returns tenant when found', async () => {
    const tenant = { id: 't_1', phoneNumberId: 'pn_1', businessName: 'Test Co' };
    mockPrisma().tenant.findUnique.mockResolvedValue(tenant);
    const result = await repo.findByPhoneNumberId('pn_1');
    expect(result).toEqual(tenant);
  });

  it('create stores and returns tenant', async () => {
    const input = { phoneNumberId: 'pn_2', whatsappNumber: '5511999999999', businessName: 'Acme' };
    const stored = { id: 't_2', ...input, businessType: 'other', language: 'en', tone: 'friendly and professional', activeSkills: [], createdAt: new Date(), updatedAt: new Date() };
    mockPrisma().tenant.create.mockResolvedValue(stored);
    const result = await repo.create(input);
    expect(result.id).toBe('t_2');
  });
});

function mockPrisma() {
  return prisma as unknown as {
    tenant: {
      findUnique: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
  };
}
