import { z } from 'zod';

export const CreateSessionBodySchema = z.object({
  aid: z.string().min(1),
  uid: z.string().min(1),
  wid: z.string().min(1),
});

export const RegisterIdentityBodySchema = z.object({
  phone: z.string().min(1),
  aid: z.string().min(1),
});

export const ValidatePhoneBodySchema = z.object({
  phone: z.string().min(1),
  save_to_bank: z.boolean().optional().default(false),
});

export const KaiBodySchema = z.object({
  phone: z.string().min(1),
  question: z.string().min(1),
});

export type CreateSessionBody = z.infer<typeof CreateSessionBodySchema>;
export type RegisterIdentityBody = z.infer<typeof RegisterIdentityBodySchema>;
export type ValidatePhoneBody = z.infer<typeof ValidatePhoneBodySchema>;
export type KaiBody = z.infer<typeof KaiBodySchema>;
