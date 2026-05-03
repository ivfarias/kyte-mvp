import type { CacheService } from './CacheService.js';
import type { UserProfile } from '../../../shared/types/UserProfile.js';

import { conversationApiClient, ConversationHistoryApiClient } from '../../external/clients/conversation/ConversationHistoryApiClient.js';
import { allowProfileApiFallback, shouldUseConversationApi } from './ProfileFeatureFlags.js';
import { UserProfileRepository } from './UserProfileRepository.js';
import { profileLogger, maskId } from '../../../shared/utils/logging.js';
import { buildAgentIdentifiers } from '../../../shared/utils/apiPayloads.js';
import { generateOperationalId } from '../../../shared/utils/id.js';
import { CacheService as CacheSingleton } from './CacheService.js';
import { SESSION_CACHE_TTL_MS } from '../../../shared/constants/cache.js';

import type { TenantScope } from '../../../shared/types/TenantScope.js';

export function assertTenantScopeMatch(expected: TenantScope, actual: TenantScope): void {
  const keys: Array<keyof TenantScope> = ['aid', 'uid', 'wid'];
  for (const key of keys) {
    const expectedValue = typeof expected[key] === 'string' ? expected[key] : undefined;
    const actualValue = typeof actual[key] === 'string' ? actual[key] : undefined;
    if (!expectedValue || !actualValue) continue;
    if (expectedValue !== actualValue) {
      const error = new Error(
        `TENANT_SCOPE_MISMATCH: ${key} expected=${expectedValue} actual=${actualValue}`
      ) as Error & { code?: string };
      error.code = 'TENANT_SCOPE_MISMATCH';
      throw error;
    }
  }
}

export interface SessionProvisionResult {
  sessionId: string;
  pendingUpdate?: Partial<UserProfile>;
}

export class UserSessionService {
  private static readonly inFlightProvision: Map<string, Promise<SessionProvisionResult>> = new Map();
  private static readonly inFlightPersist: Map<string, Promise<string>> = new Map();

  constructor(
    private readonly repository: UserProfileRepository,
    private readonly conversationClient: ConversationHistoryApiClient = conversationApiClient
  ) {}

  async ensureSessionId(
    userId: string,
    cache?: CacheService,
    scope?: TenantScope,
    existingProfile?: UserProfile | null
  ): Promise<string> {
    const cached = this.getCachedSession(userId, cache, scope);
    if (cached) {
      return cached;
    }

    const lockKey = this.scopeLockKey(userId, scope);
    const existingPersist = UserSessionService.inFlightPersist.get(lockKey);
    if (existingPersist) {
      return existingPersist;
    }

    const persistTask = (async () => {
      const result = await this.ensureSessionContext(userId, cache, scope, existingProfile);
      if (result.pendingUpdate) {
        await this.repository.updateUserProfile(
          userId,
          result.pendingUpdate,
          {
            cache,
            existingProfile: existingProfile ?? undefined,
          }
        );
      }
      return result.sessionId;
    })().finally(() => {
      const current = UserSessionService.inFlightPersist.get(lockKey);
      if (current === persistTask) {
        UserSessionService.inFlightPersist.delete(lockKey);
      }
    });

    UserSessionService.inFlightPersist.set(lockKey, persistTask);
    return persistTask;
  }

  async ensureSessionContext(
    userId: string,
    cache?: CacheService,
    scope?: TenantScope,
    existingProfile?: UserProfile | null
  ): Promise<SessionProvisionResult> {
    const cached = this.getCachedSession(userId, cache, scope);
    if (cached) {
      return { sessionId: cached };
    }

    const lockKey = this.scopeLockKey(userId, scope);
    const existingProvision = UserSessionService.inFlightProvision.get(lockKey);
    if (existingProvision) {
      return existingProvision;
    }

    const provisionTask = this.provisionSession(userId, cache, scope, existingProfile).finally(() => {
      const current = UserSessionService.inFlightProvision.get(lockKey);
      if (current === provisionTask) {
        UserSessionService.inFlightProvision.delete(lockKey);
      }
    });

    UserSessionService.inFlightProvision.set(lockKey, provisionTask);
    return provisionTask;
  }

  private scopeLockKey(userId: string, scope?: TenantScope): string {
    if (!scope) return userId;
    return `${userId}:${scope.aid ?? ''}:${scope.uid ?? ''}:${scope.wid ?? ''}`;
  }

  private getCachedSession(userId: string, cache?: CacheService, scope?: TenantScope): string | null {
    const key = this.sessionCacheKey(userId, scope);
    try {
      const scoped = cache?.get<string>(key);
      if (scoped) {
        return scoped;
      }
    } catch {
      /* ignore scoped cache errors */
    }

    try {
      return CacheSingleton.getInstance().get<string>(key) ?? null;
    } catch {
      return null;
    }
  }

