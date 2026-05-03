import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { WhatsAppController } from '../controllers/WhatsAppController.js';
import { config } from '../../../shared/config/config.js';
import { verifyWebhookSignature } from '../../../shared/utils/webhookSignature.js';
import { z } from 'zod';

const WebhookVerificationQuery = z.object({
  'hub.mode': z.string().optional(),
  'hub.verify_token': z.string().optional(),
  'hub.challenge': z.string().optional(),
});

type RequestWithRawBody = FastifyRequest & { rawBody?: string };

async function verifyWebhookSignatureHook(request: RequestWithRawBody, reply: FastifyReply): Promise<void> {
  const secret = config.whatsapp.appSecret;
  if (!secret) return;

  if (!request.rawBody) {
    request.log.warn('Webhook rejected: raw body missing (parser misconfigured)');
    return reply.status(401).send('Invalid signature');
  }

  const signature = request.headers['x-hub-signature-256'] as string | undefined;
  if (!verifyWebhookSignature(request.rawBody, signature, secret)) {
    request.log.warn({ hasSignature: Boolean(signature) }, 'Webhook rejected: invalid signature');
    return reply.status(401).send('Invalid signature');
  }
}

export async function WhatsAppRoutes(fastify: FastifyInstance, whatsAppController: WhatsAppController) {
  // Register a custom JSON parser that preserves the raw body string for HMAC verification.
  // This only affects the scope where it's registered.
  fastify.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (request, body, done) => {
      (request as RequestWithRawBody).rawBody = body as string;
      try {
        done(null, JSON.parse(body as string));
      } catch (err) {
        done(err as Error);
      }
    },
  );

  fastify.get('/webhook', async (request, reply) => {
    const parseResult = WebhookVerificationQuery.safeParse(request.query);
    if (!parseResult.success) {
      fastify.log.warn({ err: parseResult.error }, 'Invalid webhook verification query');
      return reply.status(400).send({ error: 'Invalid webhook verification query' });
    }

    request.query = parseResult.data;
    return whatsAppController.handleWebhookVerification(request, reply);
  });

  fastify.post('/webhook', {
    preValidation: verifyWebhookSignatureHook,
  }, async (request, reply) => {
    return whatsAppController.handleIncomingMessage(request, reply);
  });
}
