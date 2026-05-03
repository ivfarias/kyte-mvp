import { describe, expect, it } from 'vitest';

import { extractRecentContext } from '../../../agents/runtime/RecentContextExtractor.js';

describe('extractRecentContext', () => {
  it('returns empty string when history is empty', () => {
    expect(extractRecentContext([])).toBe('');
  });

  it('returns empty string when history has no user or assistant messages', () => {
    const items = [
      { type: 'message', role: 'system', content: 'system prompt' },
    ];
    expect(extractRecentContext(items as never[])).toBe('');
  });

  it('extracts the last 3 user/assistant exchanges', () => {
    const items = [
      { type: 'message', role: 'system', content: 'system prompt' },
      { type: 'message', role: 'user', content: 'quero ver meu estoque' },
      { type: 'message', role: 'assistant', content: 'Vou verificar seu estoque.' },
      { type: 'message', role: 'user', content: 'e o financeiro?' },
      { type: 'message', role: 'assistant', content: 'Aqui está o resumo financeiro.' },
      { type: 'message', role: 'user', content: 'e sobre aquilo?' },
      { type: 'message', role: 'assistant', content: 'Sobre o estoque, temos 42 produtos.' },
    ];
    const result = extractRecentContext(items as never[]);
    expect(result).toContain('quero ver meu estoque');
    expect(result).toContain('e o financeiro?');
    expect(result).toContain('e sobre aquilo?');
    expect(result).not.toContain('system prompt');
  });

  it('caps output at maxTurns=3 pairs by default', () => {
    const items = Array.from({ length: 20 }, (_, i) => ({
      type: 'message',
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `message ${i}`,
    }));
    const result = extractRecentContext(items as never[]);
    expect(result).toContain('message 14');
    expect(result).toContain('message 19');
    expect(result).not.toContain('message 0');
  });

  it('handles items with nested content arrays', () => {
    const items = [
      {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: 'oi, quero ajuda' }],
      },
      {
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'Como posso ajudar?' }],
      },
    ];
    const result = extractRecentContext(items as never[]);
    expect(result).toContain('oi, quero ajuda');
    expect(result).toContain('Como posso ajudar?');
  });
});