  private cacheSessionWithScope(userId: string, sessionId: string, cache: CacheService | undefined, scope?: TenantScope): void {
    const key = this.sessionCacheKey(userId, scope);
    try {
      cache?.set(key, sessionId, SESSION_CACHE_TTL_MS);
    } catch {
      /* ignore scoped cache errors */
    }

    try {
      CacheSingleton.getInstance().set(key, sessionId, SESSION_CACHE_TTL_MS);
    } catch {
      /* ignore global cache errors */
    }
  }

  private sessionCacheKey(userId: string, scope?: TenantScope): string {
    if (!scope) return `conversation-session:${userId}`;
    const aid = typeof scope.aid === 'string' ? scope.aid.trim() : '';
    const uid = typeof scope.uid === 'string' ? scope.uid.trim() : '';
    const wid = typeof scope.wid === 'string' ? scope.wid.trim() : '';
    if (aid && uid && wid) {
      return `conversation-session:${userId}:${aid}:${uid}:${wid}`;
    }
    return `conversation-session:${userId}`;
  }

  private async ensureRemoteSession(ident: { aid: string; uid: string; wid: string }): Promise<string> {
    let latest: Awaited<ReturnType<ConversationHistoryApiClient['findLatestSession']>>;
    try {
      latest = await this.conversationClient.findLatestSession({
        aid: ident.aid,
        uid: ident.uid,
        wid: ident.wid,
      });
    } catch (error) {
      if (process.env.NODE_ENV !== 'test') {
        profileLogger.error('Failed to load existing conversation session', error as Error, {
          userId: maskId(ident.uid),
        });
      }
      throw error instanceof Error ? error : new Error(String(error));
    }

    if (latest?.session_id) {
      assertTenantScopeMatch(ident, {
        aid: latest.aid ?? undefined,
        uid: latest.uid ?? undefined,
        wid: latest.wid ?? undefined,
      });
      return latest.session_id;
    }

    try {
      const created = await this.conversationClient.createSession({
        aid: ident.aid,
        uid: ident.uid,
        wid: ident.wid,
      });
      profileLogger.info('Created new conversation session for user', { userId: maskId(ident.uid), sessionId: created?.session_id });
      return created.session_id;
    } catch (error) {
      profileLogger.error('Failed to create conversation session', error as Error, {
        userId: maskId(ident.uid),
      });
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  private async provisionSession(
    userId: string,
    cache?: CacheService,
    scope?: TenantScope,
    existingProfile?: UserProfile | null
  ): Promise<SessionProvisionResult> {
    const profile = existingProfile ?? await this.repository.getUserProfile(userId, cache);
    const profileSession = profile?.session?.sessionId;
    if (profileSession) {
      let scopeMatchesProfile = true;
      if (scope) {
        try {
          assertTenantScopeMatch(
            {
              aid: scope.aid ?? undefined,
              uid: scope.uid ?? undefined,
              wid: scope.wid ?? undefined,
            },
            {
              aid: profile?.aid ?? undefined,
              uid: profile?.uid ?? undefined,
              wid: profile?.wid ?? undefined,
            }
          );
        } catch (error) {
          scopeMatchesProfile = false;
          if (process.env.NODE_ENV !== 'test') {
            profileLogger.warn('Ignoring profile session due to tenant scope mismatch', {
              userId: maskId(userId),
              profileAid: profile?.aid,
              profileUid: profile?.uid,
              profileWid: profile?.wid,
              scopeAid: scope.aid ?? undefined,
              scopeUid: scope.uid ?? undefined,
              scopeWid: scope.wid ?? undefined,
              code: (error as { code?: string } | undefined)?.code,
            });
          }
        }
      }
      if (scopeMatchesProfile) {
        this.cacheSessionWithScope(userId, profileSession, cache, scope);
        return { sessionId: profileSession };
      }
    }

    const ident = buildAgentIdentifiers(userId, {
      profile,
      overrides: {
        aid: scope?.aid ?? undefined,
        uid: scope?.uid ?? undefined,
        wid: scope?.wid ?? undefined,
      },
    });
    let sessionId: string | null = null;

    if (shouldUseConversationApi) {
      sessionId = await this.ensureRemoteSession(ident);
    } else if (allowProfileApiFallback) {
      sessionId = generateOperationalId('session');
    }

    if (!sessionId) {
      profileLogger.error('Profile API conversation integration disabled outside development/test', undefined, {
        userId: maskId(userId),
      });
      throw new Error('Profile API must be enabled in non-development environments');
    }

    this.cacheSessionWithScope(userId, sessionId, cache, scope);
    return {
      sessionId,
      pendingUpdate: {
        session: { sessionId, userId, lastMessageAt: new Date() },
      },
    };
  }
}
