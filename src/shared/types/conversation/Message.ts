import { z } from 'zod';

export const MessageSchema = z.object({
  messageId: z.string().describe('Unique message identifier'),
  sessionId: z.string().describe('Conversation session identifier'),
  userId: z.string().describe('User identifier'),
  role: z.enum(['user', 'assistant', 'system']).describe('Message sender role'),
  content: z.string().describe('Message content'),
  timestamp: z.union([z.date(), z.string()]).describe('Message timestamp'),
  metadata: z.record(z.string(), z.unknown()).optional().describe('Additional message metadata'),
});

export type Message = z.infer<typeof MessageSchema>;
