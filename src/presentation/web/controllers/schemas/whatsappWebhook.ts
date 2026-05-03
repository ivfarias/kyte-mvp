import { z } from 'zod';

const WhatsAppMessageSchema = z.object({
  id: z.string(),
  from: z.string(),
  type: z.string(),
  text: z.object({ body: z.string() }).partial().optional(),
  image: z.object({ id: z.string() }).partial().optional(),
  audio: z.object({ id: z.string() }).partial().optional(),
  voice: z.object({ id: z.string() }).partial().optional(),
  document: z.object({ id: z.string(), mime_type: z.string().optional(), filename: z.string().optional() }).partial().optional(),
}).passthrough();

export const WhatsAppWebhookSchema = z.object({
  object: z.string().optional(),
  entry: z.array(z.object({
    id: z.string().optional(),
    changes: z.array(z.object({
      value: z.object({
        messages: z.array(WhatsAppMessageSchema).optional()
      }).passthrough()
    })).optional()
  })).nonempty()
}).passthrough();

export const WhatsAppVerificationQuerySchema = z.object({
  'hub.mode': z.string().min(1),
  'hub.verify_token': z.string().min(1),
  'hub.challenge': z.string().min(1),
}).passthrough();

export type WhatsAppWebhook = z.infer<typeof WhatsAppWebhookSchema>;
