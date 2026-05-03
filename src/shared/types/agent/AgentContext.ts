export interface AgentContext {
  userId: string;
  aid: string;
  sessionId: string;
  cartId?: string;
  agentName: string;
  timestamp: Date | string;
  handoffData?: Record<string, unknown>;
  conversationHistory?: unknown[];
}
