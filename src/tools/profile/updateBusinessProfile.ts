import { memoryApiClient } from '../../infrastructure/external/clients/memory/MemoryApiClient.js';
import { UserProfileService } from '../../infrastructure/persistence/services/UserProfileService.js';
import type { BusinessProfile, UserProfile } from '../../shared/types/UserProfile.js';
import { createLogger } from '../../shared/utils/logging.js';
import { asString } from '../../shared/utils/stringHelpers.js';
import { normalizeBusinessUpdate } from './updateUserProfile.tool.js';

const logger = createLogger('updateBusinessProfile');

export interface UpdateBusinessProfileInput {
  userId: string;
  aid: string;
  uid: string;
  wid: string;
  business: Partial<BusinessProfile>;
  userProfileService: UserProfileService;
}

export interface UpdateBusinessProfileSuccessResult {
  success: true;
  updatedProfile: UserProfile;
}

export interface UpdateBusinessProfileErrorResult {
  success: false;
  error: string;
}

export type UpdateBusinessProfileResult =
  | UpdateBusinessProfileSuccessResult
  | UpdateBusinessProfileErrorResult;

export async function updateBusinessProfile(
  input: UpdateBusinessProfileInput
): Promise<UpdateBusinessProfileResult> {
  const { userId, aid, uid, wid, userProfileService } = input;

  try {
    const profile = await userProfileService.getUserProfile(userId);
    if (!profile) {
      return { success: false, error: 'PROFILE_NOT_FOUND' };
    }

    const businessUpdate = normalizeBusinessUpdate(input.business);
    if (!businessUpdate) {
      return { success: false, error: 'NO_VALID_BUSINESS_FIELDS' };
    }

    const resolvedAid = asString(profile.aid) ?? aid;
    const resolvedUid = asString(profile.uid) ?? uid;
    const resolvedWid = asString(profile.wid) ?? wid;

    const updates: Partial<UserProfile> = {
      business: businessUpdate,
      meta: {
        ...(profile.meta ?? {}),
        last_memory_written_at: new Date().toISOString(),
      },
    };

    const updatedProfile = await userProfileService.updateUserProfile(
      userId,
      updates,
      { existingProfile: profile ?? undefined }
    );

    await Promise.allSettled([
      markSessionMemoryWritten(userId, userProfileService, updatedProfile, {
        aid: resolvedAid,
        uid: resolvedUid,
        wid: resolvedWid,
      }),
      createSemanticLTMEntry(userId, updatedProfile, businessUpdate),
    ]);

    return { success: true, updatedProfile };
  } catch (error) {
    logger.warn('Failed to update business profile', {
      userId,
      error: error instanceof Error ? error.message : String(error),
    });
    return { success: false, error: 'PROFILE_UPDATE_FAILED' };
  }
}

async function markSessionMemoryWritten(
  userId: string,
  userProfileService: UserProfileService,
  profile: UserProfile,
  scope: { aid: string; uid: string; wid: string }
): Promise<void> {
  try {
    const sessionId =
      asString(profile.session?.sessionId) ??
      (await userProfileService.ensureSessionId(userId, undefined, scope));

    const existingSTM = await memoryApiClient.getSTM(sessionId).catch(() => null);
    const slots = {
      ...(existingSTM?.slots ?? {}),
      memory_written: true,
    };

    await memoryApiClient.putSTM({
      session_id: sessionId,
      aid: scope.aid,
      uid: scope.uid,
      wid: scope.wid,
      slots,
      mode: 'append',
    });
  } catch (error) {
    logger.warn('Failed to mark STM memory_written slot', {
      userId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

async function createSemanticLTMEntry(
  userId: string,
  profile: UserProfile,
  businessUpdate: Partial<BusinessProfile>
): Promise<void> {
  const aid = asString(profile.aid) ?? userId;
  const uid = asString(profile.uid) ?? userId;
  const wid = asString(profile.wid) ?? userId;

  await memoryApiClient.createLTM({
    aid,
    uid,
    wid,
    memoryType: 'semantic',
    textChunk: `Business profile updated: ${JSON.stringify(businessUpdate)}`,
    tags: ['profile_update'],
  }).catch((err) => {
    logger.warn('Failed to create LTM entry after business profile update', {
      userId,
      error: err instanceof Error ? err.message : String(err),
    });
  });
}
