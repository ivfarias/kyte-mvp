import { beforeEach, describe, expect, it, vi } from 'vitest';

const { createMock } = vi.hoisted(() => ({
  createMock: vi.fn(),
}));

vi.mock('../../../agents/core/openai.js', () => ({
  openai: {
    chat: {
      completions: {
        create: createMock,
      },
    },
  },
}));

const { warnMock } = vi.hoisted(() => ({
  warnMock: vi.fn(),
}));

vi.mock('../../../shared/utils/logging.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../shared/utils/logging.js')>();
  return {
    ...original,
    createLogger: () => ({
      info: vi.fn(),
      warn: warnMock,
      error: vi.fn(),
      debug: vi.fn(),
    }),
  };
});

import { classifyIntent } from '../../../agents/runtime/SemanticIntentClassifier.js';

describe('SemanticIntentClassifier', () => {
  beforeEach(() => {
    createMock.mockReset();
    warnMock.mockReset();
  });

  it('classifies capability query payloads', async () => {
    createMock.mockResolvedValueOnce({
      choices: [
        {
          message: {
            content: JSON.stringify({
              primaryDomain: 'capability_query',
              secondaryDomains: [],
              kyteFeatureKey: null,
              specialistSkillId: null,
              relationship: 'single_topic',
              intentMode: null,
              confidence: 0.89,
            }),
          },
        },
      ],
    });

    const result = await classifyIntent({
      message: 'Kai, que skills voce tem disponiveis?',
      recentContext: '',
      locale: 'pt-BR',
    });

    expect(result.primaryDomain).toBe('capability_query');
  });

  it('classifies specialist payloads', async () => {
    createMock.mockResolvedValueOnce({
      choices: [
        {
          message: {
            content: JSON.stringify({
              primaryDomain: 'specialist',
              secondaryDomains: ['expertise_digital'],
              kyteFeatureKey: null,
              specialistSkillId: 'expertise_digital_advisor',
              relationship: 'single_topic',
              intentMode: null,
              confidence: 0.83,
            }),
          },
        },
      ],
    });

    const result = await classifyIntent({
      message: 'Me ajuda com marketing?',
      recentContext: '',
      locale: 'pt-BR',
    });

    expect(result.primaryDomain).toBe('specialist');
    expect(result.specialistSkillId).toBe('expertise_digital_advisor');
  });

  it('returns fallback for legacy single-domain payload missing relationship fields', async () => {
    createMock.mockResolvedValueOnce({
      choices: [
        {
          message: {
            content: JSON.stringify({
              domain: 'kyte_feature',
              kyteFeatureKey: 'online_payment',
              intentMode: 'action',
              confidence: 0.9,
            }),
          },
        },
      ],
    });

    const result = await classifyIntent({
      message: 'quero ativar pagamento online',
      recentContext: '',
      locale: 'pt-BR',
    });

    expect(result.primaryDomain).toBe('general');
    expect(result.relationship).toBe('unclear');
    expect(result.confidence).toBe(0);
  });

  it('returns general with confidence 0 on LLM failure', async () => {
    createMock.mockRejectedValueOnce(new Error('timeout'));

    const result = await classifyIntent({
      message: 'anything',
      recentContext: '',
      locale: 'pt-BR',
    });

    expect(result.primaryDomain).toBe('general');
    expect(result.confidence).toBe(0);
  });

  it('logs a warning when the API call throws', async () => {
    createMock.mockRejectedValueOnce(new Error('timeout'));

    await classifyIntent({
      message: 'test message',
      recentContext: '',
      locale: 'pt-BR',
    });

    expect(warnMock).toHaveBeenCalledWith(
      expect.stringContaining('classifyIntent'),
      expect.objectContaining({ error: expect.any(String) })
    );
  });

  it('returns fallback when LLM returns invalid JSON', async () => {
    createMock.mockResolvedValueOnce({
      choices: [
        {
          message: {
            content: 'not valid json { broken',
          },
        },
      ],
    });

    const result = await classifyIntent({
      message: 'qualquer coisa',
      recentContext: '',
      locale: 'pt-BR',
    });

    expect(result.primaryDomain).toBe('general');
    expect(result.confidence).toBe(0);
  });

  it('logs a warning when the response cannot be parsed', async () => {
    createMock.mockResolvedValueOnce({
      choices: [{ message: { content: 'not json' } }],
    });

    await classifyIntent({
      message: 'test message',
      recentContext: '',
      locale: 'pt-BR',
    });

    expect(warnMock).toHaveBeenCalled();
  });

  it('returns fallback for low confidence payloads', async () => {
    createMock.mockResolvedValueOnce({
      choices: [
        {
          message: {
            content: JSON.stringify({
              primaryDomain: 'general',
              secondaryDomains: [],
              kyteFeatureKey: null,
              specialistSkillId: null,
              relationship: 'unclear',
              intentMode: null,
              confidence: 0.1,
            }),
          },
        },
      ],
    });

    const result = await classifyIntent({
      message: '',
      recentContext: '',
      locale: 'pt-BR',
    });

    expect(result.primaryDomain).toBe('general');
    expect(result.confidence).toBe(0);
  });
});
