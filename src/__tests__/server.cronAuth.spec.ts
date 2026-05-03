import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { server, setupServer } from '../server.js';

const requiredEnvDefaults = {
  MONGODB_CONNECTION_STRING: 'mongodb://localhost:27017/test',
  OPENAI_API_KEY: 'sk-test-12345678901234567890',
  WHATSAPP_PHONE_NUMBER_ID: '123456789',
  WHATSAPP_ACCESS_TOKEN: 'test-token-12345678901234567890',
} as const;

const originalEnv = Object.fromEntries(
  Object.keys(requiredEnvDefaults).map((key) => [key, process.env[key]])
) as Record<keyof typeof requiredEnvDefaults, string | undefined>;

describe('cron endpoint auth consistency', () => {
  beforeAll(async () => {
    for (const [key, value] of Object.entries(requiredEnvDefaults)) {
      process.env[key] ??= value;
    }

    await setupServer();
  });

  afterAll(() => {
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) {
        delete process.env[key];
        continue;
      }

      process.env[key] = value;
    }
  });

  it('rejects post-inactivity-memory with x-vercel-cron header alone (no Bearer)', async () => {
    const res = await server.inject({
      method: 'GET',
      url: '/api/v2/cron/post-inactivity-memory',
      headers: {
        'x-vercel-cron': '1',
      },
    });

    expect(res.statusCode).toBe(401);
  });

  it('rejects post-inactivity-memory with no auth at all', async () => {
    const res = await server.inject({
      method: 'GET',
      url: '/api/v2/cron/post-inactivity-memory',
    });

    expect(res.statusCode).toBe(401);
  });
});
