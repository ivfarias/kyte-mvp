import type { SubscriptionInfo, UserProfile } from '../../../shared/types/UserProfile.js';

import { profileLogger, maskId } from '../../../shared/utils/logging.js';
import {
  buildAgentIdentifiers,
  isLegacyGuestIdentity,
  type AgentIdentifiers,
} from '../../../shared/utils/apiPayloads.js';
import {
  mergeUserProfile,
  remoteToUserProfile,
  toApiPreferences,
  toApiBusiness,
  toApiMeta,
  toApiProfiling,
  toApiProgress,
  toApiSkills,
  toE164,
} from '../../../shared/mappers/userProfile.js';
import { isValidEmail, normalizeEmail } from '../../../shared/utils/email.js';
import { isValidWid } from '../../../shared/types/identity/schemas.js';
import { asString } from '../../../shared/utils/stringHelpers.js';
import { PROFILE_TTL_MS } from '../../../shared/constants/cache.js';
import {
  userProfileApiClient,
  type GetProfileQuery,
  type ProfileSubscriptionPayload,
  type PutProfilePayload,
} from '../../external/clients/profile/UserProfileApiClient.js';
import { isHttpStatus } from '../../external/clients/http/errorStatus.js';
import { CacheService } from './CacheService.js';
import { invalidateProfileCache } from './ProfileCache.js';
import { allowProfileApiFallback, shouldUseProfileApi } from './ProfileFeatureFlags.js';
import type { UpdateUserProfileOptions } from './types.js';

export class UserProfileRepository {
  async getUserProfile(userId: string, cache?: CacheService): Promise<UserProfile | null> {
    try {
      const cached = this.getCachedProfile(userId, cache);
      if (cached) {
        if (this.shouldPreferConnectedProfile(userId, cached)) {
          const connectedProfile = await this.resolveConnectedProfileByWid(userId, cache);
          if (connectedProfile) {
            return connectedProfile;
          }
        }
        return cached;
      }

      if (shouldUseProfileApi) {
        const ident = buildAgentIdentifiers(userId);
        try {
          const remote = await userProfileApiClient.getProfile(ident);
          const profile = remoteToUserProfile(userId, ident, remote);
          if (!profile.active) {
            const connectedProfile = await this.resolveConnectedProfileByWid(userId, cache);
            if (connectedProfile) {
              return connectedProfile;
            }
            profileLogger.info('Inactive profile fetched; attempting seed fallback', {
              userId: maskId(userId),
            });
            return await this.seedAndLoadProfile(userId, ident, cache);
          }
          if (this.shouldPreferConnectedProfile(userId, profile)) {
            const connectedProfile = await this.resolveConnectedProfileByWid(userId, cache);
            if (connectedProfile) {
              return connectedProfile;
            }
          }
          this.setCachedProfile(userId, profile, cache);
          return profile;
        } catch (error) {
          if (this.isNotFoundError(error)) {
            const connectedProfile = await this.resolveConnectedProfileByWid(userId, cache);
            if (connectedProfile) {
              return connectedProfile;
            }

            profileLogger.info('Profile not found on API; seeding new profile', {
              userId: maskId(userId),
            });

            return await this.seedAndLoadProfile(userId, ident, cache);
          }

          profileLogger.warn('Failed to fetch profile from API; falling back to cache', {
            userId: maskId(userId),
            error: error instanceof Error ? error.message : String(error),
          });

          const fallback = this.getCachedProfile(userId, cache);
          if (fallback) {
            return fallback;
          }

          profileLogger.warn('Profile API unreachable and no cached profile; using default profile', {
            userId: maskId(userId),
          });
          const tempProfile = createDefaultProfile(userId);
          this.setCachedProfile(userId, tempProfile, cache);
          return tempProfile;
        }
      }

      if (!allowProfileApiFallback) {
        throw new Error('Profile API disabled outside development/test environments');
      }

      return this.getCachedProfile(userId, cache);
    } catch (error) {
      profileLogger.error('CRITICAL: Failed to get user profile', error as Error, { userId: maskId(userId) });
      throw error;
    }
  }

