import { afterEach, describe, expect, it, vi } from 'vitest';

describe('shared/config openai timeout defaults', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalMongoUri = process.env.MONGODB_CONNECTION_STRING;
  const originalOpenAITimeout = process.env.OPENAI_RUN_TIMEOUT_MS;

  afterEach(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;

    if (originalMongoUri === undefined) delete process.env.MONGODB_CONNECTION_STRING;
    else process.env.MONGODB_CONNECTION_STRING = originalMongoUri;

    if (originalOpenAITimeout === undefined) delete process.env.OPENAI_RUN_TIMEOUT_MS;
    else process.env.OPENAI_RUN_TIMEOUT_MS = originalOpenAITimeout;

    vi.resetModules();
  });

  it('defaults OPENAI_RUN_TIMEOUT_MS to 35000ms when unset', async () => {
    process.env.NODE_ENV = 'test';
    process.env.MONGODB_CONNECTION_STRING = 'mongodb://localhost:27017/test';
    delete process.env.OPENAI_RUN_TIMEOUT_MS;
    vi.resetModules();

    const { config } = await import('../../../shared/config/config.js');

    expect(config.openai.runTimeoutMs).toBe(35000);
  });
});
