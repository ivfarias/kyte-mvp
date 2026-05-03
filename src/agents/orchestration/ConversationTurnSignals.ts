export interface ConversationTurnSignals {
  isFirstAssistantReply: boolean;
}

interface DeriveConversationTurnSignalsInput {
  priorItems: readonly { type?: string; role: string; content?: unknown }[];
}

/**
 * Derives conversation turn signals from thread history.
 *
 * isFirstAssistantReply is true when there are no prior assistant messages
 * in the conversation. The LLM handles all social/greeting dynamics natively —
 * this signal is only used to determine whether to inject a first-reply nudge.
 */
export function deriveConversationTurnSignals(input: DeriveConversationTurnSignalsInput): ConversationTurnSignals {
  const hasPriorAssistantMessage = input.priorItems.some(
    (item) => item.type === 'message' && item.role === 'assistant'
  );
  return { isFirstAssistantReply: !hasPriorAssistantMessage };
}
