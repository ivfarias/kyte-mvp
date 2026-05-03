import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeLogger } from '../../../../shared/utils/logging.js';
import { getLocaleInfoByUserId } from '../../../../shared/utils/locale.js';

vi.mock('../../../../shared/utils/locale.js', () => ({
  getLocaleInfoByUserId: vi.fn(),
}));

// Import after mocking
const { deriveCanonicalLanguageWithProfileFallback } = await import('../../../../infrastructure/persistence/services/LocaleManager.js');

describe('deriveCanonicalLanguageWithProfileFallback codeFromPreference fallback', () => {
  beforeEach(() => {
    vi.mocked(getLocaleInfoByUserId).mockReset();
    vi.spyOn(localeLogger, 'warn').mockReturnValue(undefined);
    vi.spyOn(localeLogger, 'info').mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('falls back to en quietly for unsupported locale in tests', async () => {
    // When userId locale resolves to en-US, profile preference fr-FR triggers codeFromPreference fallback
    vi.mocked(getLocaleInfoByUserId).mockReturnValue({
      iso2: 'US',
      country: 'United States',
      countryCode: 'US',
      language: 'English',
      languageCode: 'en-US',
      primaryLanguage: 'en',
      phoneCode: '1',
      currencySymbol: '$',
      currencyName: 'US Dollar',
      timezone: 'America/New_York',
    });

    const result = deriveCanonicalLanguageWithProfileFallback('5511999999999', 'fr-FR');

    // fr-FR is not pt or es, so codeFromPreference falls back to 'en'
    expect(result.code).toBe('en');
    expect(result.preference).toBe('fr-FR');
    expect(result.iso2).toBe('US');

    expect(localeLogger.warn).not.toHaveBeenCalled();
  });

  it('does not warn when codeFromPreference resolves to pt', async () => {
    vi.mocked(getLocaleInfoByUserId).mockReturnValue({
      iso2: 'US',
      country: 'United States',
      countryCode: 'US',
      language: 'English',
      languageCode: 'en-US',
      primaryLanguage: 'en',
      phoneCode: '1',
      currencySymbol: '$',
      currencyName: 'US Dollar',
      timezone: 'America/New_York',
    });

    const result = deriveCanonicalLanguageWithProfileFallback('5511999999999', 'pt-BR');

    expect(result.code).toBe('pt');
    expect(result.iso2).toBe('BR');
    expect(localeLogger.warn).not.toHaveBeenCalled();
  });

  it('does not warn when codeFromPreference resolves to es', async () => {
    vi.mocked(getLocaleInfoByUserId).mockReturnValue({
      iso2: 'US',
      country: 'United States',
      countryCode: 'US',
      language: 'English',
      languageCode: 'en-US',
      primaryLanguage: 'en',
      phoneCode: '1',
      currencySymbol: '$',
      currencyName: 'US Dollar',
      timezone: 'America/New_York',
    });

    const result = deriveCanonicalLanguageWithProfileFallback('5511999999999', 'es-MX');

    expect(result.code).toBe('es');
    expect(result.iso2).toBe('MX');
    expect(localeLogger.warn).not.toHaveBeenCalled();
  });
});
