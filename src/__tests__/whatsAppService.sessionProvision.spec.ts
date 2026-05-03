import { describe, expect, it, vi } from 'vitest';

vi.mock('../infrastructure/langfuse/observability.js', () => ({
  startEventObservation: vi.fn(),
  startSpanObservation: vi.fn(() => ({ id: 'obs-1' })),
  updateObservation: vi.fn(),
  endObservation: vi.fn(),
  updateObservationTrace: vi.fn(),
}));

import { WhatsAppService } from '../infrastructure/persistence/services/WhatsAppService.js';

describe('WhatsAppService session provisioning integration', () => {
  it('passes state.profile to ensureSessionContext and merges pending update into accumulator', async () => {
    const ensureSessionContext = vi.fn().mockResolvedValue({
      sessionId: 'sid-123',
      pendingUpdate: {
        session: {
          sessionId: 'sid-123',
          userId: 'user-123',
          lastMessageAt: new Date('2026-01-01T00:00:00.000Z'),
        },
      },
    });

    type WhatsAppServiceInternals = WhatsAppService & {
      userProfileService: { ensureSessionContext: typeof ensureSessionContext };
      lastActivity: Map<string, number>;
      _setupTracingAndProfile: (
        state: Record<string, unknown>,
        profile: unknown
      ) => Promise<{ sessionId: string }>;
    };
    const service = Object.create(WhatsAppService.prototype) as WhatsAppServiceInternals;
    service.userProfileService = { ensureSessionContext };
    service.lastActivity = new Map<string, number>();

    const profile = {
      _id: 'profile-1',
      aid: 'aid-1',
      uid: 'uid-1',
      wid: 'wid-1',
      active: true,
      kyte_user: false,
      creationDate: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    };

    const state = {
      userId: 'user-123',
      profile,
      languageCode: 'en',
      messageText: 'hello',
      hasMedia: false,
      requestId: 'req-1',
      messageId: 'msg-1',
      pendingProfileUpdate: {
        preferences: { language: 'en' },
      },
      cache: { id: 'cache-1' },
    };

    const result = await service._setupTracingAndProfile(state, null);

    expect(result.sessionId).toBe('sid-123');
    expect(ensureSessionContext).toHaveBeenCalledWith(
      'user-123',
      state.cache,
      { aid: 'aid-1', uid: 'uid-1', wid: 'wid-1' },
      state.profile
    );
    expect(state.pendingProfileUpdate.preferences).toEqual({ language: 'en' });
    expect(state.pendingProfileUpdate.session).toMatchObject({
      sessionId: 'sid-123',
      userId: 'user-123',
    });
    expect(state.pendingProfileUpdate.progress).toMatchObject({
      last_proactive_at: expect.any(Date),
    });
  });
});