  async updateUserProfile(
    userId: string,
    updates: Partial<UserProfile>,
    options: UpdateUserProfileOptions = {}
  ): Promise<UserProfile> {
    const { cache, email, existingProfile } = options;

    let existing: UserProfile | null = existingProfile ?? null;
    if (!existing) {
      try {
        existing = await this.getUserProfile(userId, cache);
      } catch {
        existing = null;
      }
    }

    const base = existing ?? createDefaultProfile(userId);
    const merged = mergeUserProfile(base, updates);

    const ident = buildAgentIdentifiers(userId, { profile: merged });
    const canonicalIdentity = {
      aid: asString(merged.aid) ?? ident.aid,
      uid: asString(merged.uid) ?? ident.uid,
      wid: asString(merged.wid) ?? ident.wid,
    } as const;
    const useProfileApi = shouldUseProfileApi;
    const shouldSyncRemote = useProfileApi && this.shouldSyncRemote(merged, updates);

    if (shouldSyncRemote) {
      try {
        const originalIdent = {
          aid: asString(existing?.aid) ?? ident.aid,
          uid: asString(existing?.uid) ?? ident.uid,
          wid: asString(existing?.wid) ?? ident.wid,
        };

        const shouldIncludeConnectionState = this.shouldIncludeConnectionState(updates);
        const payload = this.toApiPayload(merged, canonicalIdentity, originalIdent, {
          includeKyteUser: shouldIncludeConnectionState,
          includeSubscription: shouldIncludeConnectionState,
        });
        const identities: string[] = [];
        
        const phone = toE164(canonicalIdentity.uid);
        if (phone) {
          identities.push(phone);
        }

        let emailToAdd: string | null = null;

        if (email) {
          const normalized = normalizeEmail(email);
          if (isValidEmail(normalized)) {
            emailToAdd = normalized;
          }
        }

        if (!emailToAdd) {
          emailToAdd = this.extractEmailFromContext(merged, updates);
        }
        
        if (emailToAdd && !identities.includes(emailToAdd)) {
          identities.push(emailToAdd);
        }
        
        if (identities.length > 0) {
          payload.identities = identities;
        }
        
        await userProfileApiClient.putProfile(payload, originalIdent);
        this.setCachedProfile(userId, merged, cache);
        return merged;
      } catch (error) {
        profileLogger.error('Error updating user profile via API', error as Error, { userId: maskId(userId) });
        this.setCachedProfile(userId, merged, cache);
        return merged;
      }
    }

    if (!useProfileApi && !allowProfileApiFallback) {
      throw new Error('Profile API disabled outside development/test environments');
    }

    this.setCachedProfile(userId, merged, cache);
    return merged;
  }

  async deactivateUserProfile(userId: string, cache?: CacheService): Promise<void> {
    try {
      if (shouldUseProfileApi) {
        const profile = await this.getUserProfile(userId, cache);
        const ident = buildAgentIdentifiers(userId, { profile });
        await userProfileApiClient.deactivateProfile(ident);
      }
    } catch (error) {
      profileLogger.error('Failed to deactivate user profile via API', error as Error, { userId: maskId(userId) });
    } finally {
      invalidateProfileCache(userId, cache);
    }
  }

  async seedUserProfile(
    userId: string,
    opts?: { locale?: string; active?: boolean },
    cache?: CacheService
  ): Promise<void> {
    if (!shouldUseProfileApi) return;

    const ident = buildAgentIdentifiers(userId);
    const phone = toE164(ident.uid) ?? ident.uid;
    const payload: PutProfilePayload = {
      ...ident,
      active: opts?.active ?? true,
      identities: [phone],
      kyte_user: false,
      preferences: {
        ...(opts?.locale ? { language: opts.locale } : {}),
      },
      progress: {},
    };

    try {
      await userProfileApiClient.putProfile(payload);
      invalidateProfileCache(userId, cache);
    } catch (error) {
      profileLogger.error('Failed to seed user profile via API', error as Error, {
        userId: maskId(userId),
      });
      throw error;
    }
  }

