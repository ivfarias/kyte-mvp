import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UserProfileRepository } from '../../infrastructure/persistence/services/UserProfileRepository.js';

vi.mock('../../infrastructure/db/prisma.js', () => ({
  prisma: {
    profile: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
  },
}));

import { prisma } from '../../infrastructure/db/prisma.js';

function mockPrisma() {
  return prisma as unknown as {
    profile: {
      findUnique: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
    };
  };
}

describe('UserProfileRepository (Prisma)', () => {
  let repo: UserProfileRepository;

  beforeEach(() => {
    repo = new UserProfileRepository();
    vi.clearAllMocks();
  });

  it('getUserProfileByTenant returns null when not found', async () => {
    mockPrisma().profile.findUnique.mockResolvedValue(null);
    const result = await repo.getUserProfileByTenant('t_1', '5511999999');
    expect(result).toBeNull();
  });

  it('getUserProfileByTenant returns mapped profile when found', async () => {
    mockPrisma().profile.findUnique.mockResolvedValue({
      id: 'p_1',
      tenantId: 't_1',
      wid: '5511999999',
      sessionId: 'sess_1',
      business: { name: 'Test' },
      preferences: {},
      progress: {},
      meta: {},
      active: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const result = await repo.getUserProfileByTenant('t_1', '5511999999');
    expect(result?.wid).toBe('5511999999');
    expect(result?.business).toEqual({ name: 'Test' });
  });
});
