import { z } from 'zod';

export const EmailSchema = z.string().email();
const EMAIL_CANDIDATE_REGEX = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const MAX_EMBEDDED_EMAIL_MESSAGE_LENGTH = 100;
const MAX_SURROUNDING_TOKENS = 8;
const QUOTE_CHARS = new Set(['"', "'", '`']);

export function normalizeEmail(email: string): string {
  return email.toLowerCase().trim();
}

export function extractEmail(text: string): string | null {
  const trimmed = text.trim();

  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_EMBEDDED_EMAIL_MESSAGE_LENGTH ||
    !trimmed.includes('@') ||
    trimmed.includes('://') ||
    trimmed.toLowerCase().includes('mailto:')
  ) {
    return null;
  }

  const directEmail = validateExtractedEmail(trimmed);
  if (directEmail) return directEmail;

  const candidates = [...trimmed.matchAll(EMAIL_CANDIDATE_REGEX)]
    .map((match): { original: string; normalized: string; index: number } | null => {
      const normalized = validateExtractedEmail(match[0]);
      if (!normalized || match.index === undefined) return null;
      return { original: match[0], normalized, index: match.index };
    })
    .filter((c): c is { original: string; normalized: string; index: number } => c !== null);

  if (candidates.length !== 1) return null;

  const [{ original, normalized, index }] = candidates;

  const before = index > 0 ? trimmed[index - 1] : '';
  const after = index + original.length < trimmed.length ? trimmed[index + original.length] : '';
  if (QUOTE_CHARS.has(before) || QUOTE_CHARS.has(after)) return null;
  const surroundingText = `${trimmed.slice(0, index)} ${trimmed.slice(index + original.length)}`
    .replace(/[.,!?;:()<>[\]{}]/g, ' ')
    .trim();

  if (!surroundingText) return normalized;

  const surroundingTokens = surroundingText.split(/\s+/).filter(Boolean);
  if (surroundingTokens.length > MAX_SURROUNDING_TOKENS) return null;

  return normalized;
}

export function isValidEmail(email: string): boolean {
  return EmailSchema.safeParse(email).success;
}

function validateExtractedEmail(candidate: string): string | null {
  const normalized = normalizeEmail(candidate);
  const result = EmailSchema.safeParse(normalized);
  if (!result.success) return null;
  if (normalized.includes('..') || normalized.startsWith('.')) return null;
  return result.data;
}