  private toApiPayload(
    profile: UserProfile,
    fallbackIdent: AgentIdentifiers,
    originalIdent: { aid: string; uid: string; wid: string },
    options: {
      includeKyteUser?: boolean;
      includeSubscription?: boolean;
    } = {}
  ): PutProfilePayload {
    const hasKeys = (obj: Record<string, unknown> | null | undefined): boolean =>
      !!obj && Object.keys(obj).length > 0;

    const payload: PutProfilePayload = {
      aid: profile.aid || fallbackIdent.aid,
      uid: profile.uid || fallbackIdent.uid,
      wid: profile.wid || fallbackIdent.wid,
      active: profile.active,
    };

    if (options.includeKyteUser) {
      payload.kyte_user = profile.kyte_user;
    }

    if (options.includeSubscription && profile.subscription) {
      const apiSubscription = mapSubscriptionToApi(profile.subscription);
      if (apiSubscription) {
        payload.subscription = apiSubscription;
      }
    }

    const preferences = toApiPreferences(profile.preferences) ?? {};
    const business = toApiBusiness(profile.business);
    if (hasKeys(business)) {
      preferences.business = business;
    }
    if (hasKeys(preferences)) {
      payload.preferences = preferences;
    }

    const progress = toApiProgress(profile.progress);
    if (hasKeys(progress)) {
      payload.progress = progress;
    }

    const profiling = toApiProfiling(profile.profiling);
    if (hasKeys(profiling)) {
      payload.profiling = profiling;
    }

    const meta = toApiMeta(profile.meta);
    if (hasKeys(meta)) {
      payload.meta = meta;
    }

    if (profile.session) {
      payload.session = { ...profile.session } as Record<string, unknown>;
    }

    const skills = toApiSkills(profile.skills);
    if (skills !== undefined) {
      payload.skills = skills;
    }

    if (originalIdent.aid && payload.aid && originalIdent.aid !== payload.aid) {
      payload.aid_original = originalIdent.aid;
    }
    if (originalIdent.uid && payload.uid && originalIdent.uid !== payload.uid) {
      payload.uid_original = originalIdent.uid;
    }
    if (originalIdent.wid && payload.wid && originalIdent.wid !== payload.wid) {
      payload.wid_original = originalIdent.wid;
    }

    return payload;
  }

  private getCachedProfile(userId: string, cache?: CacheService): UserProfile | null {
    try {
      const scoped = cache?.getUserProfile(userId);
      if (scoped) return scoped;
    } catch {
      /* ignore scoped cache failures */
    }

    try {
      return CacheService.getInstance().getUserProfile(userId) ?? null;
    } catch {
      return null;
    }
  }

  private setCachedProfile(userId: string, profile: UserProfile, cache?: CacheService): void {
    try {
      cache?.setUserProfile(userId, profile, PROFILE_TTL_MS);
    } catch {
      /* ignore scoped cache failures */
    }

    try {
      CacheService.getInstance().setUserProfile(userId, profile, PROFILE_TTL_MS);
    } catch {
      /* noop */
    }
  }

  private extractEmailFromContext(
    profile: UserProfile,
    updates: Partial<UserProfile>
  ): string | null {
    const candidates = [profile.identities, updates.identities];
    for (const identities of candidates) {
      if (!Array.isArray(identities)) continue;
      for (const identity of identities) {
        if (typeof identity === 'string' && identity.includes('@')) {
          const normalized = normalizeEmail(identity);
          if (isValidEmail(normalized)) {
            return normalized;
          }
        }
      }
    }

    return null;
  }

