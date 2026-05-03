import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { memoryApiClient } from '../../../infrastructure/external/clients/memory/MemoryApiClient.js';
import type { UserProfileService } from '../../../infrastructure/persistence/services/UserProfileService.js';
import type { BusinessProfile } from '../../../shared/types/UserProfile.js';
import { updateBusinessProfile } from '../../../tools/profile/updateBusinessProfile.js';

describe('updateBusinessProfile', () => {
  const userId = '5511999999999';

  let userProfileService: UserProfileService;

  beforeEach(() => {
    vi.spyOn(memoryApiClient, 'getSTM').mockResolvedValue({
      session_id: 'session-1',
      aid: userId,
      uid: userId,
      wid: userId,
      slots: {},
    });
    vi.spyOn(memoryApiClient, 'putSTM').mockResolvedValue(undefined);
    vi.spyOn(memoryApiClient, 'createLTM').mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('updates business profile and returns success', async () => {
    userProfileService = {
      getUserProfile: vi.fn().mockResolvedValue({
        _id: userId,
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-1' },
        business: { city: 'São Paulo' },
      }),
      ensureSessionId: vi.fn().mockResolvedValue('session-1'),
      updateUserProfile: vi.fn().mockResolvedValue({
        _id: userId,
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-1' },
        business: { city: 'São Paulo', category: 'food' },
        meta: { last_memory_written_at: new Date().toISOString() },
      }),
    } as unknown as UserProfileService;

    const business: Partial<BusinessProfile> = {
      category: 'food',
      pain_points: ['Low repeat customers'],
    };

    const result = await updateBusinessProfile({
      userId,
      aid: userId,
      uid: userId,
      wid: userId,
      business,
      userProfileService,
    });

    expect(result.success).toBe(true);
    expect(userProfileService.updateUserProfile).toHaveBeenCalledWith(
      userId,
      expect.objectContaining({
        business: { category: 'food', pain_points: ['Low repeat customers'] },
        meta: expect.objectContaining({
          last_memory_written_at: expect.any(String),
        }),
      }),
      expect.objectContaining({
        existingProfile: expect.anything(),
      })
    );
  });

  it('marks STM memory_written after update', async () => {
    userProfileService = {
      getUserProfile: vi.fn().mockResolvedValue({
        _id: userId,
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-1' },
      }),
      ensureSessionId: vi.fn().mockResolvedValue('session-1'),
      updateUserProfile: vi.fn().mockResolvedValue({
        _id: userId,
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-1' },
        meta: { last_memory_written_at: new Date().toISOString() },
      }),
    } as unknown as UserProfileService;

    const result = await updateBusinessProfile({
      userId,
      aid: userId,
      uid: userId,
      wid: userId,
      business: { city: 'Rio de Janeiro' },
      userProfileService,
    });

    expect(result.success).toBe(true);
    expect(memoryApiClient.putSTM).toHaveBeenCalledWith(
      expect.objectContaining({
        session_id: 'session-1',
        slots: expect.objectContaining({ memory_written: true }),
      })
    );
  });

  it('creates semantic LTM entry with business update payload', async () => {
    userProfileService = {
      getUserProfile: vi.fn().mockResolvedValue({
        _id: userId,
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-1' },
      }),
      ensureSessionId: vi.fn().mockResolvedValue('session-1'),
      updateUserProfile: vi.fn().mockResolvedValue({
        _id: userId,
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-1' },
        meta: { last_memory_written_at: new Date().toISOString() },
      }),
    } as unknown as UserProfileService;

    await updateBusinessProfile({
      userId,
      aid: userId,
      uid: userId,
      wid: userId,
      business: { category: 'retail' },
      userProfileService,
    });

    expect(memoryApiClient.createLTM).toHaveBeenCalledWith(
      expect.objectContaining({
        memoryType: 'semantic',
        tags: ['profile_update'],
        textChunk: expect.stringContaining('retail'),
      })
    );
  });

  it('falls back to userId when profile has no aid/uid/wid', async () => {
    const profileWithNulls = {
      _id: userId,
      aid: null,
      uid: null,
      wid: null,
      session: { sessionId: 'session-1' },
    };

    userProfileService = {
      getUserProfile: vi.fn().mockResolvedValue(profileWithNulls),
      ensureSessionId: vi.fn().mockResolvedValue('session-1'),
      updateUserProfile: vi.fn().mockResolvedValue({
        ...profileWithNulls,
        meta: { last_memory_written_at: new Date().toISOString() },
      }),
    } as unknown as UserProfileService;

    const result = await updateBusinessProfile({
      userId,
      aid: userId,
      uid: userId,
      wid: userId,
      business: { category: 'services' },
      userProfileService,
    });

    expect(result.success).toBe(true);
    // The STM write should use the userId fallback
    expect(memoryApiClient.putSTM).toHaveBeenCalledWith(
      expect.objectContaining({
        aid: userId,
        uid: userId,
        wid: userId,
      })
    );
  });

  it('returns error result when updateUserProfile throws', async () => {
    userProfileService = {
      getUserProfile: vi.fn().mockResolvedValue({
        _id: userId,
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-1' },
      }),
      ensureSessionId: vi.fn().mockResolvedValue('session-1'),
      updateUserProfile: vi.fn().mockRejectedValue(new Error('DB timeout')),
    } as unknown as UserProfileService;

    const result = await updateBusinessProfile({
      userId,
      aid: userId,
      uid: userId,
      wid: userId,
      business: { category: 'food' },
      userProfileService,
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe('PROFILE_UPDATE_FAILED');
  });

  it('returns error result when getUserProfile returns null', async () => {
    userProfileService = {
      getUserProfile: vi.fn().mockResolvedValue(null),
      updateUserProfile: vi.fn(),
    } as unknown as UserProfileService;

    const result = await updateBusinessProfile({
      userId,
      aid: userId,
      uid: userId,
      wid: userId,
      business: { category: 'food' },
      userProfileService,
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe('PROFILE_NOT_FOUND');
    expect(userProfileService.updateUserProfile).not.toHaveBeenCalled();
  });
});
