import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CacheService } from '../../../../infrastructure/persistence/services/CacheService.js';
import { UserProfileRepository } from '../../../../infrastructure/persistence/services/UserProfileRepository.js';

vi.mock('../../../../shared/config/config.js', () => ({
  config: {
    mongodb: { connectionString: 'mongodb://test' },
    langfuse: { enabled: false },
    openai: {
      model: 'gpt-5-mini',
      visionModel: 'gpt-4.1-mini',
      visionDetail: 'low',
      audioTranscriptionModel: 'gpt-4o-mini-transcribe',
      reasoningEffort: 'low',
      verbosity: 'low',
    },
  },
}));

vi.mock('../../../../shared/utils/logging.js', () => ({
  profileLogger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
  cacheLogger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
  maskId: (id: string) => id,
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

const mockedProfileClient = vi.hoisted(() => ({
  putProfile: vi.fn(),
  getProfile: vi.fn(),
}));
const mockedAuthClient = vi.hoisted(() => ({
  getUserByWid: vi.fn(),
}));

vi.mock('../../../../infrastructure/persistence/services/ProfileFeatureFlags.js', () => ({
  shouldUseProfileApi: () => true,
  allowProfileApiFallback: () => true,
}));

vi.mock('../../../../infrastructure/external/clients/profile/UserProfileApiClient.js', () => ({
  userProfileApiClient: {
    getProfile: mockedProfileClient.getProfile,
    putProfile: mockedProfileClient.putProfile,
    deactivateProfile: vi.fn(),
  },
}));

vi.mock('../../../../infrastructure/external/clients/auth/KyteAuthClient.js', () => ({
  kyteAuthClient: {
    getUserByWid: mockedAuthClient.getUserByWid,
  },
}));

describe('UserProfileRepository.updateUserProfile', () => {
  afterEach(() => {
    CacheService.getInstance().clear();
    mockedProfileClient.putProfile.mockReset();
    mockedProfileClient.getProfile.mockReset();
    mockedAuthClient.getUserByWid.mockReset();
    vi.restoreAllMocks();
  });

  it('should add phone to identities array', async () => {
    const repository = new UserProfileRepository();
    const userId = '5599903866155';

    mockedProfileClient.getProfile.mockResolvedValue({
      aid: userId,
      uid: userId,
      wid: userId,
      active: true,
      kyte_user: false,
      preferences: {},
      progress: {},
    });

    await repository.updateUserProfile(userId, { kyte_user: true });

    expect(mockedProfileClient.putProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        identities: expect.arrayContaining(['+5599903866155']),
      }),
      expect.any(Object)
    );
  });

  it('should add both phone and email to identities array', async () => {
    const repository = new UserProfileRepository();
    const userId = '5599903866155';
    const email = 'user@example.com';

    mockedProfileClient.getProfile.mockResolvedValue({
      aid: userId,
      uid: userId,
      wid: userId,
      active: true,
      kyte_user: false,
      preferences: {},
      progress: {},
    });

    await repository.updateUserProfile(userId, { kyte_user: true }, { email });

    expect(mockedProfileClient.putProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        identities: expect.arrayContaining(['+5599903866155', 'user@example.com']),
      }),
      expect.any(Object)
    );
  });

  it('should preserve existing email from identities array', async () => {
    const repository = new UserProfileRepository();
    const userId = '5599903866155';

    mockedProfileClient.getProfile.mockResolvedValue({
      aid: userId,
      uid: userId,
      wid: userId,
      active: true,
      kyte_user: true,
      identities: ['+5599903866155', 'existing@example.com'],
      preferences: {},
      progress: {},
      creationDate: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    await repository.updateUserProfile(userId, { kyte_user: true });

    const call = mockedProfileClient.putProfile.mock.calls[0];
    const payload = call[0];
    
    expect(payload.identities).toBeDefined();
    expect(payload.identities).toContain('+5599903866155');
    expect(payload.identities).toContain('existing@example.com');
  });

  it('should not duplicate email in identities array', async () => {
    const repository = new UserProfileRepository();
    const userId = '5599903866155';
    const email = 'user@example.com';

    mockedProfileClient.getProfile.mockResolvedValue({
      aid: userId,
      uid: userId,
      wid: userId,
      active: true,
      kyte_user: true,
      identities: ['+5599903866155', 'user@example.com'],
      preferences: {},
      progress: {},
    });

    await repository.updateUserProfile(userId, { kyte_user: true }, { email });

    const call = mockedProfileClient.putProfile.mock.calls[0];
    const identities = call[0].identities;
    
    const emailCount = identities.filter((id: string) => id === email).length;
    expect(emailCount).toBe(1);
  });

  it('should normalize email to lowercase', async () => {
    const repository = new UserProfileRepository();
    const userId = '5599903866155';
    const email = 'User@Example.COM';

    mockedProfileClient.getProfile.mockResolvedValue({
      aid: userId,
      uid: userId,
      wid: userId,
      active: true,
      kyte_user: false,
      preferences: {},
      progress: {},
    });

    await repository.updateUserProfile(userId, { kyte_user: true }, { email });

    expect(mockedProfileClient.putProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        identities: expect.arrayContaining(['user@example.com']),
      }),
      expect.any(Object)
    );
  });

  it('should handle missing email gracefully', async () => {
    const repository = new UserProfileRepository();
    const userId = '5599903866155';

    mockedProfileClient.getProfile.mockResolvedValue({
      aid: userId,
      uid: userId,
      wid: userId,
      active: true,
      kyte_user: false,
      preferences: {},
      progress: {},
    });

    await repository.updateUserProfile(userId, { kyte_user: true });

    expect(mockedProfileClient.putProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        identities: ['+5599903866155'],
      }),
      expect.any(Object)
    );
  });

  it('should round-trip top-level skills through the profile api payload', async () => {
    const repository = new UserProfileRepository();
    const userId = '5599903866155';

    mockedProfileClient.getProfile.mockResolvedValue({
      aid: userId,
      uid: userId,
      wid: userId,
      active: true,
      kyte_user: false,
      preferences: {},
      progress: {},
      creationDate: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    await repository.updateUserProfile(userId, {
      skills: [
        {
          id: 'bundle-offer',
          name: 'Bundle Offer',
          status: 'draft',
          allowedTools: ['get_user_profile'],
          triggers: { keywords: ['bundle'] },
          behavior: {
            goal: 'Lead with bundles first.',
            doRules: ['Offer complementary bundles first.'],
            dontRules: ['Do not invent prices.'],
          },
          priority: 50,
        },
      ],
    });

    expect(mockedProfileClient.putProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        skills: [
          expect.objectContaining({
            id: 'bundle-offer',
            status: 'draft',
          }),
        ],
      }),
      expect.any(Object)
    );
  });

  it('omits kyte connection fields on session-only updates for connected profiles', async () => {
    const repository = new UserProfileRepository();
    const userId = '5573991604758';

    await repository.updateUserProfile(
      userId,
      {
        session: {
          sessionId: 'session-1',
          userId,
        },
      },
      {
        existingProfile: {
          _id: 'profile-123',
          aid: '52HW8NNoUkQeFp',
          uid: '52HW8NNoUkQeFprDTQOJys9l0Ag2',
          wid: userId,
          active: true,
          kyte_user: true,
          subscription: {
            plan: 'grow',
            status: 'trial',
          },
          preferences: {},
          progress: {},
          creationDate: new Date(),
          updatedAt: new Date(),
        },
      }
    );

    expect(mockedProfileClient.putProfile).toHaveBeenCalledWith(
      expect.not.objectContaining({
        kyte_user: expect.anything(),
        subscription: expect.anything(),
      }),
      expect.objectContaining({
        aid: '52HW8NNoUkQeFp',
        uid: '52HW8NNoUkQeFprDTQOJys9l0Ag2',
        wid: userId,
      })
    );
  });
});



