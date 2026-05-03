import { CacheService } from './CacheService.js';

interface ProfileCacheInvalidator {
  invalidateUserProfile?(userId: string): void;
}

export function invalidateProfileCache(userId: string, cache?: ProfileCacheInvalidator): void {
  try {
    cache?.invalidateUserProfile?.(userId);
  } catch {
    /* noop */
  }

  try {
    CacheService.getInstance().invalidateUserProfile(userId);
  } catch {
    /* noop */
  }
}
