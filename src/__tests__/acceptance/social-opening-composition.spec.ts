import { describe, expect, it } from 'vitest';
import { deriveConversationTurnSignals } from '../../agents/orchestration/ConversationTurnSignals.js';
import { buildSocialOpeningInstruction } from '../../agents/orchestration/SocialOpeningPolicy.js';

describe('Social opening composition', () => {
  it('produces a social-opening instruction on first-turn with no prior assistant messages', () => {
    const signals = deriveConversationTurnSignals({
      priorItems: [],
    });

    const instruction = buildSocialOpeningInstruction({
      isFirstAssistantReply: signals.isFirstAssistantReply,
      onboardingInstructionActive: false,
    });

    expect(signals.isFirstAssistantReply).toBe(true);
    expect(instruction).not.toBeNull();
    expect(instruction).toMatch(/first reply/i);
    expect(instruction).toMatch(/do this only in this response/i);
  });

  it('suppresses social-opening when onboarding bootstrap already provides warmth', () => {
    const signals = deriveConversationTurnSignals({
      priorItems: [],
    });

    const instruction = buildSocialOpeningInstruction({
      isFirstAssistantReply: signals.isFirstAssistantReply,
      onboardingInstructionActive: true,
    });

    expect(instruction).toBeNull();
  });

  it('suppresses social-opening on follow-up turns', () => {
    const signals = deriveConversationTurnSignals({
      priorItems: [
        { type: 'message', role: 'assistant', content: 'previous reply' },
      ] as any[],
    });

    const instruction = buildSocialOpeningInstruction({
      isFirstAssistantReply: signals.isFirstAssistantReply,
      onboardingInstructionActive: false,
    });

    expect(signals.isFirstAssistantReply).toBe(false);
    expect(instruction).toBeNull();
  });

  it('does not contain any greeting regex or keyword detection in the instruction', () => {
    const instruction = buildSocialOpeningInstruction({
      isFirstAssistantReply: true,
      onboardingInstructionActive: false,
    });

    expect(instruction).not.toMatch(/greeting detected|user opened with|greeting lead/i);
  });
});
