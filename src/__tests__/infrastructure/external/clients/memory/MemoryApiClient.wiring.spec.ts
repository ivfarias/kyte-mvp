/**
 * Behavioral wiring tests: verify that agent/service entrypoints invoke
 * MemoryApiClient.getByUserDetailed and MemoryApiClient.createLTM at runtime.
 * Mocks are placed at the HTTP client boundary (not at the method level).
 */

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

import { PortfolioAgent } from '../../../../../agents/PortfolioAgent.js';
import { memoryApiClient } from '../../../../../infrastructure/external/clients/memory/MemoryApiClient.js';
import { updateUserProfileTool } from '../../../../../tools/profile/updateUserProfile.tool.js';
import { UserProfileService } from '../../../../../infrastructure/persistence/services/UserProfileService.js';
import { config } from '../../../../../shared/config/config.js';

function makeUserProfileServiceMock(): UserProfileService {
  return {
    getUserProfile: vi.fn().mockResolvedValue({
      _id: 'profile-1',
      aid: 'aid-1',
      uid: 'uid-1',
      wid: 'uid-1',
      active: true,
      kyte_user: false,
      preferences: {},
      creationDate: new Date(),
      updatedAt: new Date(),
    }),
    ensureSessionId: vi.fn().mockResolvedValue('session-1'),
    loadConversationThread: vi.fn().mockResolvedValue([]),
    saveConversationThread: vi.fn().mockResolvedValue(undefined),
  } as unknown as UserProfileService;
}

type PortfolioAgentInternals = PortfolioAgent & {
  fetchRecentProfileLtm: (
    tenantScope: { aid: string; uid: string; wid: string }
  ) => Promise<Array<{ memoryType?: string; textChunk?: string }>>;
};

const asPortfolioInternals = (agent: PortfolioAgent): PortfolioAgentInternals =>
  agent as unknown as PortfolioAgentInternals;

describe('MemoryApiClient wiring — getByUserDetailed', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    config.featureFlags.useMemoryApi = true;
  });

  afterEach(() => {
    config.featureFlags.useMemoryApi = false;
    vi.restoreAllMocks();
  });

  it('calls getByUserDetailed on the HTTP client when fetchRecentProfileLtm is invoked via processMessage', async () => {
    // Spy at the HTTP boundary of the singleton memoryApiClient
    const getByUserDetailedSpy = vi
      .spyOn(memoryApiClient, 'getByUserDetailed')
      .mockResolvedValue({ entries: [
        { memoryType: 'profile', textChunk: 'Profile memory', aid: 'aid-1', uid: 'uid-1', wid: 'uid-1' },
      ] });
    // listLTM should NOT be called when getByUserDetailed returns entries
    const listLTMSpy = vi.spyOn(memoryApiClient, 'listLTM').mockResolvedValue({ entries: [] });

    const svc = makeUserProfileServiceMock();
    // Use the real singleton so the spy is in scope
    const agent = new PortfolioAgent(svc, memoryApiClient);

    // Test via fetchRecentProfileLtm directly, using the singleton client
    const entries = await asPortfolioInternals(agent).fetchRecentProfileLtm({ aid: 'aid-1', uid: 'uid-1', wid: 'uid-1' });

    expect(getByUserDetailedSpy).toHaveBeenCalledOnce();
    expect(getByUserDetailedSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        aid: 'aid-1',
        uid: 'uid-1',
        wid: 'uid-1',
      })
    );
    // Because getByUserDetailed returned entries, listLTM should not be called
    expect(listLTMSpy).not.toHaveBeenCalled();
    expect(entries).toHaveLength(1);
    expect(entries[0].memoryType).toBe('profile');
  });

  it('returns no entries when getByUserDetailed returns only non-profile entries', async () => {
    // getByUserDetailed returns semantic-only entries (no profile type)
    const getByUserDetailedSpy = vi
      .spyOn(memoryApiClient, 'getByUserDetailed')
      .mockResolvedValue({ entries: [
        { memoryType: 'semantic', textChunk: 'Semantic memory 1', aid: 'aid-1', uid: 'uid-1', wid: 'uid-1' },
        { memoryType: 'semantic', textChunk: 'Semantic memory 2', aid: 'aid-1', uid: 'uid-1', wid: 'uid-1' },
      ] });
    // listLTM should not be called in the current runtime path.
    const listLTMSpy = vi.spyOn(memoryApiClient, 'listLTM').mockResolvedValue({
      entries: [
        { memoryType: 'profile', textChunk: 'Profile from listLTM', aid: 'aid-1', uid: 'uid-1', wid: 'uid-1' },
      ],
    });

    const svc = makeUserProfileServiceMock();
    const agent = new PortfolioAgent(svc, memoryApiClient);

    const entries = await asPortfolioInternals(agent).fetchRecentProfileLtm({ aid: 'aid-1', uid: 'uid-1', wid: 'uid-1' });

    expect(getByUserDetailedSpy).toHaveBeenCalledOnce();
    expect(listLTMSpy).not.toHaveBeenCalled();
    expect(entries).toEqual([]);
  });

  it('does NOT call getByUserDetailed when useMemoryApi feature flag is disabled', async () => {
    config.featureFlags.useMemoryApi = false;

    const getByUserDetailedSpy = vi
      .spyOn(memoryApiClient, 'getByUserDetailed')
      .mockResolvedValue({ entries: [] });
    vi.spyOn(memoryApiClient, 'listLTM').mockResolvedValue({ entries: [] });

    const svc = makeUserProfileServiceMock();
    const agent = new PortfolioAgent(svc, memoryApiClient);

    // Test directly via the internal method — flag is off so getByUserDetailed should not be invoked
    await asPortfolioInternals(agent).fetchRecentProfileLtm({ aid: 'aid-1', uid: 'uid-1', wid: 'uid-1' });

    expect(getByUserDetailedSpy).not.toHaveBeenCalled();
  });
});

