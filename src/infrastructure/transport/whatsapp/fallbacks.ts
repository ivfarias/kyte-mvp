export type LocaleCode = 'pt' | 'es' | 'en';

export type FallbackKey =
  | 'audioEmpty'
  | 'audioError'
  | 'imageEmpty'
  | 'imageError'
  | 'unsupportedFile'
  | 'unsupportedMessageType'
  | 'emptyMessage'
  | 'webhookError'
  | 'processMessageError';

const FALLBACK_MESSAGES: Record<FallbackKey, Record<LocaleCode, string>> = {
  audioEmpty: {
    pt: '[Áudio recebido, mas não foi possível transcrever]',
    es: '[Audio recibido, pero no fue posible transcribirlo]',
    en: '[Audio received, but it could not be transcribed]',
  },
  audioError: {
    pt: '[Áudio recebido, mas não foi possível processar]',
    es: '[Audio recibido, pero no fue posible procesarlo]',
    en: '[Audio received, but it could not be processed]',
  },
  imageEmpty: {
    pt: '[Imagem recebida, mas não foi possível descrever]',
    es: '[Imagen recibida, pero no fue posible describirla]',
    en: '[Image received, but it could not be described]',
  },
  imageError: {
    pt: '[Imagem recebida, mas não foi possível processar]',
    es: '[Imagen recibida, pero no fue posible procesarla]',
    en: '[Image received, but it could not be processed]',
  },
  unsupportedFile: {
    pt: '[Tipo de arquivo não suportado]',
    es: '[Tipo de archivo no soportado]',
    en: '[Unsupported file type]',
  },
  unsupportedMessageType: {
    pt: '[Tipo de mensagem não suportado: %TYPE%]',
    es: '[Tipo de mensaje no soportado: %TYPE%]',
    en: '[Unsupported message type: %TYPE%]',
  },
  emptyMessage: {
    pt: 'Mensagem vazia recebida',
    es: 'Mensaje vacío recibido',
    en: 'Empty message received',
  },
  webhookError: {
    pt: 'Erro ao processar mensagem',
    es: 'Error al procesar el mensaje',
    en: 'Error processing message',
  },
  processMessageError: {
    pt: 'Desculpe, ocorreu um erro inesperado. Por favor, tente novamente.',
    es: 'Lo siento, ocurrió un error inesperado. Por favor, intenta nuevamente.',
    en: 'Sorry, an unexpected error occurred. Please try again.',
  },
};

export function fallbackMessage(key: FallbackKey, language: LocaleCode, params: Record<string, string> = {}): string {
  const table = FALLBACK_MESSAGES[key];
  const template = table?.[language] ?? table?.pt ?? '';
  return template.replace(/%TYPE%/g, params.type ?? params.TYPE ?? '');
}
