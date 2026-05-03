import { PortfolioAgent } from '../../agents/PortfolioAgent.js';
import { DevSessionCollector, setActiveCollector } from '../../agents/utils/DevSessionCollector.js';
import { FakeModel } from './FakeModel.js';
import type { UserProfileService } from '../../infrastructure/persistence/services/UserProfileService.js';
import type { UserProfile } from '../../shared/types/UserProfile.js';
import type { RuntimeTurnEntry } from '../../agents/utils/DevSessionCollector.js';
import { vi } from 'vitest';

export function createCache(
  userId: string,
  pendingUserIntent?: string | null,
  postConnectFeature?: string | null
) {
  let currentPendingUserIntent = pendingUserIntent ?? undefined;
  let currentPostConnectFeature = postConnectFeature ?? undefined;

  return {
    get: vi.fn((key: string) =>
      key === `pendingUserIntent:${userId}`
        ? currentPendingUserIntent
        : key === `postConnectFeature:${userId}`
          ? currentPostConnectFeature
          : undefined
    ),
    set: vi.fn((key: string, value: string) => {
      if (key === `pendingUserIntent:${userId}`) {
        currentPendingUserIntent = value;
      }
      if (key === `postConnectFeature:${userId}`) {
        currentPostConnectFeature = value;
      }
    }),
    delete: vi.fn((key: string) => {
      if (key === `pendingUserIntent:${userId}`) {
        currentPendingUserIntent = undefined;
      }
      if (key === `postConnectFeature:${userId}`) {
        currentPostConnectFeature = undefined;
      }
    }),
  };
}

export function createTestProfile(userId: string, overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    _id: 'profile-123',
    aid: userId,
    uid: userId,
    wid: userId,
    active: true,
    kyte_user: false,
    preferences: {},
    creationDate: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

export function createPortfolioAgentTestHarness(agentResponse = 'mocked agent response') {
  const userProfileServiceMock = {
    getUserProfile: vi.fn(),
    ensureSessionId: vi.fn().mockResolvedValue('mock-session-id'),
    loadConversationThread: vi.fn().mockResolvedValue([]),
    saveConversationThread: vi.fn().mockResolvedValue(undefined),
    updateUserProfile: vi.fn(),
  } as unknown as UserProfileService;

  const fakeModel = new FakeModel(agentResponse);

  const collector = new DevSessionCollector();

  function setupCollector() {
    setActiveCollector(collector);
  }

  function teardownCollector() {
    setActiveCollector(null);
  }

  function createAgent() {
    return new PortfolioAgent(userProfileServiceMock, undefined, { testModelOverride: fakeModel });
  }

  async function runAndCapture(
    message: string,
    options: { userId?: string; requestId?: string; metadata?: Record<string, unknown> } = {}
  ): Promise<RuntimeTurnEntry[]> {
    setupCollector();
    const agent = createAgent();
    try {
      await agent.processMessage(message, {
        userId: options.userId ?? '551199999999',
        requestId: options.requestId,
        metadata: options.metadata,
      });
    } finally {
      teardownCollector();
    }
    return collector.getRuntimeTurns();
  }

  return {
    userProfileServiceMock,
    fakeModel,
    /** @deprecated use fakeModel.callCount instead */
    runAgentSpy: null as null,
    collector,
    createAgent,
    setupCollector,
    teardownCollector,
    runAndCapture,
  };
}
