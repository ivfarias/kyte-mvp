import type { FastifyReply, FastifyRequest } from 'fastify';

import { HeartbeatOrchestrator } from '../../../agents/orchestration/HeartbeatOrchestrator.js';
import type { HeartbeatExecution } from '../../../agents/orchestration/HeartbeatOrchestrator.js';
import { heartbeatRuleService } from '../../../infrastructure/persistence/services/HeartbeatRuleService.js';
import { CacheService } from '../../../infrastructure/persistence/services/CacheService.js';
import { UserProfileService } from '../../../infrastructure/persistence/services/UserProfileService.js';
import { WhatsAppService } from '../../../infrastructure/persistence/services/WhatsAppService.js';
import { config } from '../../../shared/config/config.js';
import { asString } from '../../../shared/utils/stringHelpers.js';
import { timingSafeBearerMatch } from '../../../shared/utils/timingSafeAuth.js';
import { createLogger } from '../../../shared/utils/logging.js';
import type { HeartbeatContractInput } from '../../../agents/contracts/heartbeat.contract.js';

const log = createLogger('HeartbeatTick');
const HEARTBEAT_EMPTY_OUTBOUND_ERROR = 'HEARTBEAT_EMPTY_OUTBOUND';
const HEARTBEAT_WHATSAPP_CONFIG_MISSING_ERROR = 'HEARTBEAT_WHATSAPP_CONFIG_MISSING';

interface HeartbeatTickRuntime {
  orchestrator: Pick<HeartbeatOrchestrator, 'tick'>;
  expectedSecret: string;
}

interface HeartbeatOutboundMessageInput {
  actionType: HeartbeatExecution['actionType'];
  action: string;
  modelResponse: string;
}

let cachedRuntime: HeartbeatTickRuntime | null = null;

export function resolveHeartbeatOutboundMessage(input: HeartbeatOutboundMessageInput): string | null {
  const response = asString(input.modelResponse);
  if (response) return response;
  if (input.actionType !== 'reminder') return null;
  return asString(input.action) ?? null;
}

function buildOperationExecutionPrompt(execution: HeartbeatExecution): string {
  const payload = execution.payload && typeof execution.payload === 'object'
    ? JSON.stringify(execution.payload, null, 2)
    : '';
  const payloadBlock = payload
    ? `\n\nOperation payload (structured):\n${payload}`
    : '';
  return `[HEARTBEAT_OPERATION]\n${execution.action}${payloadBlock}`;
}

function buildRuntime(): HeartbeatTickRuntime {
  if (cachedRuntime) return cachedRuntime;

  const userProfileService = new UserProfileService();
  const whatsAppService = new WhatsAppService(userProfileService);
  const cache = CacheService.getInstance();

  const orchestrator = new HeartbeatOrchestrator(heartbeatRuleService, async (userId, execution, rule) => {
    const action = asString(execution.action);
    if (!action) return;
    const actionType = execution.actionType ?? 'reminder';
    const errorContext = { userId, ruleId: rule.id, actionType };

    const heartbeatContext: HeartbeatContractInput = {
      actionType,
      action,
      ruleId: rule.id,
      trigger: rule.trigger === 'poll' ? 'poll' : 'cron',
      schedule: rule.schedule,
      timeZone: rule.timeZone,
      payload: execution.payload,
    };

    if (actionType === 'operation') {
      const operationPrompt = buildOperationExecutionPrompt(execution);
      await whatsAppService.processMessage(operationPrompt, userId, cache, `heartbeat-op-${Date.now()}`, 'pt', {
        heartbeatContext,
      });
      return;
    }

    if (!whatsAppService.getHealthStatus().config) {
      log.error('Heartbeat execution cannot deliver message because WhatsApp config is missing', undefined, errorContext);
      throw new Error(HEARTBEAT_WHATSAPP_CONFIG_MISSING_ERROR);
    }

    const response = await whatsAppService.processMessage(
      action,
      userId,
      cache,
      `heartbeat-${Date.now()}`,
      'pt',
      {
        heartbeatContext,
      }
    );
    const outbound = resolveHeartbeatOutboundMessage({
      actionType,
      action,
      modelResponse: response,
    });

    if (!outbound) {
      log.error('Heartbeat execution produced empty outbound message', undefined, errorContext);
      throw new Error(HEARTBEAT_EMPTY_OUTBOUND_ERROR);
    }

    await whatsAppService.sendMessage(userId, outbound);
  });

  cachedRuntime = {
    orchestrator,
    expectedSecret: config.cron.secret,
  };

  return cachedRuntime;
}

export function buildHeartbeatTickHandler(
  overrides: Partial<HeartbeatTickRuntime> = {}
): (request: FastifyRequest, reply: FastifyReply) => Promise<void> {
  return async (request, reply) => {
    const runtime: HeartbeatTickRuntime = overrides.orchestrator && typeof overrides.expectedSecret === 'string'
      ? { orchestrator: overrides.orchestrator, expectedSecret: overrides.expectedSecret }
      : { ...buildRuntime(), ...overrides };

    const authHeader = String(request.headers.authorization ?? '').trim();
    if (!timingSafeBearerMatch(authHeader, runtime.expectedSecret)) {
      if (process.env.NODE_ENV !== 'test') {
        log.warn('Heartbeat tick unauthorized', {
          hasExpectedSecret: runtime.expectedSecret.length > 0,
          hasAuthorizationHeader: authHeader.length > 0,
          hasVercelCronHeader: String(request.headers['x-vercel-cron'] ?? '').trim() === '1',
        });
      }
      reply.status(401).send({ error: 'UNAUTHORIZED_CRON' });
      return;
    }

    const startedAt = Date.now();
    const fired = await runtime.orchestrator.tick();
    const durationMs = Date.now() - startedAt;

    log.info('Heartbeat tick executed', {
      fired,
      durationMs,
    });

    reply.status(200).send({ fired });
  };
}

export const handleHeartbeatTick = buildHeartbeatTickHandler();