describe('UserProfileRepository.getUserProfile — API timeout / network error fallback', () => {
  // Override the feature flags mock for these tests to simulate production (allowProfileApiFallback = false)
  beforeEach(() => {
    vi.mock('../../../../infrastructure/persistence/services/ProfileFeatureFlags.js', () => ({
      shouldUseProfileApi: () => true,
      allowProfileApiFallback: () => false,
    }));
  });

  afterEach(() => {
    mockedProfileClient.putProfile.mockReset();
    mockedProfileClient.getProfile.mockReset();
    mockedAuthClient.getUserByWid.mockReset();
    vi.restoreAllMocks();
    vi.mock('../../../../infrastructure/persistence/services/ProfileFeatureFlags.js', () => ({
      shouldUseProfileApi: () => true,
      allowProfileApiFallback: () => true,
    }));
  });

  it('API throws AbortError + no cache → returns default profile (no throw)', async () => {
    const { shouldUseProfileApi, allowProfileApiFallback } =
      await import('../../../../infrastructure/persistence/services/ProfileFeatureFlags.js');
    vi.mocked(shouldUseProfileApi).mockReturnValue?.(true);
    vi.mocked(allowProfileApiFallback).mockReturnValue?.(false);

    const repository = new UserProfileRepository();
    const userId = '5511000000001';

    const abortError = Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
    mockedProfileClient.getProfile.mockRejectedValue(abortError);

    const repositoryInternals = repository as unknown as { getCachedProfile: () => unknown };
    const getCached = vi.spyOn(repositoryInternals, 'getCachedProfile').mockReturnValue(null);

    const profile = await repository.getUserProfile(userId);

    expect(profile).not.toBeNull();
    expect(profile).toMatchObject({ _id: userId });
    getCached.mockRestore();
  });

  it('API throws generic network error + no cache → returns default profile (no throw)', async () => {
    const repository = new UserProfileRepository();
    const userId = '5511000000002';

    mockedProfileClient.getProfile.mockRejectedValue(new Error('fetch failed'));

    const repositoryInternals = repository as unknown as { getCachedProfile: () => unknown };
    const getCached = vi.spyOn(repositoryInternals, 'getCachedProfile').mockReturnValue(null);

    const profile = await repository.getUserProfile(userId);

    expect(profile).not.toBeNull();
    expect(profile).toMatchObject({ _id: userId });
    getCached.mockRestore();
  });

  it('API throws non-404 + cache HIT → returns cached profile', async () => {
    const repository = new UserProfileRepository();
    const userId = '5511000000003';

    mockedProfileClient.getProfile.mockRejectedValue(new Error('timeout'));

    const cachedProfile = {
      _id: userId, aid: userId, uid: userId, wid: userId,
      active: true, kyte_user: false, preferences: {}, progress: {},
      creationDate: new Date(), updatedAt: new Date(),
    };
    const repositoryInternals = repository as unknown as { getCachedProfile: () => unknown };
    const getCached = vi.spyOn(repositoryInternals, 'getCachedProfile').mockReturnValue(cachedProfile);

    const profile = await repository.getUserProfile(userId);

    expect(profile).toEqual(cachedProfile);
    getCached.mockRestore();
  });
});

