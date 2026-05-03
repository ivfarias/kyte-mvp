import { maskId, localeLogger } from "../../../shared/utils/logging.js";
import {
  getLocaleInfoByUserId,
  type LocaleMetadata,
  type SupportedLanguageCode,
} from "../../../shared/utils/locale.js";

export type { SupportedLanguageCode } from "../../../shared/utils/locale.js";

export type PromptLanguage = 'Portuguese' | 'Spanish' | 'English';

export const PROMPT_LANGUAGE_BY_LOCALE: Record<SupportedLanguageCode, PromptLanguage> = {
  pt: 'Portuguese',
  es: 'Spanish',
  en: 'English',
};

export type CanonicalLanguagePreference = {
  code: SupportedLanguageCode;
  preference: string;
  iso2: string;
};

const LOCALE_NATIVE_CODES: ReadonlySet<SupportedLanguageCode> = new Set(['pt', 'es']);

const DEFAULT_ISO_BY_CODE: Record<SupportedLanguageCode, string> = { pt: 'BR', es: 'MX', en: 'US' };

const localeWarnedUsers = new Set<string>();

function warnLocaleFallbackOnce(userId: string, message: string, extra?: Record<string, unknown>): void {
  const key = userId.trim();
  if (!key) return;
  if (localeWarnedUsers.has(key)) return;
  localeWarnedUsers.add(key);
  if (localeWarnedUsers.size > 5000) localeWarnedUsers.clear();
  if (process.env.NODE_ENV === 'test') return;
  localeLogger.warn(message, { userId: maskId(userId), ...(extra ?? {}) });
}

function buildCanonicalPreference(userId: string, info: LocaleMetadata | null): CanonicalLanguagePreference {
  if (!info) {
    warnLocaleFallbackOnce(userId, 'Locale not resolved; defaulting to English');
    return { code: 'en', preference: 'en-US', iso2: 'US' };
  }

  const iso = info.iso2.toUpperCase();
  const preference = info.languageCode?.trim() ? info.languageCode : `${info.primaryLanguage}-${iso}`;

  if (LOCALE_NATIVE_CODES.has(info.primaryLanguage)) {
    return { code: info.primaryLanguage, preference, iso2: iso };
  }

  warnLocaleFallbackOnce(userId, 'Unsupported locale info; defaulting to English', {
    language: info.language,
    languageCode: info.languageCode,
    primaryLanguage: info.primaryLanguage,
  });
  return { code: 'en', preference: info.languageCode?.trim() || 'en-US', iso2: iso };
}

export function deriveCanonicalLanguage(userId: string): CanonicalLanguagePreference {
  const localeInfo = getLocaleInfoByUserId(userId);
  return buildCanonicalPreference(userId, localeInfo);
}

function normaliseLanguagePreference(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function codeFromPreference(preference: string): SupportedLanguageCode {
  const lower = preference.toLowerCase();
  if (lower.startsWith('pt')) return 'pt';
  if (lower.startsWith('es')) return 'es';
  if (process.env.NODE_ENV !== 'test') {
    localeLogger.warn('codeFromPreference falling back to en for unsupported preference', {
      preference,
    });
  }
  return 'en';
}

export function deriveCanonicalLanguageWithProfileFallback(
  userId: string,
  profilePreference?: string | null
): CanonicalLanguagePreference {
  const canonical = deriveCanonicalLanguage(userId);
  if (canonical.code !== 'en' || canonical.preference !== 'en-US') {
    return canonical;
  }

  const preferred = normaliseLanguagePreference(profilePreference);
  if (!preferred) return canonical;

  const code = codeFromPreference(preferred);

  localeLogger.info('Locale unresolved by userId; using profile language preference', {
    userId: maskId(userId),
    preference: preferred,
    code,
  });

  return {
    code,
    preference: preferred,
    iso2: DEFAULT_ISO_BY_CODE[code],
  };
}

export function languageCodeForUserId(userId: string): SupportedLanguageCode {
  return deriveCanonicalLanguage(userId).code;
}

export function languagePreferenceForUserId(userId: string): string {
  return deriveCanonicalLanguage(userId).preference;
}

function getPromptLanguageForUserId(userId: string): PromptLanguage {
  const locale = languageCodeForUserId(userId);
  return PROMPT_LANGUAGE_BY_LOCALE[locale];
}

const LANGUAGE_INSTRUCTIONS: Record<PromptLanguage, string> = {
  Portuguese: 'You MUST strictly adhere to the user\'s language. Your response MUST be in Brazilian Portuguese (pt-BR). Do not deviate from this language for any reason.',
  Spanish: 'You MUST strictly adhere to the user\'s language. Your response MUST be in Latin American Spanish. Do not deviate from this language for any reason.',
  English: 'You MUST respond in English.',
};

export function getLanguageInstructionForUserId(userId: string): string {
  const label = getPromptLanguageForUserId(userId);
  const instruction = LANGUAGE_INSTRUCTIONS[label];
  if (instruction) return instruction;
  throw new TypeError(`Could not generate language instruction for user ${maskId(userId)}`);
}

function coerceUserId(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value).trim();
  return '';
}

type RunContextLike = {
  userId?: unknown;
  user_id?: unknown;
  context?: {
    userId?: unknown;
    user_id?: unknown;
    session?: {
      userId?: unknown;
      user_id?: unknown;
    }
  };
  session?: {
    userId?: unknown;
    user_id?: unknown;
  };
  user?: {
    id?: unknown;
    userId?: unknown;
  };
  profile?: {
    userId?: unknown;
    id?: unknown;
  };
}

export function resolveUserIdFromRunContext(runContext: RunContextLike | null | undefined): string {
  if (!runContext) throw new TypeError('Cannot resolve userId: runContext is null or undefined');
  const candidates: unknown[] = [
    runContext.userId,
    runContext.user_id,
    runContext.context?.userId,
    runContext.context?.user_id,
    runContext.context?.session?.userId,
    runContext.context?.session?.user_id,
    runContext.session?.userId,
    runContext.session?.user_id,
    runContext.user?.id,
    runContext.user?.userId,
    runContext.profile?.userId,
    runContext.profile?.id,
  ];
  for (const candidate of candidates) {
    const normalized = coerceUserId(candidate);
    if (normalized) return normalized;
  }
  throw new TypeError('Could not resolve userId from the provided runContext');
}

export function getLanguageInstructionForRunContext(runContext: RunContextLike | null | undefined): string {
  const userId = resolveUserIdFromRunContext(runContext);
  return getLanguageInstructionForUserId(userId);
}
