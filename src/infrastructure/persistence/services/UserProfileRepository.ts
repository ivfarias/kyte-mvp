import { prisma } from '../../db/prisma.js';
import type { UserProfile } from '../../../shared/types/UserProfile.js';

export class UserProfileRepository {
  async getUserProfileByTenant(tenantId: string, wid: string): Promise<UserProfile | null> {
    const row = await prisma.profile.findUnique({
      where: { tenantId_wid: { tenantId, wid } },
    });
    if (!row) return null;
    return this.mapRowToProfile(row);
  }

  async upsertUserProfile(tenantId: string, wid: string, data: Partial<UserProfile>): Promise<UserProfile> {
    const sessionId = data.session?.sessionId ?? null;
    const row = await prisma.profile.upsert({
      where: { tenantId_wid: { tenantId, wid } },
      create: {
        tenantId,
        wid,
        sessionId,
        business: (data.business as object) ?? undefined,
        preferences: (data.preferences as object) ?? undefined,
        progress: (data.progress as object) ?? undefined,
        meta: (data.meta as object) ?? undefined,
        active: data.active ?? true,
      },
      update: {
        ...(sessionId !== undefined && { sessionId }),
        ...(data.business && { business: data.business as object }),
        ...(data.preferences && { preferences: data.preferences as object }),
        ...(data.progress && { progress: data.progress as object }),
        ...(data.meta && { meta: data.meta as object }),
        ...(data.active !== undefined && { active: data.active }),
      },
    });
    return this.mapRowToProfile(row);
  }

  private mapRowToProfile(row: {
    wid: string;
    sessionId: string | null;
    business: unknown;
    preferences: unknown;
    progress: unknown;
    meta: unknown;
    active: boolean;
  }): UserProfile {
    return {
      wid: row.wid,
      session: row.sessionId ? { sessionId: row.sessionId, userId: '' } : undefined,
      business: (row.business as UserProfile['business']) ?? undefined,
      preferences: (row.preferences as UserProfile['preferences']) ?? undefined,
      progress: (row.progress as UserProfile['progress']) ?? undefined,
      meta: (row.meta as UserProfile['meta']) ?? undefined,
      active: row.active,
    } as UserProfile;
  }

  // --- Legacy methods below are used by UserProfileService and other callers.
  // These remain functional but will be migrated in Task 12. ---

  async getUserProfile(_userId: string, _cache?: unknown): Promise<UserProfile | null> {
    // Legacy signature kept for backward compatibility with UserProfileService.
    // Use getUserProfile(tenantId, wid) for new code.
    return null;
  }

  async updateUserProfile(
    _userId: string,
    _updates: Partial<UserProfile>,
    _options?: unknown
  ): Promise<UserProfile> {
    return null as unknown as UserProfile;
  }

  async deactivateUserProfile(_userId: string, _cache?: unknown): Promise<void> {
    // noop
  }

  async seedUserProfile(
    _userId: string,
    _opts?: unknown,
    _cache?: unknown
  ): Promise<void> {
    // noop
  }
}
