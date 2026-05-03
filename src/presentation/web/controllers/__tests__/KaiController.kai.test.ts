import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SmartAssistantAskKaiResponse } from '../../../../infrastructure/external/clients/smartAssistant/SmartAssistantApiClient.js';
import { buildKaiRoutesTestApp } from './buildKaiRoutesTestApp.js';

describe('POST /kai', () => {
  beforeEach(() => vi.clearAllMocks());

  async function buildApp(options?: {
    smartAssistantOverrides?: Partial<{ askKai: (input: { phone: string; question: string }) => Promise<SmartAssistantAskKaiResponse> }>;
  }) {
    return buildKaiRoutesTestApp({
      smartAssistantOverrides: {
        ...(options?.smartAssistantOverrides ?? {}),
      } as any,
    });
  }

  it('returns the smart assistant backend response for /kai', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/kai',
      payload: { phone: '5551999998888', question: 'Quantos produtos tenho?' },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.response).toBe('Sua loja possui 1 produto.');
    expect(body.found).toBe(true);
    expect(body.agent).toBe('kyte-unified-agent');
  });

  it('forwards phone and question to the smart assistant backend', async () => {
    const askKai = vi.fn().mockResolvedValue({
      response: 'Sua loja possui 1 produto.',
      agent: 'kyte-unified-agent',
      found: true,
    });
    const app = await buildApp({ smartAssistantOverrides: { askKai } });

    await app.inject({
      method: 'POST',
      url: '/kai',
      payload: { phone: '5551999998888', question: 'Quantos produtos tenho?' },
    });

    expect(askKai).toHaveBeenCalledWith({
      phone: '5551999998888',
      question: 'Quantos produtos tenho?',
    });
  });

  it('returns found: false when the smart assistant backend reports no account', async () => {
    const app = await buildApp({
      smartAssistantOverrides: {
        askKai: vi.fn().mockResolvedValue({
          response: 'Nenhuma conta encontrada.',
          agent: 'kyte-growth-agent',
          found: false,
        }),
      },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/kai',
      payload: { phone: '5551000000000', question: 'Como faço um pedido?' },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.found).toBe(false);
    expect(body.response).toBeDefined();
  });

  it('returns 400 for missing required fields', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/kai',
      payload: { question: 'Test' }, // missing phone
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 503 on agent failure', async () => {
    const app = await buildApp({
      smartAssistantOverrides: {
        askKai: vi.fn().mockRejectedValue(new Error('backend timeout')),
      },
    });

    const res = await app.inject({
      method: 'POST',
      url: '/kai',
      payload: { phone: '5551999998888', question: 'Test' },
    });
    expect(res.statusCode).toBe(503);
  });
});
