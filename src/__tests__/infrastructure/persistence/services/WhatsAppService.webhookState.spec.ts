import { describe, expect, it, vi } from 'vitest';

import { WhatsAppService, type WebhookState } from '../../../../infrastructure/persistence/services/WhatsAppService.js';
import type { ObservationHandle } from '../../../../infrastructure/langfuse/observability.js';
import type { UserProfileService } from '../../../../infrastructure/persistence/services/UserProfileService.js';

interface WhatsAppServicePrivateApi {
  _setupTracingAndProfile: (
    state: WebhookState,
    ingressObservation: ObservationHandle
  ) => Promise<WebhookState>;
  flushPendingProfileUpdate: (
    userId: string,
    pendingUpdate: Partial<WebhookState['pendingProfileUpdate']>,
    cache?: unknown
  ) => void;
}

function createWebhookService() {
  const ensureSessionContext = vi.fn<(...args: unknown[]) => Promise<{ sessionId: string; pendingUpdate: null }>>().mockResolvedValue({
    sessionId: 'session-123',
    pendingUpdate: null,
  });
  const service = new WhatsAppService({
    ensureSessionContext,
  } as unknown as UserProfileService);

  return {
    ensureSessionContext,
    privateApi: service as unknown as WhatsAppServicePrivateApi,
  };
}

function createState(): WebhookState {
  return {
    profile: null,
    sessionId: null,
    locale: 'pt-BR',
    pendingProfileUpdate: {},
    traceId: '',
    userId: '5511991604758',
    languageCode: 'pt',
    languagePreference: 'pt-BR',
    messageId: 'wamid.test-1',
    messageText: 'teste de mensagem',
    hasMedia: false,
    mediaType: 'text',
    userMessageObservation: null,
    cache: undefined,
    requestId: 'req-1',
  };
}

describe('WhatsAppService _setupTracingAndProfile', () => {
  it('returns state satisfying WebhookState and populates session fields', async () => {
    const { ensureSessionContext, privateApi } = createWebhookService();
    const initialState: WebhookState = createState();

    const result: WebhookState = await privateApi._setupTracingAndProfile(initialState, null);

    expect(result.sessionId).toBe('session-123');
    expect(result.pendingProfileUpdate.session).toMatchObject({
      sessionId: 'session-123',
      userId: '5511991604758',
    });
    expect(result.pendingProfileUpdate.progress).toMatchObject({
      last_proactive_at: expect.any(Date),
    });
    expect(ensureSessionContext).toHaveBeenCalledWith('5511991604758', undefined, {
      aid: '5511991604758',
      uid: '5511991604758',
      wid: '5511991604758',
    }, null);
  });

  it('keeps callers typed against WebhookState fields', async () => {
    const { privateApi } = createWebhookService();

    const result = await privateApi._setupTracingAndProfile(createState(), null);

    const readSessionId = (state: WebhookState): string | null => state.sessionId;

    expect(readSessionId(result)).toBe('session-123');
  });

  it('flushes pending profile updates without stale existingProfile argument', () => {
    const updateUserProfile = vi.fn().mockResolvedValue({});
    const service = Object.create(WhatsAppService.prototype) as WhatsAppServicePrivateApi & {
      userProfileService: { updateUserProfile: typeof updateUserProfile };
    };
    service.userProfileService = { updateUserProfile };

    const pendingUpdate = {
      progress: { last_message_at: new Date('2026-03-12T12:00:00.000Z') },
    };

    service.flushPendingProfileUpdate('5511991604758', pendingUpdate, undefined);

    expect(updateUserProfile).toHaveBeenCalledWith(
      '5511991604758',
      pendingUpdate,
      { cache: undefined }
    );
    expect(updateUserProfile.mock.calls[0]).toHaveLength(3);
  });
});

// DEF-2-003: sendTypingIndicator sends status: 'read' instead of 'typing'
// The method is named sendTypingIndicator but sends WhatsApp status 'read'.
// The WhatsApp API expects 'typing' for typing indicators, not 'read'.
describe('WhatsAppService sendTypingIndicator payload', () => {
  it('sends status: "typing" (not "read") in the HTTP request body', async () => {
    const mockRequest = vi.fn().mockResolvedValue({ success: true });
    const mockUserProfileService = {
      ensureSessionContext: vi.fn().mockResolvedValue({ sessionId: 's1', pendingUpdate: null }),
    } as unknown as UserProfileService;

    // @ts-ignore - we only need a partial construction`)
    const service = new WhatsAppService(mockUserProfileService);

    // Replace the httpClient with our mock
    const httpClientSpy = vi.spyOn((service as any).httpClient, 'request').mockImplementation(mockRequest);

    await (service as any).sendTypingIndicator('wamid.test-123', 'text');

    expect(mockRequest).toHaveBeenCalled();
    const call = mockRequest.mock.calls[0];
    const body = call[0]?.body;
    expect(body?.status).toBe('typing');
    expect(body?.status).not.toBe('read');
  });
});
