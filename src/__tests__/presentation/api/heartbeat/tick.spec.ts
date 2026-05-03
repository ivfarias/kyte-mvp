import { describe, expect, it, vi, type Mock } from 'vitest';

import {
  buildHeartbeatTickHandler,
  resolveHeartbeatOutboundMessage,
} from '../../../../presentation/api/heartbeat/tick.js';

type HeartbeatHandler = ReturnType<typeof buildHeartbeatTickHandler>;
type HeartbeatRequest = Parameters<HeartbeatHandler>[0];
type HeartbeatReply = Parameters<HeartbeatHandler>[1];
type ReplyMock = { status: Mock; send: Mock };

function buildReply(): HeartbeatReply & ReplyMock {
  const reply = {
    status: vi.fn().mockReturnThis(),
    send: vi.fn(),
  };
  return reply as unknown as HeartbeatReply & ReplyMock;
}

function buildRequest(headers: Record<string, string> = {}): HeartbeatRequest {
  return { headers } as unknown as HeartbeatRequest;
}

describe('Heartbeat tick handler', () => {
  it('returns 401 when bearer token is missing/invalid', async () => {
    const handler = buildHeartbeatTickHandler({
      expectedSecret: 'secret-123',
      orchestrator: { tick: vi.fn().mockResolvedValue(0) },
    });
    const reply = buildReply();

    await handler(buildRequest(), reply);

    expect(reply.status).toHaveBeenCalledWith(401);
    expect(reply.send).toHaveBeenCalledWith({ error: 'UNAUTHORIZED_CRON' });
  });

  it('returns fired count when authorized with valid bearer and x-vercel-cron header', async () => {
    const tick = vi.fn().mockResolvedValue(3);
    const handler = buildHeartbeatTickHandler({
      expectedSecret: 'secret-123',
      orchestrator: { tick },
    });
    const reply = buildReply();

    await handler(
      buildRequest({ authorization: 'Bearer secret-123', 'x-vercel-cron': '1' }),
      reply
    );

    expect(tick).toHaveBeenCalledTimes(1);
    expect(reply.status).toHaveBeenCalledWith(200);
    expect(reply.send).toHaveBeenCalledWith({ fired: 3 });
  });

  it('calls tick and returns 200 even when x-vercel-cron header is absent (header is logged but not required)', async () => {
    const tick = vi.fn().mockResolvedValue(3);
    const handler = buildHeartbeatTickHandler({
      expectedSecret: 'secret-123',
      orchestrator: { tick },
    });
    const reply = buildReply();

    await handler(
      buildRequest({ authorization: 'Bearer secret-123' }),
      reply
    );

    expect(tick).toHaveBeenCalledTimes(1);
    expect(reply.status).toHaveBeenCalledWith(200);
    expect(reply.send).toHaveBeenCalledWith({ fired: 3 });
  });

  describe('resolveHeartbeatOutboundMessage', () => {
    it('falls back to reminder action when model output is empty', () => {
      const outbound = resolveHeartbeatOutboundMessage({
        actionType: 'reminder',
        action: 'Lembrar de revisar estoque',
        modelResponse: '   ',
      });

      expect(outbound).toBe('Lembrar de revisar estoque');
    });

    it('returns null for empty report output', () => {
      const outbound = resolveHeartbeatOutboundMessage({
        actionType: 'report',
        action: 'Gerar relatório semanal',
        modelResponse: '',
      });

      expect(outbound).toBeNull();
    });

    it('prefers non-empty model output when available', () => {
      const outbound = resolveHeartbeatOutboundMessage({
        actionType: 'reminder',
        action: 'Lembrete original',
        modelResponse: 'Relatório pronto para revisão',
      });

      expect(outbound).toBe('Relatório pronto para revisão');
    });
  });
});
