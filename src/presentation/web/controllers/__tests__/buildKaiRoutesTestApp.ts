import Fastify from 'fastify';
import { vi } from 'vitest';
import { ZodError } from 'zod';

import type { UserProfileService } from '../../../../infrastructure/persistence/services/UserProfileService.js';
import type {
  SmartAssistantApiClient,
  SmartAssistantAskKaiResponse,
  SmartAssistantRegisterIdentityResponse,
  SmartAssistantValidatePhoneResponse,
} from '../../../../infrastructure/external/clients/smartAssistant/SmartAssistantApiClient.js';

type KaiSmartAssistantStub = Pick<
  SmartAssistantApiClient,
  'askKai' | 'validatePhone' | 'registerIdentity'
>;

type BuildKaiRoutesTestAppOptions = {
  userProfileServiceOverrides?: Partial<UserProfileService>;
  smartAssistantOverrides?: Partial<KaiSmartAssistantStub>;
};

export async function buildKaiRoutesTestApp(options?: BuildKaiRoutesTestAppOptions) {
  const { registerKaiRoutes } = await import('../../routes/KaiRoutes.js');
  const app = Fastify();

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError || (error as { issues?: unknown })?.issues) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request body',
          details: (error as ZodError).issues ?? [],
        },
      });
    }
    return reply.status(500).send({ error: 'Internal Server Error' });
  });

  const defaultUserProfileService = {
    getUserProfile: vi.fn().mockResolvedValue(null),
    ensureSessionId: vi.fn().mockResolvedValue('session-1'),
    ensureSessionContext: vi.fn().mockResolvedValue({ sessionId: 'session-1' }),
    loadConversationThread: vi.fn().mockResolvedValue([]),
    saveConversationThread: vi.fn().mockResolvedValue(undefined),
    updateUserProfile: vi.fn().mockResolvedValue(undefined),
  } as unknown as UserProfileService;

  const defaultSmartAssistantClient: KaiSmartAssistantStub = {
    askKai: vi.fn<(...args: unknown[]) => Promise<SmartAssistantAskKaiResponse>>().mockResolvedValue({
      response: 'Sua loja possui 1 produto.',
      agent: 'kyte-unified-agent',
      found: true,
    }),
    validatePhone: vi.fn<
      (...args: unknown[]) => Promise<SmartAssistantValidatePhoneResponse>
    >().mockResolvedValue({
      found: true,
      aid: 'aid123',
      uid: 'uid123',
      name: 'Owner',
      email: 'user@test.com',
      is_owner: true,
      plan: 'pro',
      plan_status: 'paid',
      saved_to_bank: null,
      message: null,
    }),
    registerIdentity: vi
      .fn<(...args: unknown[]) => Promise<SmartAssistantRegisterIdentityResponse>>()
      .mockResolvedValue({
        registered: true,
        phone: '+5551999998888',
        aid: 'aid123',
        message: 'already registered',
      }),
  };

  registerKaiRoutes(app, {
    userProfileService: {
      ...defaultUserProfileService,
      ...(options?.userProfileServiceOverrides ?? {}),
    } as UserProfileService,
    smartAssistantClient: {
      ...defaultSmartAssistantClient,
      ...(options?.smartAssistantOverrides ?? {}),
    },
  });

  return app;
}
