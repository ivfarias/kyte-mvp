import { describe, expect, it } from 'vitest';

import { deriveConversationTurnSignals } from '../../../agents/orchestration/ConversationTurnSignals.js';

describe('deriveConversationTurnSignals', () => {
  it('treats empty history as first assistant reply', () => {
    const signals = deriveConversationTurnSignals({ priorItems: [] });
    expect(signals.isFirstAssistantReply).toBe(true);
  });

  it('treats non-empty assistant history as non-first reply', () => {
    const signals = deriveConversationTurnSignals({
      priorItems: [{ type: 'message', role: 'assistant', content: 'Hello!' }],
    });
    expect(signals.isFirstAssistantReply).toBe(false);
  });

  it('ignores tool-call-only items when checking for assistant replies', () => {
    const signals = deriveConversationTurnSignals({
      priorItems: [{ type: 'tool_call', role: 'assistant' }],
    });
    expect(signals.isFirstAssistantReply).toBe(true);
  });

  it('returns only isFirstAssistantReply — no greeting detection', () => {
    const signals = deriveConversationTurnSignals({ priorItems: [] });
    expect(Object.keys(signals)).toEqual(['isFirstAssistantReply']);
  });
});
