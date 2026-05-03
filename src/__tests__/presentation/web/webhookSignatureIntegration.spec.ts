import { describe, it, expect, afterAll, vi, beforeEach } from 'vitest';
import Fastify, { FastifyInstance } from 'fastify';
import crypto from 'crypto';

vi.mock('../../../shared/config/config.js', () => ({
  config: {
    whatsapp: {
      appSecret: 'test-app-secret',
      verifyToken: 'test-verify-token',
    },
  },
}));

// Mock WhatsAppService completely
vi.mock('../../../infrastructure/persistence/services/WhatsAppService.js', () => ({
  WhatsAppService: class {
    handleWebhookMessage = vi.fn().mockResolvedValue({ queued: false, answer: 'ok' });
    sendMessage = vi.fn().mockResolvedValue(undefined);
  },
}));

vi.mock('../../../infrastructure/persistence/services/CacheService.js', () => ({
  CacheService: {
    getInstance: () => ({
      isProcessed: () => false,
      markProcessed: () => {},
    }),
  },
}));

vi.mock('../../../infrastructure/langfuse/observability.js', () => ({
  startSpanObservation: () => 'mock-obs',
  updateObservation: () => {},
  endObservation: () => {},
}));

vi.mock('../../../shared/utils/id.js', () => ({
  generateOperationalId: () => 'test-id',
}));

vi.mock('@vercel/functions', () => ({
  waitUntil: vi.fn(),
}));

const APP_SECRET = 'test-app-secret';

function computeSignature(payload: string): string {
  return 'sha256=' + crypto.createHmac('sha256', APP_SECRET).update(payload).digest('hex');
}

// Import after mocks are set up
const { WhatsAppController } = await import('../../../presentation/web/controllers/WhatsAppController.js');
const { WhatsAppRoutes } = await import('../../../presentation/web/routes/WhatsAppRoutes.js');

describe('WhatsApp webhook signature verification (integration)', () => {
  let app: FastifyInstance;
  let controller: InstanceType<typeof WhatsAppController>;

  beforeEach(async () => {
    app = Fastify();
    const { WhatsAppService } = await import('../../../infrastructure/persistence/services/WhatsAppService.js');
    const service = new (WhatsAppService as any)();
    controller = new WhatsAppController(service);
    await WhatsAppRoutes(app, controller);
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
  });

  const validPayload = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{
      id: 'test-entry',
      changes: [{
        value: {
          messages: [{
            id: 'wamid.integration-test',
            from: '5511999999999',
            type: 'text',
            text: { body: 'hello' },
          }],
        },
      }],
    }],
  });

  it('rejects POST without X-Hub-Signature-256 with 401', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/webhook',
      body: validPayload,
      headers: { 'content-type': 'application/json' },
    });
    expect(response.statusCode).toBe(401);
  });

  it('rejects POST with invalid signature with 401', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/webhook',
      body: validPayload,
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': 'sha256=' + 'aa'.repeat(32),
      },
    });
    expect(response.statusCode).toBe(401);
  });

  it('accepts POST with valid X-Hub-Signature-256', async () => {
    const signature = computeSignature(validPayload);
    const response = await app.inject({
      method: 'POST',
      url: '/webhook',
      body: validPayload,
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': signature,
      },
    });
    expect(response.statusCode).toBe(200);
  });
});
