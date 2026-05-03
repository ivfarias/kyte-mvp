/**
 * Extracts readable text from OpenAI agent response payloads.
 * Handles two common response shapes:
 *   1. { output_text: string } — direct text output
 *   2. { output: [{ content: [{ text: { value: string } }] }] } — structured content block
 */
export function extractResponseText(payload: unknown): string {
  const asRecord = payload as {
    output_text?: unknown;
    output?: Array<{ content?: Array<{ text?: { value?: unknown } }> }>;
  };

  const direct = String(asRecord.output_text ?? '').trim();
  if (direct) return direct;

  const first = asRecord.output?.[0]?.content?.[0]?.text?.value;
  if (typeof first === 'string') {
    const trimmed = first.trim();
    if (trimmed) return trimmed;
  }

  return '';
}