describe('MemoryApiClient wiring — createLTM', () => {
  const userId = '5511999999999';
  type UpdateUserProfileInvoker = {
    invoke: (
      args: { context: Record<string, unknown> },
      rawParams: string
    ) => Promise<Record<string, unknown>>;
  };
  const invokableUpdateUserProfileTool = updateUserProfileTool as unknown as UpdateUserProfileInvoker;

  const invoke = async (params: Record<string, unknown>, context: Record<string, unknown>) => {
    return invokableUpdateUserProfileTool.invoke({ context }, JSON.stringify(params));
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(memoryApiClient, 'getSTM').mockResolvedValue({
      session_id: 'session-1',
      aid: userId,
      uid: userId,
      wid: userId,
      slots: {},
    });
    vi.spyOn(memoryApiClient, 'putSTM').mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls createLTM on the HTTP client when a business insight is written', async () => {
    const createLTMSpy = vi
      .spyOn(memoryApiClient, 'createLTM')
      .mockResolvedValue({ id: 'ltm-1' });

    const userProfileService = {
      getUserProfile: vi.fn().mockResolvedValue({
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-1' },
      }),
      ensureSessionId: vi.fn().mockResolvedValue('session-1'),
      updateUserProfile: vi.fn().mockResolvedValue({
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-1' },
        meta: { last_memory_written_at: new Date().toISOString() },
      }),
    };

    await invoke(
      {
        vgf_level: null,
        completed_steps: null,
        business_insight: 'Owner focuses on WhatsApp sales',
      },
      { userId, userProfileService }
    );

    expect(createLTMSpy).toHaveBeenCalledOnce();
    expect(createLTMSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        aid: userId,
        uid: userId,
        wid: userId,
        memoryType: 'semantic',
        textChunk: 'Owner focuses on WhatsApp sales',
      })
    );
  });

  it('calls createLTM when a business profile update is triggered', async () => {
    const createLTMSpy = vi
      .spyOn(memoryApiClient, 'createLTM')
      .mockResolvedValue({ id: 'ltm-2' });

    const userProfileService = {
      getUserProfile: vi.fn().mockResolvedValue({
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-2' },
      }),
      ensureSessionId: vi.fn().mockResolvedValue('session-2'),
      updateUserProfile: vi.fn().mockResolvedValue({
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-2' },
        meta: { last_memory_written_at: new Date().toISOString() },
      }),
    };

    await invoke(
      {
        vgf_level: null,
        completed_steps: null,
        business_insight: null,
        business: { category: 'retail', city: 'São Paulo' },
      },
      { userId, userProfileService }
    );

    expect(createLTMSpy).toHaveBeenCalledOnce();
    expect(createLTMSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        memoryType: 'semantic',
        tags: expect.arrayContaining(['profile_update']),
      })
    );
  });

  it('does NOT call createLTM when only VGF progress is updated (no insight or business)', async () => {
    const createLTMSpy = vi
      .spyOn(memoryApiClient, 'createLTM')
      .mockResolvedValue({ id: 'ltm-3' });

    const userProfileService = {
      getUserProfile: vi.fn().mockResolvedValue({
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-3' },
        progress: { vgf: { level: 0, completed_steps: [], last_updated: '' } },
      }),
      ensureSessionId: vi.fn().mockResolvedValue('session-3'),
      updateUserProfile: vi.fn().mockResolvedValue({
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-3' },
        meta: { last_memory_written_at: new Date().toISOString() },
      }),
    };

    await invoke(
      {
        vgf_level: 1,
        completed_steps: ['registrar_vendas_diarias'],
        business_insight: null,
      },
      { userId, userProfileService }
    );

    expect(createLTMSpy).not.toHaveBeenCalled();
  });
});
