import type { UserProfile } from '../../../shared/types/UserProfile.js';
import type { CacheService } from './CacheService.js';

export interface UpdateUserProfileOptions {
  cache?: CacheService;
  email?: string;
  existingProfile?: UserProfile | null;
}
