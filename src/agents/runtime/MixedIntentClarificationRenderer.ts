/**
 * MixedIntentClarificationRenderer — deterministic response for the
 * specialist-plus-Kyte no-account clarification path.
 *
 * When the user's message contains both a Kyte feature interest and a
 * specialist topic, and the user has no Kyte account, the app already knows
 * the correct next question. This renderer returns it without calling the model.
 */

const CLARIFICATION_BY_LOCALE: Record<string, string> = {
  'pt-BR':
    'Posso te ajudar por dois caminhos: com a ferramenta para catálogo no Kyte ou com dicas práticas para vender melhor no WhatsApp. Qual você quer seguir primeiro?',
  'pt-PT':
    'Posso ajudar-te por dois caminhos: com a ferramenta para catálogo no Kyte ou com dicas práticas para vender melhor no WhatsApp. Qual preferes seguir primeiro?',
  'en-US':
    "I can help you in two ways: setting up your catalog in Kyte's app, or with practical tips to sell better on WhatsApp. Which would you like to start with?",
  'es-ES':
    'Puedo ayudarte por dos caminos: con la herramienta de catálogo en Kyte o con consejos prácticos para vender mejor por WhatsApp. ¿Cuál quieres seguir primero?',
};

/**
 * Returns the localized clarification question for the mixed-intent no-account path.
 * Falls back to pt-BR when the locale is not covered.
 */
export function renderMixedIntentClarification(locale: string): string {
  return CLARIFICATION_BY_LOCALE[locale] ?? CLARIFICATION_BY_LOCALE['en-US']!;
}
