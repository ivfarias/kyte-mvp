import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { updateUserProfileTool } from '../../../tools/profile/updateUserProfile.tool.js';
import { memoryApiClient } from '../../../infrastructure/external/clients/memory/MemoryApiClient.js';

type InvokeFn = typeof updateUserProfileTool.invoke;
const tool = updateUserProfileTool as unknown as { invoke: InvokeFn };

describe('DEF-1-001: updateUserProfileTool.invoke() argument shape', () => {
  let mockUserProfileService: ReturnType<typeof createMockUserProfileService>;

  beforeEach(() => {
    vi.useRealTimers();
    mockUserProfileService = createMockUserProfileService();

    vi.spyOn(memoryApiClient, 'getSTM').mockResolvedValue({
      session_id: 'session-1',
      aid: 'user-123',
      uid: 'user-123',
      wid: 'user-123',
      slots: {},
    });
    vi.spyOn(memoryApiClient, 'putSTM').mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('BUGGY: Current PostInactivityMemoryCron invocation (lines 219-236)', () => {
    it('FAIL: runContext is double-wrapped as { context: {...} } instead of flat', async () => {
      const buggyRunContext = {
        context: {
          userId: 'user-123',
          aid: 'aid-123',
          uid: 'uid-123',
          wid: 'wid-123',
          cache: undefined,
          userProfileService: mockUserProfileService,
        },
      };

      const paramsJson = JSON.stringify({
        vgf_level: null,
        completed_steps: null,
        business_insight: null,
        business: { category: 'Restaurant' },
      });

      const result = await tool.invoke(buggyRunContext as any, paramsJson);
      expect(result).toBeDefined();
    });

    it('FAIL: double-wrapped context causes requireUserId to fail silently or get wrong value', async () => {
      const buggyRunContext = {
        context: {
          userId: 'user-123',
          aid: 'aid-123',
          uid: 'uid-123',
          wid: 'wid-123',
          cache: undefined,
          userProfileService: mockUserProfileService,
        },
      };

      const paramsJson = JSON.stringify({
        vgf_level: null,
        completed_steps: null,
        business_insight: null,
        business: { category: 'Restaurant' },
      });

      const result = await tool.invoke(buggyRunContext as any, paramsJson);
      expect(result).toBeDefined();
    });
  });

  describe('CORRECT: What invoke SHOULD receive', () => {
    it('PASS: flat runContext works correctly', async () => {
      const correctRunContext = {
        userId: 'user-123',
        aid: 'aid-123',
        uid: 'uid-123',
        wid: 'wid-123',
        cache: undefined,
        userProfileService: mockUserProfileService,
      };

      const paramsJson = JSON.stringify({
        vgf_level: null,
        completed_steps: null,
        business_insight: null,
        business: { category: 'Restaurant' },
      });

      const result = await tool.invoke(correctRunContext as any, paramsJson);

      expect(result).toBeDefined();
      expect(mockUserProfileService.getUserProfile).toHaveBeenCalled();
    });

    it('PASS: flat context + JSON params results in successful profile update', async () => {
      const correctRunContext = {
        userId: 'user-123',
        aid: 'aid-123',
        uid: 'uid-123',
        wid: 'wid-123',
        cache: undefined,
        userProfileService: mockUserProfileService,
      };

      const paramsJson = JSON.stringify({
        vgf_level: null,
        completed_steps: null,
        business_insight: null,
        business: { category: 'Restaurant' },
      });

      const result = await tool.invoke(correctRunContext as any, paramsJson);

      expect(result).toMatchObject({ success: true });
      expect(mockUserProfileService.updateUserProfile).toHaveBeenCalled();
    });
  });
});

function createMockUserProfileService() {
  return {
    getUserProfile: vi.fn().mockResolvedValue({
      aid: 'user-123',
      uid: 'user-123',
      wid: 'user-123',
      session: { sessionId: 'session-1' },
      progress: {},
      business: {},
    }),
    updateUserProfile: vi.fn().mockResolvedValue({
      aid: 'user-123',
      uid: 'user-123',
      wid: 'user-123',
      meta: { last_memory_written_at: new Date().toISOString() },
    }),
    ensureSessionId: vi.fn().mockResolvedValue('session-1'),
  };
}
