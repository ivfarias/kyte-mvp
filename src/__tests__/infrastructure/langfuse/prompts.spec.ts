import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { config } from '../../../shared/config/config.js';

const getPromptMock = vi.fn();
const promptManagementConfig = config.langfuse.promptManagement as typeof config.langfuse.promptManagement & {
  fetchTimeoutMs?: number;
};

vi.mock('langfuse', () => ({
  Langfuse: class {
    getPrompt(...args: unknown[]) {
      return getPromptMock(...args);
    }
  },
}));

describe('langfuse prompt resolution', () => {
  const originalEnabled = config.langfuse.promptManagement.enabled;
  const originalLabel = config.langfuse.promptManagement.label;
  const originalCacheTtl = config.langfuse.promptManagement.cacheTtlMs;
  const originalPublicKey = config.langfuse.publicKey;
  const originalSecretKey = config.langfuse.secretKey;
  const originalHost = config.langfuse.host;

  beforeEach(() => {
    getPromptMock.mockReset();
    config.langfuse.promptManagement.enabled = true;
    config.langfuse.promptManagement.label = 'prod';
    config.langfuse.promptManagement.cacheTtlMs = 1000;
    promptManagementConfig.fetchTimeoutMs = 1200;
    config.langfuse.publicKey = 'pk';
    config.langfuse.secretKey = 'sk';
    config.langfuse.host = 'https://example.com';
  });

  afterEach(() => {
    config.langfuse.promptManagement.enabled = originalEnabled;
    config.langfuse.promptManagement.label = originalLabel;
    config.langfuse.promptManagement.cacheTtlMs = originalCacheTtl;
    promptManagementConfig.fetchTimeoutMs = undefined;
    config.langfuse.publicKey = originalPublicKey;
    config.langfuse.secretKey = originalSecretKey;
    config.langfuse.host = originalHost;
  });

  it('passes fetch timeout and zero retries to Langfuse prompt fetch', async () => {
    getPromptMock.mockResolvedValueOnce({
      type: 'text',
      prompt: 'Hi {{name}}',
      version: 1,
      compile: (vars: Record<string, string>) => `Hi ${vars.name}`,
    });

    const { resolveLangfuseTextPrompt } = await import('../../../infrastructure/langfuse/prompts.js');

    const result = await resolveLangfuseTextPrompt({
      name: 'test.prompt',
      variables: { name: 'Kai' },
      fallback: 'fallback',
    });

    expect(result.text).toBe('Hi Kai');
    expect(result.source).toBe('langfuse_prompt');
    expect(getPromptMock).toHaveBeenCalledWith(
      'test.prompt',
      undefined,
      expect.objectContaining({
        type: 'text',
        fetchTimeoutMs: 1200,
        maxRetries: 0,
      })
    );
  });

  it('falls back quietly when prompt management is disabled', async () => {
    const originalLogLevel = process.env.LOG_LEVEL;
    process.env.LOG_LEVEL = '';
    vi.resetModules();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const { config: reloadedConfig } = await import('../../../shared/config/config.js');
    reloadedConfig.langfuse.promptManagement.enabled = false;
    const { resolveLangfuseTextPrompt } = await import('../../../infrastructure/langfuse/prompts.js');

    const result = await resolveLangfuseTextPrompt({
      name: 'test.prompt',
      variables: { name: 'Kai' },
      fallback: 'fallback',
    });

    expect(result).toEqual({
      text: 'fallback',
      source: 'local_shell',
    });
    expect(warnSpy).not.toHaveBeenCalled();

    process.env.LOG_LEVEL = originalLogLevel;
  });
});
