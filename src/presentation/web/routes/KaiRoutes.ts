import type { FastifyInstance } from 'fastify';
import { KaiController } from '../controllers/KaiController.js';
import type { UserProfileService } from '../../../infrastructure/persistence/services/UserProfileService.js';
import type { SmartAssistantApiClient } from '../../../infrastructure/external/clients/smartAssistant/SmartAssistantApiClient.js';

export interface KaiRouteDeps {
  userProfileService: UserProfileService;
  smartAssistantClient?: Pick<SmartAssistantApiClient, 'askKai' | 'validatePhone' | 'registerIdentity'>;
}

export function registerKaiRoutes(fastify: FastifyInstance, deps: KaiRouteDeps): void {
  const controller = new KaiController(deps.userProfileService, deps.smartAssistantClient);

  fastify.post('/create-conversation-session', (req, reply) =>
    controller.createConversationSession(req, reply)
  );

  fastify.post('/kai/validate-phone', (req, reply) =>
    controller.validatePhone(req, reply)
  );

  fastify.post('/kai/register-identity', (req, reply) =>
    controller.registerIdentity(req, reply)
  );

  fastify.post('/kai', (req, reply) => controller.kai(req, reply));
}
