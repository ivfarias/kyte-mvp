import type { AgentInputItem } from '@openai/agents';

import type { BusinessProfile, UserProfile, UserProfileMeta } from '../../../shared/types/UserProfile.js';
import { ConversationThreadManager } from './ConversationThreadManager.js';

import { profileLogger, maskId } from '../../../shared/utils/logging.js';
import type { CacheService } from './CacheService.js';
import { THREAD_TTL_MS } from '../../../shared/constants/cache.js';
import { CacheService as CacheServiceSingleton } from './CacheService.js';
import { UserProfileRepository } from './UserProfileRepository.js';
import { UserSessionService, type SessionProvisionResult } from './UserSessionService.js';
import type { UpdateUserProfileOptions } from './types.js';
import type { TenantScope } from '../../../shared/types/TenantScope.js';
import { isSDKContextItem } from '../../../shared/mappers/conversation.js';

export class UserProfileService {
  private readonly repository: UserProfileRepository;
  private readonly sessionService: UserSessionService;
  private readonly threadManager: ConversationThreadManager;

  constructor() {
    this.repository = new UserProfileRepository();
    this.sessionService = new UserSessionService(this.repository);
    this.threadManager = new ConversationThreadManager();
  }

  public async ensureSessionId(
    userId: string,
    cache?: CacheService,
    scope?: TenantScope,
    existingProfile?: UserProfile | null
  ): Promise<string> {
    return await this.sessionService.ensureSessionId(userId, cache, scope, existingProfile);
  }

  public async ensureSessionContext(
    userId: string,
    cache?: CacheService,
    scope?: TenantScope,
    existingProfile?: UserProfile | null
  ): Promise<SessionProvisionResult> {
    return await this.sessionService.ensureSessionContext(userId, cache, scope, existingProfile);
  }

  async getUserProfile(userId: string, cache?: CacheService): Promise<UserProfile | null> {
    return await this.repository.getUserProfile(userId, cache);
  }

  async deactivateUserProfile(userId: string, cache?: CacheService): Promise<void> {
    await this.repository.deactivateUserProfile(userId, cache);
  }

  async seedUserProfile(userId: string, opts?: { locale?: string; active?: boolean }, cache?: CacheService): Promise<void> {
    await this.repository.seedUserProfile(userId, opts, cache);
  }

  async updateUserProfile(
    userId: string,
    updates: Partial<UserProfile>,
    options?: UpdateUserProfileOptions
  ): Promise<UserProfile> {
    return await this.repository.updateUserProfile(userId, updates, options);
  }

  async updateBusiness(userId: string, fields: Partial<BusinessProfile>, cache?: CacheService): Promise<UserProfile> {
    return await this.updateUserProfile(userId, {
      business: fields,
    }, { cache });
  }

  async updateMeta(userId: string, fields: Partial<UserProfileMeta>, cache?: CacheService): Promise<UserProfile> {
    return await this.updateUserProfile(userId, {
      meta: fields,
    }, { cache });
  }

  async updateProgress(userId: string, progress: Partial<UserProfile['progress']>): Promise<void> {
    try {
      await this.updateUserProfile(userId, { progress } as Partial<UserProfile>);
    } catch (error) {
      profileLogger.error('Error updating progress', error as Error, { userId: maskId(userId) });
    }
  }


  public async loadConversationThread(userId: string, sessionId: string | null, cache?: CacheService, scope?: TenantScope): Promise<AgentInputItem[] | null> {
    const cacheService = this.resolveCache(cache);
    if (cacheService) {
      const cachedThread = cacheService.getConversationThread(userId, sessionId);
      if (cachedThread) {
        const normalized = this.normalizeConversationThread(cachedThread);
        if (normalized.length !== cachedThread.length) {
          cacheService.setConversationThread(userId, sessionId, normalized, THREAD_TTL_MS);
        }
        return normalized;
      }
    }

    const thread = await this.threadManager.loadConversationThread(userId, sessionId, scope);
    const normalized = this.normalizeConversationThread(thread);
    cacheService?.setConversationThread(userId, sessionId, normalized, THREAD_TTL_MS);
    return normalized;
  }

  public async saveConversationThread(_userId: string, _sessionId: string, _messages: AgentInputItem[], _cache?: CacheService, _scope?: TenantScope): Promise<void> {
    throw new Error('Conversation transcript writes must go through the SDK Session path');
  }

  private normalizeConversationThread(items?: AgentInputItem[] | null): AgentInputItem[] {
    if (!Array.isArray(items)) return [];
    return items.filter((item) => isSDKContextItem(item));
  }

  private resolveCache(cache?: CacheService): CacheService | null {
    if (cache) return cache;
    try {
      return CacheServiceSingleton.getInstance();
    } catch {
      return null;
    }
  }
}
