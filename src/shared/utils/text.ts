export function toPlainTextFromMarkdown(input: string): string {
  let s = input ?? '';
  if (typeof s !== 'string' || s.length === 0) return '';
  const protectedUrls: string[] = [];

  const protectUrls = (value: string): string =>
    value.replace(/https?:\/\/\S+/g, (url) => {
      const token = `@@URLTOKEN${protectedUrls.length}@@`;
      protectedUrls.push(url);
      return token;
    });

  const restoreUrls = (value: string): string =>
    value.replace(/@@URLTOKEN(\d+)@@/g, (_match, index) => protectedUrls[Number(index)] ?? '');

  s = s.replace(/\r\n/g, '\n');
  s = protectUrls(s);

  s = s.replace(/```[\s\S]*?```/g, (block) => block.replace(/```/g, '').trim());

  s = s.replace(/`([^`]+)`/g, '$1');

  s = s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt, url) => {
    const a = String(alt || '').trim();
    const u = String(url || '').trim();
    return a ? `${a} (${u})` : u;
  });

  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, text, url) => {
    const t = String(text || '').trim();
    const u = String(url || '').trim();
    return t ? `${t} (${u})` : u;
  });

  s = s.replace(/^#{1,6}\s*/gm, '');

  s = s.replace(/^>\s?/gm, '');

  s = s.replace(/\*\*([^*]+)\*\*/g, '$1');
  s = s.replace(/\*([^*]+)\*/g, '$1');
  s = s.replace(/__([^_]+)__/g, '$1');
  s = s.replace(/_([^_]+)_/g, '$1');

  s = s.replace(/^\|/gm, '');
  s = s.replace(/\|$/gm, '');
  s = s.replace(/\|/g, '  ');

  s = s.replace(/^(-{3,}|\*{3,})$/gm, '—');

  s = s.replace(/^\s*[+*]\s+/gm, '- ');

  s = s.replace(/\n{3,}/g, '\n\n');

  s = s.replace(/[\t ]+$/gm, '');

  s = s.trim();

  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      const parsed = JSON.parse(s);
      if (typeof parsed === 'string') {
        s = `"${parsed}"`;
      }
    } catch {
    }
  }

  return restoreUrls(s);
}

export function sanitizeEngagementText(input: string, maxWords = 250): string {
  let s = toPlainTextFromMarkdown(input || '');
  if (!s) return '';
  s = s.replace(/https?:\/\/\S+/g, '');
  s = s.replace(/\((https?:\/\/[^)]+)\)/g, '').replace(/\s{2,}/g, ' ');
  try {
    s = s.replace(/[\p{Extended_Pictographic}]/gu, '');
  } catch {
    s = s.replace(/[\u2600-\u27BF\u{1F300}-\u{1FAFF}]/gu, '');
  }
  const words = s.trim().split(/\s+/);
  if (words.length > maxWords) {
    s = words.slice(0, maxWords).join(' ');
  }
  return s.trim();
}

export function normalizeMatchingText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Normalizes raw trigger strings and checks which ones appear in the normalized message.
 * Deduplicates triggers after normalization to ensure consistent counting.
 * Returns both the match count and the original (non-normalized) trigger strings that matched.
 */
export function matchTriggers(
  triggers: readonly string[] | undefined,
  normalizedMessage: string
): { count: number; matchedTriggers: readonly string[] } {
  if (!triggers || triggers.length === 0) {
    return { count: 0, matchedTriggers: [] };
  }

  const normalizedToOriginal = new Map<string, string>();
  for (const trigger of triggers) {
    const normalized = normalizeMatchingText(trigger);
    if (normalized && !normalizedToOriginal.has(normalized)) {
      normalizedToOriginal.set(normalized, trigger);
    }
  }

  const matchedTriggers = [...normalizedToOriginal.entries()]
    .filter(([normalized]) => normalizedMessage.includes(normalized))
    .map(([, original]) => original);

  return { count: matchedTriggers.length, matchedTriggers };
}
