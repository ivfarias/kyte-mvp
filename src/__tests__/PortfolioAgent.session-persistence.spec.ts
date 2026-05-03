import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PortfolioAgent } from '../agents/PortfolioAgent.js';
import type { UserProfileService } from '../infrastructure/persistence/services/UserProfileService.js';
import { createConversationState } from '../shared/types/UserProfile.js';
import type { UserProfile } from '../shared/types/UserProfile.js';

describe('PortfolioAgent: shouldPersistSessionUpdate', () => {
  let mockUserProfileService: UserProfileService;
  let agent: PortfolioAgent;

  type PortfolioAgentInternals = {
    shouldPersistSessionUpdate: (
      persistedProfile: UserProfile | null | undefined,
      effectiveProfile: UserProfile | null | undefined,
      sessionId: string,
      userId: string
    ) => boolean;
  };

  const getInternals = (agent: PortfolioAgent): PortfolioAgent & PortfolioAgentInternals =>
    agent as unknown as PortfolioAgent & PortfolioAgentInternals;

  const createProfile = (
    userId: string,
    sessionId: string,
    sessionOverrides: Partial<UserProfile['session']> = {}
  ): UserProfile => ({
    _id: userId,
    aid: userId,
    uid: userId,
    wid: userId,
    active: true,
    kyte_user: false,
    creationDate: new Date(),
    updatedAt: new Date(),
    session: {
      sessionId,
      userId,
      lastTraceId: 'trace-1',
      lastRunId: 'run-1',
      lastMessageAt: new Date('2024-01-01T00:00:00Z'),
      lastResponseId: 'resp-1',
      conversationState: null,
      ...sessionOverrides,
    },
  });

  beforeEach(() => {
    mockUserProfileService = {
      getUserProfile: vi.fn(),
      updateUserProfile: vi.fn(),
      loadConversationThread: vi.fn(),
    } as unknown as UserProfileService;
    agent = new PortfolioAgent(mockUserProfileService);
  });

  it('returns false when effectiveProfile has no session', () => {
    const result = getInternals(agent).shouldPersistSessionUpdate({}, {} as UserProfile, 'sid', 'uid');
    expect(result).toBe(false);
  });

  it('returns false when snapshots are identical', () => {
    const profile = createProfile('uid', 'sid');
    const result = getInternals(agent).shouldPersistSessionUpdate(profile, profile, 'sid', 'uid');
    expect(result).toBe(false);
  });

  it('returns true when session field differs between snapshots', () => {
    const persisted = createProfile('uid', 'sid');
    const effective = createProfile('uid', 'sid', { lastTraceId: 'trace-2' });
    const result = getInternals(agent).shouldPersistSessionUpdate(persisted, effective, 'sid', 'uid');
    expect(result).toBe(true);
  });

  it('returns true when lastMessageAt differs', () => {
    const persisted = createProfile('uid', 'sid');
    const effective = createProfile('uid', 'sid', {
      lastMessageAt: new Date('2024-01-02T00:00:00Z'),
    });
    const result = getInternals(agent).shouldPersistSessionUpdate(persisted, effective, 'sid', 'uid');
    expect(result).toBe(true);
  });

  it('returns true when conversationState differs', () => {
    const persisted = createProfile('uid', 'sid');
    const effective = createProfile('uid', 'sid', {
      conversationState: createConversationState({ pendingUserIntent: 'connect_kyte_account' }),
    });
    const result = getInternals(agent).shouldPersistSessionUpdate(persisted, effective, 'sid', 'uid');
    expect(result).toBe(true);
  });

  it('returns false when conversationState is value-equal but recreated', () => {
    const persisted = createProfile('uid', 'sid', {
      conversationState: createConversationState({ pendingUserIntent: 'connect_kyte_account' }),
    });
    const effective = createProfile('uid', 'sid', {
      conversationState: createConversationState({ pendingUserIntent: 'connect_kyte_account' }),
    });

    const result = getInternals(agent).shouldPersistSessionUpdate(persisted, effective, 'sid', 'uid');

    expect(result).toBe(false);
  });

  it('returns true when persistedProfile is null (currentSnapshot is null, nextSnapshot is not)', () => {
    const effective = createProfile('uid', 'sid');
    const result = getInternals(agent).shouldPersistSessionUpdate(null, effective, 'sid', 'uid');
    // Current behavior: when persistedProfile is null, currentSnapshot=null but nextSnapshot has values
    expect(result).toBe(true);
  });

  it('returns true when persistedProfile has no session but effective does', () => {
    const effective = createProfile('uid', 'sid');
    const persisted = { _id: 'uid', aid: 'uid', uid: 'uid', wid: 'uid', active: true, kyte_user: false, creationDate: new Date(), updatedAt: new Date() } as UserProfile;
    const result = getInternals(agent).shouldPersistSessionUpdate(persisted, effective, 'sid', 'uid');
    expect(result).toBe(true);
  });
});
