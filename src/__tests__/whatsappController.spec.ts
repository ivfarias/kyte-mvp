import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

const { waitUntilMock } = vi.hoisted(() => ({
  waitUntilMock: vi.fn(),
}));

vi.mock('@vercel/functions', () => ({
  waitUntil: waitUntilMock,
}));

vi.mock('../shared/config/config.js', () => ({
  config: {
    whatsapp: { verifyToken: 'test-webhook-token' },
    langfuse: { captureMessageBodies: false },
  },
}));

vi.mock('../infrastructure/langfuse/observability.js', () => ({
  startSpanObservation: vi.fn(() => null),
  updateObservation: vi.fn(),
  endObservation: vi.fn(),
}));

import { WhatsAppController } from '../presentation/web/controllers/WhatsAppController.js';
import { CacheService } from '../infrastructure/persistence/services/CacheService.js';

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

const deferred = <T>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

type IncomingRequest = Parameters<WhatsAppController['handleIncomingMessage']>[0];
type VerificationRequest = Parameters<WhatsAppController['handleWebhookVerification']>[0];
type ControllerReply = Parameters<WhatsAppController['handleIncomingMessage']>[1];
type ReplyMock = ControllerReply & { status: Mock; send: Mock };
type ControllerService = ConstructorParameters<typeof WhatsAppController>[0];
type ServiceStub = Pick<ControllerService, 'handleWebhookMessage' | 'sendMessage'>;

const buildRequest = (messageId = 'msg-1') =>
  ({
    body: {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    id: messageId,
                    from: '5511999999999',
                    type: 'text',
                    text: { body: 'hello' },
                  },
                ],
              },
            },
          ],
        },
      ],
    },
  }) as unknown as IncomingRequest;

const buildReply = (): ReplyMock => {
  const reply = {
    status: vi.fn().mockReturnThis(),
    send: vi.fn(),
  };
  return reply as unknown as ReplyMock;
};

const buildVerificationRequest = (query?: Record<string, unknown>) =>
  ({
    query: query ?? {
      'hub.mode': 'subscribe',
      'hub.verify_token': 'test-webhook-token',
      'hub.challenge': 'challenge-token',
    },
  }) as unknown as VerificationRequest;

const asControllerService = (service: ServiceStub): ControllerService =>
  service as unknown as ControllerService;

