import type { CacheService } from '../../infrastructure/persistence/services/CacheService.js';
import type { UserProfileService } from '../../infrastructure/persistence/services/UserProfileService.js';
import type { LoggerLike } from '../../shared/types/AppRunContext.js';
import { mapClinicProfileToBusiness } from '../../shared/utils/ClinicProfileMapper.js';
import type { UserProfile } from '../../shared/types/UserProfile.js';
import { maskId } from '../../shared/utils/logging.js';
import { asString } from '../../shared/utils/stringHelpers.js';

const FIRST_CONTACT_INSTRUCTION = [
  'This is the first contact with this user.',
  'Introduce yourself briefly as Kai — a business sidekick who helps with day-to-day decisions — before addressing their question.',
  'Do not mention tools, internal systems, or onboarding flow internals.',
  'Do not suggest connecting to Kyte or requesting an email address unless the user explicitly signals that intent.',
  'Do this only in this response.',
].join(' ');

export class OnboardingBootstrapPolicy {
  constructor(
    private readonly userProfileService: Pick<UserProfileService, 'updateUserProfile'>,
    private readonly logger: Pick<LoggerLike, 'warn'>
  ) {}

  async apply(
    userId: string,
    profile: UserProfile | null,
    cache?: CacheService,
    context?: { isFirstAssistantReply: boolean }
  ): Promise<{ profile: UserProfile | null; systemInstruction: string | null }> {
    if (profile?.meta?.onboarding_acknowledged || context?.isFirstAssistantReply === false) {
      return { profile, systemInstruction: null };
    }

    if (!profile) {
      return { profile, systemInstruction: FIRST_CONTACT_INSTRUCTION };
    }

    const clinicSeed = mapClinicProfileToBusiness(profile);

    if (clinicSeed) {
      return this.applyClinicOnboarding(userId, profile, clinicSeed, cache);
    }

    return { profile, systemInstruction: FIRST_CONTACT_INSTRUCTION };
  }

  private async applyClinicOnboarding(
    userId: string,
    profile: UserProfile,
    clinicSeed: NonNullable<ReturnType<typeof mapClinicProfileToBusiness>>,
    cache?: CacheService
  ): Promise<{ profile: UserProfile | null; systemInstruction: string | null }> {
    try {
      const updatedProfile = await this.userProfileService.updateUserProfile(
        userId,
        {
          business: { ...clinicSeed },
          meta: {
            ...(profile.meta ?? {}),
            onboarding_acknowledged: true,
            onboarding_acknowledged_at: new Date().toISOString(),
          },
        },
        { cache, existingProfile: profile }
      );

      return {
        profile: updatedProfile,
        systemInstruction: this.buildClinicInstruction(updatedProfile),
      };
    } catch (error) {
      this.logger.warn?.('Failed to persist clinic business card; using local fallback', {
        userId: maskId(userId),
        error: error instanceof Error ? error.message : String(error),
      });

      const localProfile: UserProfile = {
        ...profile,
        business: { ...profile.business, ...clinicSeed },
        meta: {
          ...(profile.meta ?? {}),
          onboarding_acknowledged: true,
          onboarding_acknowledged_at: new Date().toISOString(),
        },
      };

      return { profile: localProfile, systemInstruction: this.buildClinicInstruction(localProfile) };
    }
  }

  private buildClinicInstruction(profile: UserProfile): string {
    const hints = [
      asString(profile.business?.business_name),
      asString(profile.business?.category),
      asString(profile.business?.city),
    ].filter((v): v is string => Boolean(v));

    const contextLine = hints.length > 0
      ? `Use this clinic context naturally: ${hints.join(' | ')}.`
      : 'Use the available clinic onboarding context naturally.';

    return [
      'This is the first contact after Kyte Clinic onboarding.',
      'Start your reply with one short, warm acknowledgement before answering the user request.',
      'Do not mention tools, onboarding flow internals, or that data was saved.',
      contextLine,
      'Do this only in this response.',
    ].join(' ');
  }
}
