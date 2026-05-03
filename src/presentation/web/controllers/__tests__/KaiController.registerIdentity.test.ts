import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SmartAssistantRegisterIdentityResponse } from '../../../../infrastructure/external/clients/smartAssistant/SmartAssistantApiClient.js';
import { buildKaiRoutesTestApp } from './buildKaiRoutesTestApp.js';

describe('POST /kai/register-identity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  async function buildApp(options?: {
    smartAssistantOverrides?: Partial<{
      registerIdentity: (input: { phone: string; aid: string }) => Promise<SmartAssistantRegisterIdentityResponse>;
    }>;
  }) {
    return buildKaiRoutesTestApp({
      smartAssistantOverrides: {
        ...(options?.smartAssistantOverrides ?? {}),
      } as any,
    });
  }

  it('returns the smart assistant backend response for /kai/register-identity', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/kai/register-identity',
      payload: { phone: '+5551999998888', aid: 'aid123' },
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({
      registered: true,
      phone: '+5551999998888',
      aid: 'aid123',
    });
  });

  it('forwards phone and aid to the smart assistant backend', async () => {
    const registerIdentity = vi.fn().mockResolvedValue({
      registered: true,
      phone: '+5551999998888',
      aid: 'aid123',
      message: 'already registered',
    });
    const app = await buildApp({ smartAssistantOverrides: { registerIdentity } });

    await app.inject({
      method: 'POST',
      url: '/kai/register-identity',
      payload: { phone: '+5551999998888', aid: 'aid123' },
    });

    expect(registerIdentity).toHaveBeenCalledWith({
      phone: '+5551999998888',
      aid: 'aid123',
    });
  });

  it('returns 400 for invalid request bodies', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/kai/register-identity',
      payload: { phone: '+5551999998888' },
    });

    expect(res.statusCode).toBe(400);
  });

  it('returns 503 on smart assistant backend failure', async () => {
    const app = await buildApp({
      smartAssistantOverrides: {
        registerIdentity: vi.fn().mockRejectedValue(new Error('backend timeout')),
      },
    });

    const res = await app.inject({
      method: 'POST',
      url: '/kai/register-identity',
      payload: { phone: '+5551999998888', aid: 'aid123' },
    });

    expect(res.statusCode).toBe(503);
  });

  it('preserves downstream HTTP status and response body for register-identity rejections', async () => {
    const downstreamError = Object.assign(new Error('conflict'), {
      status: 409,
      responseBody: {
        error: 'already_registered',
        message: 'Phone already belongs to another account.',
      },
    });
    const app = await buildApp({
      smartAssistantOverrides: {
        registerIdentity: vi.fn().mockRejectedValue(downstreamError),
      },
    });

    const res = await app.inject({
      method: 'POST',
      url: '/kai/register-identity',
      payload: { phone: '+5551999998888', aid: 'aid123' },
    });

    expect(res.statusCode).toBe(409);
    expect(JSON.parse(res.body)).toEqual({
      error: 'already_registered',
      message: 'Phone already belongs to another account.',
    });
  });
});