describe('WhatsAppController', () => {
  beforeEach(() => {
    waitUntilMock.mockClear();
    CacheService.getInstance().clear();
  });

  it('returns accepted immediately without waiting for pipeline completion', async () => {
    const pipeline = deferred<{ answer: string; language: string; queued: false }>();
    const service = asControllerService({
      handleWebhookMessage: vi.fn(() => pipeline.promise),
      sendMessage: vi.fn().mockResolvedValue(undefined),
    });

    const controller = new WhatsAppController(service);
    const reply = buildReply();

    await controller.handleIncomingMessage(buildRequest(), reply);

    expect(reply.send).toHaveBeenCalledWith({ status: 'accepted' });
    expect(service.sendMessage).not.toHaveBeenCalled();

    pipeline.resolve({ answer: 'ok', language: 'en', queued: false });
    await vi.waitFor(() => expect(service.sendMessage).toHaveBeenCalledTimes(1));
  });

  it('invokes pipeline only after the 200 response is sent', async () => {
    let replied = false;
    const service = asControllerService({
      handleWebhookMessage: vi.fn(async () => {
        expect(replied).toBe(true);
        return { answer: 'done', language: 'en', queued: false };
      }),
      sendMessage: vi.fn().mockResolvedValue(undefined),
    });

    const controller = new WhatsAppController(service);
    const reply = buildReply();
    reply.send.mockImplementation(() => {
      replied = true;
      return reply;
    });

    await controller.handleIncomingMessage(buildRequest(), reply);

    expect(reply.send).toHaveBeenCalledWith({ status: 'accepted' });
    await vi.waitFor(() => expect(service.handleWebhookMessage).toHaveBeenCalledTimes(1));
  });

  it('registers background work with waitUntil when accepting a message', async () => {
    const service = asControllerService({
      handleWebhookMessage: vi
        .fn()
        .mockResolvedValue({ answer: 'ok', language: 'en', queued: false }),
      sendMessage: vi.fn().mockResolvedValue(undefined),
    });

    const controller = new WhatsAppController(service);
    const reply = buildReply();

    await controller.handleIncomingMessage(buildRequest('waituntil-1'), reply);

    expect(reply.send).toHaveBeenCalledWith({ status: 'accepted' });
    expect(waitUntilMock).toHaveBeenCalledTimes(1);
  });

  it('registers waitUntil before replying to webhook', async () => {
    const callOrder: string[] = [];
    waitUntilMock.mockImplementation((p: Promise<unknown>) => {
      callOrder.push('waitUntil');
      void p;
    });

    const service = asControllerService({
      handleWebhookMessage: vi
        .fn()
        .mockResolvedValue({ answer: 'ok', language: 'en', queued: false }),
      sendMessage: vi.fn().mockResolvedValue(undefined),
    });

    const controller = new WhatsAppController(service);
    const reply = buildReply();
    reply.send.mockImplementation(() => {
      callOrder.push('reply');
      return reply;
    });

    await controller.handleIncomingMessage(buildRequest('ordering-1'), reply);

    expect(callOrder.indexOf('waitUntil')).toBeGreaterThanOrEqual(0);
    expect(callOrder.indexOf('reply')).toBeGreaterThanOrEqual(0);
    expect(callOrder.indexOf('waitUntil')).toBeLessThan(callOrder.indexOf('reply'));
  });

  it('returns duplicate and does not run pipeline for already-processed message ids', async () => {
    const cache = CacheService.getInstance();
    cache.markProcessed('dup-1');

    const service = asControllerService({
      handleWebhookMessage: vi.fn(),
      sendMessage: vi.fn(),
    });

    const controller = new WhatsAppController(service);
    const reply = buildReply();

    await controller.handleIncomingMessage(buildRequest('dup-1'), reply);

    expect(reply.send).toHaveBeenCalledWith({ status: 'duplicate' });
    expect(service.handleWebhookMessage).not.toHaveBeenCalled();
    expect(waitUntilMock).not.toHaveBeenCalled();
  });

  it('does not re-run handleWebhookMessage when service returns queued=true', async () => {
    const service = asControllerService({
      handleWebhookMessage: vi
        .fn()
        .mockResolvedValue({ answer: 'queued-by-service', language: 'en', queued: true }),
      sendMessage: vi.fn().mockResolvedValue(undefined),
    });

    const controller = new WhatsAppController(service);
    const reply = buildReply();

    await controller.handleIncomingMessage(buildRequest('queued-1'), reply);

    expect(reply.send).toHaveBeenCalledWith({ status: 'accepted' });
    await vi.waitFor(() => expect(service.handleWebhookMessage).toHaveBeenCalledTimes(1));
    expect(service.sendMessage).not.toHaveBeenCalled();
  });

  it('calls markProcessed before handleWebhookMessage is invoked', async () => {
    const callOrder: string[] = [];

    const cache = CacheService.getInstance();
    const originalMarkProcessed = cache.markProcessed.bind(cache);
    vi.spyOn(cache, 'markProcessed').mockImplementation((id: string) => {
      callOrder.push('markProcessed');
      return originalMarkProcessed(id);
    });

    const service = asControllerService({
      handleWebhookMessage: vi.fn(async () => {
        callOrder.push('handleWebhookMessage');
        return { answer: 'ok', language: 'en', queued: false };
      }),
      sendMessage: vi.fn().mockResolvedValue(undefined),
    });

    const controller = new WhatsAppController(service);
    const reply = buildReply();

    await controller.handleIncomingMessage(buildRequest('order-test-1'), reply);
    await vi.waitFor(() => expect(service.handleWebhookMessage).toHaveBeenCalledTimes(1));

    expect(callOrder.indexOf('markProcessed')).toBeLessThan(
      callOrder.indexOf('handleWebhookMessage')
    );
  });

  it('returns challenge on valid webhook verification query', async () => {
    const service = asControllerService({
      handleWebhookMessage: vi.fn(),
      sendMessage: vi.fn(),
    });

    const controller = new WhatsAppController(service);
    const reply = buildReply();

    await controller.handleWebhookVerification(buildVerificationRequest(), reply);

    expect(reply.send).toHaveBeenCalledWith('challenge-token');
    expect(reply.status).not.toHaveBeenCalledWith(400);
  });

  it('returns 400 on invalid webhook verification query', async () => {
    const service = asControllerService({
      handleWebhookMessage: vi.fn(),
      sendMessage: vi.fn(),
    });

    const controller = new WhatsAppController(service);
    const reply = buildReply();

    await controller.handleWebhookVerification(
      buildVerificationRequest({ 'hub.mode': 'subscribe' }),
      reply
    );

    expect(reply.status).toHaveBeenCalledWith(400);
    expect(reply.send).toHaveBeenCalledWith('Bad Request');
  });
});
