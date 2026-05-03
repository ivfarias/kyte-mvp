import { z } from 'zod';

export const SkillStatusSchema = z.enum(['draft', 'published', 'disabled']);
export const SkillChannelSchema = z.enum(['whatsapp']);

export const SkillTriggerSchema = z.object({
  intents: z.array(z.string().trim().min(1)).max(8).optional(),
  keywords: z.array(z.string().trim().min(1)).max(12).optional(),
  channels: z.array(SkillChannelSchema).max(2).optional(),
}).default({});

export const SkillBehaviorSchema = z.object({
  goal: z.string().trim().min(1).max(500),
  doRules: z.array(z.string().trim().min(1)).max(8).default([]),
  dontRules: z.array(z.string().trim().min(1)).max(8).default([]),
  examples: z.array(z.object({
    user: z.string().trim().min(1).max(280),
    assistant: z.string().trim().min(1).max(500),
  })).max(3).optional(),
});

export const SkillDefinitionSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(240).optional(),
  status: SkillStatusSchema.default('draft'),
  allowedTools: z.array(z.string().trim().min(1)).max(8).default([]),
  triggers: SkillTriggerSchema,
  behavior: SkillBehaviorSchema,
  priority: z.number().int().min(0).max(100).default(50),
}).strict();

function cloneOptionalArray<T>(values: readonly T[] | undefined): T[] | undefined {
  return values ? [...values] : undefined;
}

export function cloneSkillDefinition(skill: SkillDefinition): SkillDefinition {
  return {
    ...skill,
    allowedTools: [...skill.allowedTools],
    triggers: {
      ...(skill.triggers.intents ? { intents: cloneOptionalArray(skill.triggers.intents) } : {}),
      ...(skill.triggers.keywords ? { keywords: cloneOptionalArray(skill.triggers.keywords) } : {}),
      ...(skill.triggers.channels ? { channels: cloneOptionalArray(skill.triggers.channels) } : {}),
    },
    behavior: {
      ...skill.behavior,
      doRules: [...skill.behavior.doRules],
      dontRules: [...skill.behavior.dontRules],
      ...(skill.behavior.examples
        ? {
            examples: skill.behavior.examples.map((example) => ({ ...example })),
          }
        : {}),
    },
  };
}

export function parseSkillDefinitions(input: unknown): SkillDefinition[] {
  if (!Array.isArray(input)) {
    return [];
  }

  return input.flatMap((skill) => {
    const parsed = SkillDefinitionSchema.safeParse(skill);
    return parsed.success ? [cloneSkillDefinition(parsed.data)] : [];
  });
}

export type SkillStatus = z.infer<typeof SkillStatusSchema>;
export type SkillChannel = z.infer<typeof SkillChannelSchema>;
export type SkillTrigger = z.infer<typeof SkillTriggerSchema>;
export type SkillBehavior = z.infer<typeof SkillBehaviorSchema>;
export type SkillDefinition = z.infer<typeof SkillDefinitionSchema>;
