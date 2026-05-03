import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SmartAssistantValidatePhoneResponse } from '../../../../infrastructure/external/clients/smartAssistant/SmartAssistantApiClient.js';
import { buildKaiRoutesTestApp } from './buildKaiRoutesTestApp.js';

describe('POST /kai/validate-phone', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  async function buildApp(options?: {
    smartAssistantOverrides?: Partial<{
      validatePhone: (input: { phone: string; save_to_bank?: boolean }) => Promise<SmartAssistantValidatePhoneResponse>;
    }>;
  }) {
    return buildKaiRoutesTestApp({
      smartAssistantOverrides: {
        ...(options?.smartAssistantOverrides ?? {}),
      } as any,
    });
  }

  it('returns the smart assistant backend response for /kai/validate-phone', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/kai/validate-phone',
      payload: { phone: '+5551999998888' },
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({
      found: true,
      aid: 'aid123',
      uid: 'uid123',
      is_owner: true,
      plan: 'pro',
      plan_status: 'paid',
    });
  });

  it('forwards phone and save_to_bank to the smart assistant backend', async () => {
    const validatePhone = vi.fn().mockResolvedValue({
      found: true,
      aid: 'aid123',
      uid: 'uid123',
      name: 'Owner',
      email: 'user@test.com',
      is_owner: true,
      plan: 'pro',
      plan_status: 'paid',
      saved_to_bank: true,
      message: null,
    });
    const app = await buildApp({ smartAssistantOverrides: { validatePhone } });

    await app.inject({
      method: 'POST',
      url: '/kai/validate-phone',
      payload: { phone: '+5551999998888', save_to_bank: true },
    });

    expect(validatePhone).toHaveBeenCalledWith({
      phone: '+5551999998888',
      save_to_bank: true,
    });
  });

  it('returns found: false when the smart assistant backend reports no account', async () => {
    const app = await buildApp({
      smartAssistantOverrides: {
        validatePhone: vi.fn().mockResolvedValue({
          found: false,
          aid: null,
          uid: null,
          name: null,
          email: null,
          is_owner: false,
          plan: null,
          plan_status: null,
          saved_to_bank: null,
          message: 'No account found for this phone number.',
        }),
      },
    });

    const res = await app.inject({
      method: 'POST',
      url: '/kai/validate-phone',
      payload: { phone: '+5551000000000' },
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({
      found: false,
      aid: null,
      is_owner: false,
    });
  });

  it('returns 400 for invalid request bodies', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/kai/validate-phone',
      payload: {},
    });

    expect(res.statusCode).toBe(400);
  });

  it('returns 503 on smart assistant backend failure', async () => {
    const app = await buildApp({
      smartAssistantOverrides: {
        validatePhone: vi.fn().mockRejectedValue(new Error('backend timeout')),
      },
    });

    const res = await app.inject({
      method: 'POST',
      url: '/kai/validate-phone',
      payload: { phone: '+5551999998888' },
    });

    expect(res.statusCode).toBe(503);
  });
});
