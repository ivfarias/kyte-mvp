import type { AgentInputItem } from '@openai/agents';

/**
 * Builds a one-shot social-opening instruction for the LLM.
 *
 * Returns null when:
 * - onboardingInstructionActive === true  (OnboardingBootstrapPolicy already provides warmth)
 * - isFirstAssistantReply === false      (not a first contact; no need to establish tone)
 *
 * When active, the instruction tells the LLM to naturally acknowledge the user's tone,
 * avoid reintroducing Kai if the user already knows him, skip generic openers, and
 * keep this framing only in this response.
 */
export function buildSocialOpeningInstruction(input: {
  isFirstAssistantReply: boolean;
  onboardingInstructionActive: boolean;
}): string | null {
  if (input.onboardingInstructionActive || !input.isFirstAssistantReply) {
    return null;
  }

  return [
    'This is your first reply in this conversation.',
    'Acknowledge the user\'s tone naturally — if they greeted you, greet back; if they were direct, be direct.',
    'Do not reintroduce yourself as Kai unless the context clearly requires it.',
    'Avoid generic assistant openers like "How can I help you?" or "What can I do for you?"',
    'Do this only in this response.',
  ].join(' ');
}

/**
 * Injects the social-opening instruction as a system item, positioned
 * before the contract system item (added by buildPreInputItems).
 */
export function injectSocialOpeningItem(
  socialOpeningInstruction: string | null
): AgentInputItem[] {
  if (!socialOpeningInstruction) return [];
  return [{
    type: 'message',
    role: 'system',
    content: socialOpeningInstruction,
  } as AgentInputItem];
}