import type { FastifyRequest, FastifyReply } from 'fastify';
import {
  CreateSessionBodySchema,
  RegisterIdentityBodySchema,
  ValidatePhoneBodySchema,
  KaiBodySchema,
} from './schemas/kaiSchemas.js';
import type { UserProfileService } from '../../../infrastructure/persistence/services/UserProfileService.js';
import { createLogger } from '../../../shared/utils/logging.js';
import { smartAssistantApiClient, type SmartAssistantApiClient } from '../../../infrastructure/external/clients/smartAssistant/SmartAssistantApiClient.js';
import { httpStatusFromError } from '../../../infrastructure/external/clients/http/errorStatus.js';

const logger = createLogger('KaiController');

export class KaiController {
  constructor(
    private readonly userProfileService: UserProfileService,
    private readonly smartAssistantClient: Pick<SmartAssistantApiClient, 'askKai' | 'validatePhone' | 'registerIdentity'> = smartAssistantApiClient,
  ) {}

  async createConversationSession(request: FastifyRequest, reply: FastifyReply) {
    const body = CreateSessionBodySchema.parse(request.body);
    const session = await this.userProfileService.ensureSessionContext(body.wid);
    return reply.send({
      _id: `mb_${session.sessionId}_0001`,
      session_id: session.sessionId,
      messages: [],
      active: true,
      title: null,
    });
  }

  async validatePhone(request: FastifyRequest, reply: FastifyReply) {
    const body = ValidatePhoneBodySchema.parse(request.body);

    try {
      const result = await this.smartAssistantClient.validatePhone(body);
      return reply.send(result);
    } catch (err) {
      if (process.env.NODE_ENV !== 'test') {
        logger.error('validate-phone failed', err as Error, { wid: body.phone });
      }
      return reply.status(503).send({ error: 'service_unavailable' });
    }
  }

  async registerIdentity(request: FastifyRequest, reply: FastifyReply) {
    const body = RegisterIdentityBodySchema.parse(request.body);

    try {
      const result = await this.smartAssistantClient.registerIdentity(body);
      return reply.send(result);
    } catch (err) {
      if (process.env.NODE_ENV !== 'test') {
        logger.error('register-identity failed', err as Error, { wid: body.phone, aid: body.aid });
      }
      const downstreamStatus = httpStatusFromError(err);
      if (Number.isFinite(downstreamStatus) && downstreamStatus >= 400) {
        const responseBody = (err as { responseBody?: unknown } | null)?.responseBody;
        const fallbackBody = err instanceof Error ? { error: err.message } : { error: 'service_unavailable' };
        return reply.status(downstreamStatus).send(responseBody ?? fallbackBody);
      }
      return reply.status(503).send({ error: 'service_unavailable' });
    }
  }

  async kai(request: FastifyRequest, reply: FastifyReply) {
    const { phone, question } = KaiBodySchema.parse(request.body);

    try {
      const result = await this.smartAssistantClient.askKai({ phone, question });
      return reply.send(result);
    } catch (err) {
      if (process.env.NODE_ENV !== 'test') {
        logger.error('/kai handler failed', err as Error, { wid: phone });
      }
      return reply.status(503).send({ error: 'service_unavailable' });
    }
  }
}
