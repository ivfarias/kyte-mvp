import { afterEach, describe, expect, it, vi } from 'vitest';

describe('shared/constants/agent', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalMongoUri = process.env.MONGODB_CONNECTION_STRING;
  const originalOpenAIReasoningEffort = process.env.OPENAI_REASONING_EFFORT;
  const originalOpenAIModel = process.env.OPENAI_MODEL;

  afterEach(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;

    if (originalMongoUri === undefined) delete process.env.MONGODB_CONNECTION_STRING;
    else process.env.MONGODB_CONNECTION_STRING = originalMongoUri;

    if (originalOpenAIReasoningEffort === undefined) delete process.env.OPENAI_REASONING_EFFORT;
    else process.env.OPENAI_REASONING_EFFORT = originalOpenAIReasoningEffort;

    if (originalOpenAIModel === undefined) delete process.env.OPENAI_MODEL;
    else process.env.OPENAI_MODEL = originalOpenAIModel;

    vi.resetModules();
  });

  it('normalizes OPENAI_REASONING_EFFORT=none to low for SDK calls', async () => {
    process.env.NODE_ENV = 'test';
    process.env.MONGODB_CONNECTION_STRING = 'mongodb://localhost:27017/test';
    process.env.OPENAI_MODEL = 'gpt-5-mini';
    process.env.OPENAI_REASONING_EFFORT = 'none';
    vi.resetModules();

    const constants = await import('../../../shared/constants/agent.js');

    expect(constants.DEFAULT_OPENAI_REASONING_EFFORT).toBe('low');
    expect(constants.buildDefaultOpenAIChatCompletionSettings()).toEqual({
      reasoning_effort: 'low',
      verbosity: 'low',
    });
    expect(constants.buildDefaultOpenAIResponsesSettings()).toEqual({
      reasoning: { effort: 'low' },
      text: { verbosity: 'low' },
    });
  });
});
