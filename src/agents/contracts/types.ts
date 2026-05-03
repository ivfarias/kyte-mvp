import { z } from 'zod';

export const ContractRuntimeConfigSchema = z.object({
  historyWindow: z.number().int().positive().default(12),
  bootstrapMaxChars: z.number().int().positive().default(12000),
  bootstrapTotalMaxChars: z.number().int().positive().default(60000),
});

export type ContractRuntimeConfig = z.infer<typeof ContractRuntimeConfigSchema>;
