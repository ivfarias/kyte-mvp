import { z } from 'zod';

import { openai } from '../core/openai.js';
import {
  DEFAULT_OPENAI_TEXT_MODEL,
  buildDefaultOpenAIChatCompletionSettings,
} from '../../shared/constants/agent.js';
import { createLogger } from '../../shared/utils/logging.js';
import { extractJsonContent } from '../../shared/utils/openaiChat.js';

const logger = createLogger('SemanticIntentClassifier');

export const SemanticIntentSchema = z.object({
  primaryDomain: z.enum(['kyte_feature', 'specialist', 'capability_query', 'skill_management', 'general']),
  secondaryDomains: z.array(z.enum([
    'expertise_finance',
    'expertise_operations',
    'expertise_retail',
    'expertise_digital',
    'kyte_feature',
    'capability_query',
    'skill_management',
    'general',
  ])).default([]),
  kyteFeatureKey: z
    .enum([
      'inventory_control',
      'supplier_management',
      'cash_flow_management',
      'online_catalog_orders',
      'online_payment',
      'delivery_options',
      'product_variations',
      'open_orders_management',
      'customer_credit',
    ])
    .nullable(),
  specialistSkillId: z.string().nullable(),
  relationship: z.enum(['single_topic', 'mixed_goal', 'unclear']),
  intentMode: z.enum(['action', 'informational', 'discovery']).nullable(),
  confidence: z.number().min(0).max(1),
});

export type SemanticIntent = z.infer<typeof SemanticIntentSchema>;

const SEMANTIC_INTENT_JSON_SCHEMA = z.toJSONSchema(SemanticIntentSchema);

const FALLBACK_INTENT: SemanticIntent = {
  primaryDomain: 'general',
  secondaryDomains: [],
  kyteFeatureKey: null,
  specialistSkillId: null,
  relationship: 'unclear',
  intentMode: null,
  confidence: 0,
};

const SYSTEM_PROMPT_TEMPLATE = [
  'You classify user intent for Kai runtime routing.',
  'Locale: {{locale}}.',
  'Return JSON only.',
  'Set primaryDomain to kyte_feature, specialist, capability_query, skill_management, or general.',
  'Use skill_management when the user wants to create, edit, publish, test, list, or delete a skill/automation/routine — regardless of language or phrasing (e.g. "criar uma skill", "I want to make an automation", "quiero crear una habilidad", "new routine for checking sales").',
  'Use capability_query when the user is asking what Kai can do, what skills or features are available, what it is able to help with, or requesting a list of capabilities — regardless of phrasing or language.',
  'Examples of capability_query: "o que você pode fazer?", "quais são suas habilidades?", "você tem outras skills?", "me mostre o que você sabe fazer", "what can you help me with?", "qué puedes hacer?".',
  'Populate secondaryDomains with any additional advisory or kyte signals.',
  'Set specialistSkillId to a concrete advisor id when specialist intent is present (for example expertise_digital_advisor), else null.',
  'If the message contains both a Kyte product/store request and a separate advisory request, set relationship=mixed_goal.',
  'If both signals refer to the same underlying topic, set relationship=single_topic.',
  'Use relationship=unclear when intent is ambiguous.',
  'Use intentMode=discovery when the user is exploring solutions or looking for a tool fit.',
  'Use intentMode=action when the user wants to activate, configure, connect, or start doing something.',
  'Use intentMode=informational when the user wants explanation, pricing, or how-it-works guidance.',
  'Set kyteFeatureKey only when kyte_feature is present; otherwise set it to null.',
  'Set confidence conservatively between 0 and 1.',
].join('\n');

export async function classifyIntent(input: {
  message: string;
  recentContext: string;
  locale: string;
}): Promise<SemanticIntent> {
  try {
    const completion = await openai.chat.completions.create({
      model: DEFAULT_OPENAI_TEXT_MODEL,
      ...buildDefaultOpenAIChatCompletionSettings(),
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'semantic_intent',
          strict: true,
          schema: SEMANTIC_INTENT_JSON_SCHEMA,
        },
      },
      messages: [
        {
          role: 'system',
          content: SYSTEM_PROMPT_TEMPLATE.replace('{{locale}}', input.locale),
        },
        {
          role: 'user',
          content: input.recentContext
            ? `Message: ${input.message}\nRecent context: ${input.recentContext}`
            : `Message: ${input.message}`,
        },
      ],
      // signal property is typed but caller is responsible for providing an AbortSignal
    } satisfies Parameters<typeof openai.chat.completions.create>[0] & { signal?: AbortSignal });

    const raw = extractJsonContent(completion);
    if (!raw) {
      logger.warn('[classifyIntent] empty response from model', { locale: input.locale });
      return FALLBACK_INTENT;
    }

    const parsed = SemanticIntentSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      logger.warn('[classifyIntent] response failed schema validation', {
        locale: input.locale,
        error: parsed.error.message,
      });
      return FALLBACK_INTENT;
    }

    // Reject low-confidence results at the source — callers may apply a stricter threshold
    if (parsed.data.confidence < 0.5) {
      return FALLBACK_INTENT;
    }

    return parsed.data;
  } catch (err) {
    logger.warn('[classifyIntent] classification failed', {
      locale: input.locale,
      error: err instanceof Error ? err.message : String(err),
    });
    return FALLBACK_INTENT;
  }
}