  private shouldSyncRemote(_merged: UserProfile, updates: Partial<UserProfile>): boolean {
    const isKyteAuthUpdate =
      updates.kyte_user === true ||
      asString(updates.aid) !== undefined ||
      asString(updates.uid) !== undefined ||
      updates.subscription !== undefined;

    const hasProfileMetadataUpdates =
      updates.preferences !== undefined ||
      updates.progress !== undefined ||
      updates.profiling !== undefined ||
      updates.business !== undefined ||
      updates.meta !== undefined ||
      updates.session !== undefined ||
      updates.skills !== undefined;

    return isKyteAuthUpdate || hasProfileMetadataUpdates;
  }

  private shouldIncludeConnectionState(updates: Partial<UserProfile>): boolean {
    return (
      updates.kyte_user !== undefined ||
      updates.subscription !== undefined ||
      updates.identities !== undefined ||
      asString(updates.aid) !== undefined ||
      asString(updates.uid) !== undefined ||
      asString(updates.wid) !== undefined
    );
  }

  private isNotFoundError(error: unknown): boolean {
    if (!error) return false;
    return isHttpStatus(error, 404);
  }

  private async seedAndLoadProfile(
    userId: string,
    ident: GetProfileQuery,
    cacheService?: CacheService
  ): Promise<UserProfile> {
    try {
      await this.seedUserProfile(userId, {}, cacheService);
      try {
        const seeded = await userProfileApiClient.getProfile(ident);
        const profile = remoteToUserProfile(userId, ident, seeded);
        this.setCachedProfile(userId, profile, cacheService);
        return profile;
      } catch (seedReadError) {
        if (this.isNotFoundError(seedReadError)) {
          profileLogger.info('Seeded profile not yet readable; using default local profile for this turn', {
            userId: maskId(userId),
          });
          const defaultProfile = createDefaultProfile(userId);
          this.setCachedProfile(userId, defaultProfile, cacheService);
          return defaultProfile;
        }
        throw seedReadError;
      }
    } catch (seedError) {
      profileLogger.warn('Failed to seed profile; using default local profile', {
        userId: maskId(userId),
        error: seedError instanceof Error ? seedError.message : String(seedError),
      });
      const defaultProfile = createDefaultProfile(userId);
      this.setCachedProfile(userId, defaultProfile, cacheService);
      return defaultProfile;
    }
  }

  private async resolveConnectedProfileByWid(
    _userId: string,
    _cacheService?: CacheService
  ): Promise<UserProfile | null> {
    // Kyte integration removed for MVP
    return null;
  }

  private shouldPreferConnectedProfile(userId: string, profile: UserProfile): boolean {
    if (!looksLikePhoneWid(userId)) {
      return false;
    }

    if (!profile.active || profile.kyte_user) {
      return false;
    }

    return isLegacyGuestIdentity(profile, userId);
  }
}

function looksLikePhoneWid(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return isValidWid(trimmed.startsWith('+') ? trimmed.slice(1) : trimmed);
}

function createDefaultProfile(userId: string): UserProfile {
  const ident = buildAgentIdentifiers(userId);
  const now = new Date();
  return {
    _id: userId,
    aid: ident.aid,
    uid: ident.uid,
    wid: ident.wid,
    active: true,
    kyte_user: false,
    creationDate: now,
    updatedAt: now,
    preferences: {},
    progress: {},
  };
}

function mapSubscriptionToApi(subscription: SubscriptionInfo): ProfileSubscriptionPayload {
  const buyDate = asString(subscription.buyDate);
  const endDate = asString(subscription.endDate);
  const toleranceDate = asString(subscription.toleranceDate);

  return {
    plan: subscription.plan,
    status: subscription.status,
    ...(buyDate && { buy_date: buyDate }),
    ...(endDate && { end_date: endDate }),
    ...(toleranceDate && { tolerance_date: toleranceDate }),
    ...(subscription.recurrence && { recurrence: subscription.recurrence }),
  };
}
