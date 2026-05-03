export function extractJsonContent(response: unknown): string | null {
  const content = (response as { choices?: Array<{ message?: { content?: string | null } }> })?.choices?.[0]
    ?.message?.content;
  return typeof content === 'string' && content.trim() ? content : null;
}
