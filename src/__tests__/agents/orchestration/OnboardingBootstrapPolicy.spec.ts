import { describe, expect, it, vi, type Mock } from 'vitest';

import { OnboardingBootstrapPolicy } from '../../../agents/orchestration/OnboardingBootstrapPolicy.js';
import { UserProfileService } from '../../../infrastructure/persistence/services/UserProfileService.js';
import { UserProfile } from '../../../shared/types/UserProfile.js';

describe('OnboardingBootstrapPolicy', () => {
  describe('skip conditions', () => {
    it('returns first-contact instruction when profile is null (brand-new user)', async () => {
      const policy = new OnboardingBootstrapPolicy(
        { updateUserProfile: vi.fn() } as unknown as Pick<UserProfileService, 'updateUserProfile'>,
        { warn: vi.fn() }
      );

      const result = await policy.apply('551199999999', null);

      expect(result.profile).toBeNull();
      expect(result.systemInstruction).toContain('first contact');
      expect(result.systemInstruction).toContain('Introduce yourself');
    });

    it('returns null when onboarding already acknowledged', async () => {
      const profile: UserProfile = {
        _id: 'profile-123', aid: 'u', uid: 'u', wid: 'u',
        active: true, kyte_user: false,
        creationDate: new Date(), updatedAt: new Date(),
        profiling: { answers: [{ stepId: 'question-1', selectedOptions: [{ id: 'comidas', label: 'Comidas' }] }] },
        meta: { onboarding_acknowledged: true },
      };

      const updateMock = vi.fn();
      const policy = new OnboardingBootstrapPolicy(
        { updateUserProfile: updateMock } as unknown as Pick<UserProfileService, 'updateUserProfile'>,
        { warn: vi.fn() }
      );

      const result = await policy.apply('u', profile);

      expect(result.systemInstruction).toBeNull();
      expect(updateMock).not.toHaveBeenCalled();
    });

    it('returns null when isFirstAssistantReply is false (returning user via history)', async () => {
      const profile: UserProfile = {
        _id: 'profile-123', aid: 'u', uid: 'u', wid: 'u',
        active: true, kyte_user: false,
        creationDate: new Date(), updatedAt: new Date(),
      };

      const updateMock = vi.fn();
      const policy = new OnboardingBootstrapPolicy(
        { updateUserProfile: updateMock } as unknown as Pick<UserProfileService, 'updateUserProfile'>,
        { warn: vi.fn() }
      );

      const result = await policy.apply('u', profile, undefined, { isFirstAssistantReply: false });

      expect(result.systemInstruction).toBeNull();
      expect(updateMock).not.toHaveBeenCalled();
    });

    it('returns first-contact instruction when isFirstAssistantReply is true', async () => {
      const profile: UserProfile = {
        _id: 'profile-123', aid: 'u', uid: 'u', wid: 'u',
        active: true, kyte_user: false,
        creationDate: new Date(), updatedAt: new Date(),
      };

      const updateMock = vi.fn();
      const policy = new OnboardingBootstrapPolicy(
        { updateUserProfile: updateMock } as unknown as Pick<UserProfileService, 'updateUserProfile'>,
        { warn: vi.fn() }
      );

      const result = await policy.apply('u', profile, undefined, { isFirstAssistantReply: true });

      expect(result.systemInstruction).toContain('first contact');
      expect(result.systemInstruction).toContain('Introduce yourself');
    });
  });

  describe('clinic onboarding (profiling data present)', () => {
    it('seeds clinic business context and returns acknowledgement instruction', async () => {
      const userId = '551199999999';
      const profile: UserProfile = {
        _id: 'profile-123', aid: userId, uid: userId, wid: userId,
        active: true, kyte_user: false,
        creationDate: new Date('2026-02-20T10:00:00.000Z'),
        updatedAt: new Date('2026-02-20T10:00:00.000Z'),
        preferences: { businessName: 'Loja Exemplo', userLocation: { city: 'Sao Paulo' } },
        profiling: {
          answers: [
            { stepId: 'question-1', selectedOptions: [{ id: 'comidas', label: 'Comidas' }] },
            { stepId: 'question-2', selectedOptions: [{ id: 'whatsapp', label: 'WhatsApp' }] },
            { stepId: 'question-3', selectedOptions: [{ id: 'cnpj', label: 'CNPJ' }] },
            { stepId: 'question-4', selectedOptions: [{ id: '7k-30k', label: '7k-30k' }] },
          ],
        },
      };

      const updatedProfile: UserProfile = {
        ...profile,
        business: {
          category: 'comidas', service_channels: ['whatsapp'],
          registration_status: 'cnpj', revenue_tier: '7k-30k',
          city: 'Sao Paulo', business_name: 'Loja Exemplo',
          seeded_from_clinic: true,
        },
        meta: { onboarding_acknowledged: true, onboarding_acknowledged_at: '2026-03-03T12:00:00.000Z' },
      };

      const userProfileService = {
        updateUserProfile: vi.fn().mockResolvedValue(updatedProfile),
      } as unknown as Pick<UserProfileService, 'updateUserProfile'>;

      const policy = new OnboardingBootstrapPolicy(userProfileService, { warn: vi.fn() });
      const result = await policy.apply(userId, profile);

      expect(userProfileService.updateUserProfile).toHaveBeenCalledWith(
        userId,
        expect.objectContaining({
          business: expect.objectContaining({ category: 'comidas', seeded_from_clinic: true }),
          meta: expect.objectContaining({ onboarding_acknowledged: true, onboarding_acknowledged_at: expect.any(String) }),
        }),
        expect.objectContaining({ existingProfile: profile })
      );
      expect(result.profile).toEqual(updatedProfile);
      expect(result.systemInstruction).toContain('first contact after Kyte Clinic onboarding');
    });

    it('returns warmth instruction even when profile update fails', async () => {
      const userId = '551199999999';
      const profile: UserProfile = {
        _id: 'profile-123', aid: userId, uid: userId, wid: userId,
        active: true, kyte_user: false,
        creationDate: new Date('2026-02-20T10:00:00.000Z'),
        updatedAt: new Date('2026-02-20T10:00:00.000Z'),
        preferences: { businessName: 'Loja Exemplo' },
        profiling: {
          answers: [
            { stepId: 'question-1', selectedOptions: [{ id: 'comidas', label: 'Comidas' }] },
            { stepId: 'question-2', selectedOptions: [{ id: 'whatsapp', label: 'WhatsApp' }] },
          ],
        },
      };

      const userProfileService = {
        updateUserProfile: vi.fn().mockRejectedValue(new Error('boom')),
      } as unknown as Pick<UserProfileService, 'updateUserProfile'>;
      const logger = { warn: vi.fn() };

      const policy = new OnboardingBootstrapPolicy(userProfileService, logger);
      const result = await policy.apply(userId, profile);

      expect(result.profile).not.toEqual(profile);
      expect(result.profile?.meta?.onboarding_acknowledged).toBe(true);
      expect(result.systemInstruction).toContain('first contact');
      expect(logger.warn as Mock).toHaveBeenCalled();
    });

    it('marks onboarding acknowledged on returned profile even when persist fails', async () => {
      const userId = '551199999999';
      const profile: UserProfile = {
        _id: 'profile-123', aid: userId, uid: userId, wid: userId,
        active: true, kyte_user: false,
        creationDate: new Date('2026-02-20T10:00:00.000Z'),
        updatedAt: new Date('2026-02-20T10:00:00.000Z'),
        preferences: { businessName: 'Loja Exemplo' },
        profiling: {
          answers: [
            { stepId: 'question-1', selectedOptions: [{ id: 'comidas', label: 'Comidas' }] },
            { stepId: 'question-2', selectedOptions: [{ id: 'whatsapp', label: 'WhatsApp' }] },
          ],
        },
      };

      const userProfileService = {
        updateUserProfile: vi.fn().mockRejectedValue(new Error('boom')),
      } as unknown as Pick<UserProfileService, 'updateUserProfile'>;

      const policy = new OnboardingBootstrapPolicy(userProfileService, { warn: vi.fn() });
      const result = await policy.apply(userId, profile);

      expect(result.profile?.meta?.onboarding_acknowledged).toBe(true);
      expect(result.systemInstruction).toContain('first contact');
    });

    it('preserves clinic seed business data in returned profile when persist fails', async () => {
      const userId = '551199999999';
      const profile: UserProfile = {
        _id: 'profile-123', aid: userId, uid: userId, wid: userId,
        active: true, kyte_user: false,
        creationDate: new Date('2026-02-20T10:00:00.000Z'),
        updatedAt: new Date('2026-02-20T10:00:00.000Z'),
        preferences: { businessName: 'Loja Exemplo' },
        profiling: {
          answers: [
            { stepId: 'question-1', selectedOptions: [{ id: 'comidas', label: 'Comidas' }] },
            { stepId: 'question-2', selectedOptions: [{ id: 'whatsapp', label: 'WhatsApp' }] },
            { stepId: 'question-3', selectedOptions: [{ id: 'cnpj', label: 'CNPJ' }] },
            { stepId: 'question-4', selectedOptions: [{ id: '7k-30k', label: '7k-30k' }] },
          ],
        },
      };

      const userProfileService = {
        updateUserProfile: vi.fn().mockRejectedValue(new Error('boom')),
      } as unknown as Pick<UserProfileService, 'updateUserProfile'>;

      const policy = new OnboardingBootstrapPolicy(userProfileService, { warn: vi.fn() });
      const result = await policy.apply(userId, profile);

      expect(result.profile?.business?.category).toBe('comidas');
      expect(result.profile?.business?.service_channels).toEqual(['whatsapp']);
      expect(result.profile?.business?.seeded_from_clinic).toBe(true);
      expect(result.profile?.business?.business_name).toBe('Loja Exemplo');
    });

    it('does not re-fire instruction when profile already has local acknowledgement flag', async () => {
      const userId = '551199999999';
      const profile: UserProfile = {
        _id: 'profile-123', aid: userId, uid: userId, wid: userId,
        active: true, kyte_user: false,
        creationDate: new Date('2026-02-20T10:00:00.000Z'),
        updatedAt: new Date('2026-02-20T10:00:00.000Z'),
        preferences: {},
        profiling: {
          answers: [
            { stepId: 'question-1', selectedOptions: [{ id: 'comidas', label: 'Comidas' }] },
          ],
        },
        meta: { onboarding_acknowledged: true },
      };

      const policy = new OnboardingBootstrapPolicy(
        { updateUserProfile: vi.fn() } as unknown as Pick<UserProfileService, 'updateUserProfile'>,
        { warn: vi.fn() }
      );

      const result = await policy.apply(userId, profile);
      expect(result.systemInstruction).toBeNull();
    });
  });

  describe('first-contact warmth (no profiling data)', () => {
    const bareProfile = (userId = '551199999999'): UserProfile => ({
      _id: 'profile-456', aid: userId, uid: userId, wid: userId,
      active: true, kyte_user: false,
      creationDate: new Date('2026-04-01T10:00:00.000Z'),
      updatedAt: new Date('2026-04-01T10:00:00.000Z'),
      preferences: {},
    });

    it('returns warmth instruction for a profile without profiling or business context', async () => {
      const updateMock = vi.fn();
      const policy = new OnboardingBootstrapPolicy(
        { updateUserProfile: updateMock } as unknown as Pick<UserProfileService, 'updateUserProfile'>,
        { warn: vi.fn() }
      );

      const result = await policy.apply('551199999999', bareProfile());

      expect(updateMock).not.toHaveBeenCalled();
      expect(result.profile).toEqual(bareProfile());
      expect(result.systemInstruction).toContain('first contact');
      expect(result.systemInstruction).toContain('Introduce yourself');
      expect(result.systemInstruction).toContain('Kai');
    });

    it('instruction specifies what to mention in the intro', async () => {
      const policy = new OnboardingBootstrapPolicy(
        { updateUserProfile: vi.fn() } as unknown as Pick<UserProfileService, 'updateUserProfile'>,
        { warn: vi.fn() }
      );

      const result = await policy.apply('551199999999', bareProfile());
      const instruction = result.systemInstruction ?? '';

      expect(instruction).toMatch(/business sidekick|what you do|how you can help/i);
    });

    it('instruction does not push Kyte or email', async () => {
      const policy = new OnboardingBootstrapPolicy(
        { updateUserProfile: vi.fn() } as unknown as Pick<UserProfileService, 'updateUserProfile'>,
        { warn: vi.fn() }
      );

      const result = await policy.apply('551199999999', bareProfile());
      const instruction = result.systemInstruction ?? '';

      expect(instruction).not.toMatch(/^(?!.*do not).*\b(connect your account|share your email|provide your email|let's connect)\b/i);
    });
  });
});
