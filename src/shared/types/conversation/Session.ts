import { z } from 'zod';
import {
  CONVERSATION_ACTIVE_WORKFLOWS,
  CONVERSATION_AWAITING_FIELDS,
} from '../UserProfile.js';

export const ConversationStateLastToolOutcomeSchema = z.object({
  tool: z.string(),
  status: z.enum(['success', 'error']),
  summary: z.string(),
  at: z.string(),
});

export const ConversationStateSchema = z.object({
  activeWorkflow: z.enum(CONVERSATION_ACTIVE_WORKFLOWS),
  pendingUserIntent: z.string().nullable(),
  awaitingField: z.enum(CONVERSATION_AWAITING_FIELDS),
  postConnectFeature: z.string().nullable(),
  lastToolOutcome: ConversationStateLastToolOutcomeSchema.nullable(),
});

export const PartialConversationStateSchema = ConversationStateSchema.extend({
  lastToolOutcome: ConversationStateLastToolOutcomeSchema.partial().nullable().optional(),
}).partial();

export const SessionSchema = z.object({
  sessionId: z.string().describe('Unique session identifier'),
  userId: z.string().describe('User identifier'),
  aid: z.string().describe('Account ID'),
  currentAgent: z.string().optional().describe('Current active agent'),
  startedAt: z.union([z.date(), z.string()]).describe('Session start timestamp'),
  lastMessageAt: z.union([z.date(), z.string()]).describe('Last message timestamp'),
  lastTraceId: z.string().optional().describe('Last Langfuse trace ID'),
  lastRunId: z.string().optional().describe('Last run ID'),
  conversationState: ConversationStateSchema.optional().describe('Durable conversational workflow state'),
  context: z.record(z.string(), z.unknown()).optional().describe('Session context data'),
});

export type Session = z.infer<typeof SessionSchema>;
