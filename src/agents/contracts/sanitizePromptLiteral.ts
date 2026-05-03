const DANGEROUS_CONTROL_CHARS_REGEX = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\p{Cf}\u2028\u2029]/gu;

export function sanitizePromptLiteral(value: string | null | undefined): string {
  if (typeof value !== 'string') return '';
  return value.replace(DANGEROUS_CONTROL_CHARS_REGEX, '');
}
