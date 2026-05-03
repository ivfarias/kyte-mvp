export type SupportedLanguageCode = 'pt' | 'es' | 'en';

export type LocaleMetadata = {
  iso2: string;
  country: string;
  countryCode: string;
  language: string;
  languageCode: string;
  primaryLanguage: SupportedLanguageCode;
  phoneCode: string;
  currencySymbol: string;
  currencyName: string;
  timezone: string;
};

export const LocaleInfo = {
  AR: { iso2: 'AR', country: 'Argentina', countryCode: 'AR', language: 'Spanish from Argentina', languageCode: 'es-AR', primaryLanguage: 'es', phoneCode: '54', currencySymbol: '$', currencyName: 'Argentine Peso', timezone: 'America/Argentina/Buenos_Aires' },
  BO: { iso2: 'BO', country: 'Bolivia', countryCode: 'BO', language: 'Spanish from Bolivia', languageCode: 'es-BO', primaryLanguage: 'es', phoneCode: '591', currencySymbol: 'Bs.', currencyName: 'Boliviano', timezone: 'America/La_Paz' },
  BR: { iso2: 'BR', country: 'Brazil', countryCode: 'BR', language: 'Portuguese from Brazil', languageCode: 'pt-BR', primaryLanguage: 'pt', phoneCode: '55', currencySymbol: 'R$', currencyName: 'Brazilian Real', timezone: 'America/Sao_Paulo' },
  CL: { iso2: 'CL', country: 'Chile', countryCode: 'CL', language: 'Spanish from Chile', languageCode: 'es-CL', primaryLanguage: 'es', phoneCode: '56', currencySymbol: '$', currencyName: 'Chilean Peso', timezone: 'America/Santiago' },
  CO: { iso2: 'CO', country: 'Colombia', countryCode: 'CO', language: 'Spanish from Colombia', languageCode: 'es-CO', primaryLanguage: 'es', phoneCode: '57', currencySymbol: '$', currencyName: 'Colombian Peso', timezone: 'America/Bogota' },
  CR: { iso2: 'CR', country: 'Costa Rica', countryCode: 'CR', language: 'Spanish from Costa Rica', languageCode: 'es-CR', primaryLanguage: 'es', phoneCode: '506', currencySymbol: '₡', currencyName: 'Costa Rican Colón', timezone: 'America/Costa_Rica' },
  CU: { iso2: 'CU', country: 'Cuba', countryCode: 'CU', language: 'Spanish from Cuba', languageCode: 'es-CU', primaryLanguage: 'es', phoneCode: '53', currencySymbol: '$', currencyName: 'Cuban Peso', timezone: 'America/Havana' },
  DO: { iso2: 'DO', country: 'Dominican Republic', countryCode: 'DO', language: 'Spanish from Dominican Republic', languageCode: 'es-DO', primaryLanguage: 'es', phoneCode: '1-809', currencySymbol: 'RD$', currencyName: 'Dominican Peso', timezone: 'America/Santo_Domingo' },
  EC: { iso2: 'EC', country: 'Ecuador', countryCode: 'EC', language: 'Spanish from Ecuador', languageCode: 'es-EC', primaryLanguage: 'es', phoneCode: '593', currencySymbol: '$', currencyName: 'United States Dollar', timezone: 'America/Guayaquil' },
  SV: { iso2: 'SV', country: 'El Salvador', countryCode: 'SV', language: 'Spanish from El Salvador', languageCode: 'es-SV', primaryLanguage: 'es', phoneCode: '503', currencySymbol: '$', currencyName: 'United States Dollar', timezone: 'America/El_Salvador' },
  GT: { iso2: 'GT', country: 'Guatemala', countryCode: 'GT', language: 'Spanish from Guatemala', languageCode: 'es-GT', primaryLanguage: 'es', phoneCode: '502', currencySymbol: 'Q', currencyName: 'Guatemalan Quetzal', timezone: 'America/Guatemala' },
  HN: { iso2: 'HN', country: 'Honduras', countryCode: 'HN', language: 'Spanish from Honduras', languageCode: 'es-HN', primaryLanguage: 'es', phoneCode: '504', currencySymbol: 'L', currencyName: 'Honduran Lempira', timezone: 'America/Tegucigalpa' },
  MX: { iso2: 'MX', country: 'Mexico', countryCode: 'MX', language: 'Spanish from Mexico', languageCode: 'es-MX', primaryLanguage: 'es', phoneCode: '52', currencySymbol: '$', currencyName: 'Mexican Peso', timezone: 'America/Mexico_City' },
  NI: { iso2: 'NI', country: 'Nicaragua', countryCode: 'NI', language: 'Spanish from Nicaragua', languageCode: 'es-NI', primaryLanguage: 'es', phoneCode: '505', currencySymbol: 'C$', currencyName: 'Nicaraguan Córdoba', timezone: 'America/Managua' },
  PA: { iso2: 'PA', country: 'Panama', countryCode: 'PA', language: 'Spanish from Panama', languageCode: 'es-PA', primaryLanguage: 'es', phoneCode: '507', currencySymbol: 'B/.', currencyName: 'Panamanian Balboa / US Dollar', timezone: 'America/Panama' },
  PY: { iso2: 'PY', country: 'Paraguay', countryCode: 'PY', language: 'Spanish from Paraguay', languageCode: 'es-PY', primaryLanguage: 'es', phoneCode: '595', currencySymbol: '₲', currencyName: 'Guaraní', timezone: 'America/Asuncion' },
  PE: { iso2: 'PE', country: 'Peru', countryCode: 'PE', language: 'Spanish from Peru', languageCode: 'es-PE', primaryLanguage: 'es', phoneCode: '51', currencySymbol: 'S/.', currencyName: 'Sol', timezone: 'America/Lima' },
  PR: { iso2: 'PR', country: 'Puerto Rico', countryCode: 'PR', language: 'Spanish from Puerto Rico', languageCode: 'es-PR', primaryLanguage: 'es', phoneCode: '1-787', currencySymbol: '$', currencyName: 'United States Dollar', timezone: 'America/Puerto_Rico' },
  UY: { iso2: 'UY', country: 'Uruguay', countryCode: 'UY', language: 'Spanish from Uruguay', languageCode: 'es-UY', primaryLanguage: 'es', phoneCode: '598', currencySymbol: '$U', currencyName: 'Uruguayan Peso', timezone: 'America/Montevideo' },
  VE: { iso2: 'VE', country: 'Venezuela', countryCode: 'VE', language: 'Spanish from Venezuela', languageCode: 'es-VE', primaryLanguage: 'es', phoneCode: '58', currencySymbol: 'Bs.', currencyName: 'Venezuelan Bolívar Soberano', timezone: 'America/Caracas' },
} as const satisfies Record<string, LocaleMetadata>;

const onlyDigits = (value: string) => (value || '').replace(/\D+/g, '');

const LOCALE_BY_PHONE_CODE: Array<{ phoneDigits: string; info: LocaleMetadata }> = Object.values(LocaleInfo).map(
  (info) => ({ phoneDigits: onlyDigits(info.phoneCode), info })
);

export function getLocaleInfoByUserId(userId: string): LocaleMetadata | null {
  const digits = onlyDigits(userId);
  let bestMatch: LocaleMetadata | null = null;
  let bestLen = 0;

  for (const { phoneDigits, info } of LOCALE_BY_PHONE_CODE) {
    if (digits.startsWith(phoneDigits) && phoneDigits.length > bestLen) {
      bestMatch = info;
      bestLen = phoneDigits.length;
    }
  }

  return bestMatch;
}