describe('UserProfileRepository.getUserProfile — new user seeding', () => {
  afterEach(() => {
    mockedProfileClient.putProfile.mockReset();
    mockedProfileClient.getProfile.mockReset();
    mockedAuthClient.getUserByWid.mockReset();
    vi.restoreAllMocks();
  });

  it('should seed and return profile when API returns 404 for new user', async () => {
    const repository = new UserProfileRepository();
    const userId = '5511999999999';

    const notFoundError = Object.assign(new Error('Not found'), { status: 404 });
    const seededProfile = {
      aid: userId, uid: userId, wid: userId,
      active: true, kyte_user: false,
      preferences: {}, progress: {},
      creationDate: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    mockedProfileClient.getProfile
      .mockRejectedValueOnce(notFoundError)   // first call → 404
      .mockResolvedValueOnce(seededProfile);  // second call after seed → success

    mockedProfileClient.putProfile.mockResolvedValue({});

    const profile = await repository.getUserProfile(userId);

    expect(mockedProfileClient.putProfile).toHaveBeenCalledOnce();
    expect(mockedProfileClient.getProfile).toHaveBeenCalledTimes(2);
    expect(profile).not.toBeNull();
    expect(profile?.uid).toBe(userId);
  });

  it('should fall back to default profile if seed fails', async () => {
    const repository = new UserProfileRepository();
    const userId = '5511999999999';

    const notFoundError = Object.assign(new Error('Not found'), { status: 404 });

    mockedProfileClient.getProfile.mockRejectedValue(notFoundError);
    mockedProfileClient.putProfile.mockRejectedValue(new Error('API unavailable'));

    const profile = await repository.getUserProfile(userId);

    expect(profile).not.toBeNull();
    expect(profile?.uid).toBe(userId);
  });
});


