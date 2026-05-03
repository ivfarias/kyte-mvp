import type { WhatsAppMessage } from '../../../../shared/types/WhatsAppTypes.js';
import type { CacheService } from '../../../persistence/services/CacheService.js';
import type { MediaProcessingService } from '../../../persistence/services/MediaProcessingService.js';
import {
  fallbackMessage,
  type LocaleCode,
  type FallbackKey,
} from '../fallbacks.js';
import { startEventObservation, endObservation } from '../../../langfuse/observability.js';
import { whatsappServiceLogger, maskId } from '../../../../shared/utils/logging.js';

export interface ResolveOptions {
  userId: string;
  requestId?: string;
  language: LocaleCode;
  captureBodies: boolean;
  cache?: CacheService;
  sendUserMessage: (text: string) => Promise<void>;
}

export interface ResolvedInbound {
  text: string;
  hasMedia: boolean;
  mediaType: WhatsAppMessage['type'];
}

interface HandlerContext extends ResolveOptions {
  media: MediaProcessingService;
  fallback: (key: FallbackKey, params?: Record<string, string>) => string;
  redactInput<T>(value: T): unknown;
  redactText(text: string): unknown;
}

interface InboundHandler {
  canHandle(message: WhatsAppMessage): boolean;
  handle(message: WhatsAppMessage, context: HandlerContext): Promise<ResolvedInbound>;
}

export class WhatsAppInboundPipeline {
  private readonly handlers: InboundHandler[];

  constructor(private readonly media: MediaProcessingService) {
    this.handlers = [
      new AudioInboundHandler(),
      new ImageInboundHandler(),
      new DocumentInboundHandler(),
      new TextInboundHandler(),
      new UnsupportedInboundHandler(),
    ];
  }

  async resolve(message: WhatsAppMessage, options: ResolveOptions): Promise<ResolvedInbound> {
    const fallback = (key: FallbackKey, params?: Record<string, string>) => fallbackMessage(key, options.language, params);
    const redactInput = <T,>(value: T) => (options.captureBodies ? value : { redacted: true });
    const redactText = (text: string) =>
      options.captureBodies ? { text } : { textLength: text.length, redacted: true };

    const context: HandlerContext = {
      ...options,
      media: this.media,
      fallback,
      redactInput,
      redactText,
    };

    const handler = this.handlers.find(h => h.canHandle(message));
    // Safe: UnsupportedInboundHandler is always the terminal handler and matches everything
    return handler!.handle(message, context);
  }
}

class AudioInboundHandler implements InboundHandler {
  canHandle(message: WhatsAppMessage): boolean {
    return message.type === 'audio' || message.type === 'voice';
  }

  async handle(message: WhatsAppMessage, context: HandlerContext): Promise<ResolvedInbound> {
    const mediaId = message.audio?.id || message.voice?.id;
    if (!mediaId) {
      if (process.env.NODE_ENV !== 'test') {
        whatsappServiceLogger.error('No media ID found for audio/voice message');
      }
      return {
        text: context.fallback('audioError'),
        hasMedia: true,
        mediaType: message.type,
      };
    }

    whatsappServiceLogger.info(`${message.type} message`, { mediaId });
    const observation = startEventObservation('audio_transcribed', {
      input: context.redactInput({ mediaId, requestId: context.requestId, userId: context.userId }),
      metadata: {
        channel: 'whatsapp',
        mediaId,
        requestId: context.requestId,
        userId: context.userId,
      },
    });

    try {
      let transcript = await context.media.transcribeAudio(mediaId);
      if (!transcript.trim()) {
        if (process.env.NODE_ENV !== 'test') {
          whatsappServiceLogger.warn('Audio transcription returned empty result', { mediaId });
        }
        transcript = context.fallback('audioEmpty');
      }

      endObservation(observation, {
        output: context.redactText(transcript),
        metadata: {
          status: transcript === context.fallback('audioEmpty') ? 'fallback' : 'processed',
          mediaId,
        },
      });

      return {
        text: transcript,
        hasMedia: true,
        mediaType: message.type,
      };
    } catch (error) {
      if (process.env.NODE_ENV !== 'test') {
        whatsappServiceLogger.warn('Audio transcription failed', {
          mediaId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      endObservation(observation, {
        output: { redacted: true },
        metadata: {
          status: 'error',
          mediaId,
          errorName: error instanceof Error ? error.name : 'unknown',
        },
      });
      return {
        text: context.fallback('audioError'),
        hasMedia: true,
        mediaType: message.type,
      };
    }
  }
}

class ImageInboundHandler implements InboundHandler {
  canHandle(message: WhatsAppMessage): boolean {
    return message.type === 'image';
  }

  async handle(message: WhatsAppMessage, context: HandlerContext): Promise<ResolvedInbound> {
    const mediaId = message.image?.id;
    if (!mediaId) {
      if (process.env.NODE_ENV !== 'test') {
        whatsappServiceLogger.error('No media ID found for image message');
      }
      return {
        text: context.fallback('imageError'),
        hasMedia: true,
        mediaType: message.type,
      };
    }

    whatsappServiceLogger.info('image message', { mediaId });
    const observation = startEventObservation('image_described', {
      input: context.redactInput({ mediaId, requestId: context.requestId, userId: context.userId }),
      metadata: {
        channel: 'whatsapp',
        mediaId,
        requestId: context.requestId,
        userId: context.userId,
      },
    });

    try {
      let description = await context.media.describeImage(mediaId);
      if (!description.trim()) {
        if (process.env.NODE_ENV !== 'test') {
          whatsappServiceLogger.warn('Image description returned empty result', { mediaId });
        }
        description = context.fallback('imageEmpty');
      }

      const fallbackUsed = description === context.fallback('imageEmpty');
      endObservation(observation, {
        output: fallbackUsed ? { redacted: true } : context.redactText(description),
        metadata: {
          status: fallbackUsed ? 'fallback' : 'processed',
          mediaId,
        },
      });

      return {
        text: description,
        hasMedia: true,
        mediaType: message.type,
      };
    } catch (error) {
      if (process.env.NODE_ENV !== 'test') {
        whatsappServiceLogger.warn('Image description failed', {
          mediaId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      endObservation(observation, {
        output: { redacted: true },
        metadata: {
          status: 'error',
          mediaId,
          errorName: error instanceof Error ? error.name : 'unknown',
        },
      });
      return {
        text: context.fallback('imageError'),
        hasMedia: true,
        mediaType: message.type,
      };
    }
  }
}

class DocumentInboundHandler implements InboundHandler {
  canHandle(message: WhatsAppMessage): boolean {
    return message.type === 'document';
  }

  async handle(message: WhatsAppMessage, context: HandlerContext): Promise<ResolvedInbound> {
    const mediaId = message.document?.id;
    if (!mediaId) {
      whatsappServiceLogger.error('No media ID found for document message');
      return {
        text: context.fallback('unsupportedFile'),
        hasMedia: true,
        mediaType: message.type,
      };
    }

    whatsappServiceLogger.info('document message', { mediaId });
    const handler = context.media.determineFileHandler(
      message.document?.mime_type,
      message.document?.filename
    );

    switch (handler) {
      case 'vision':
        return await this.handleVisionDocument(mediaId, message, context);
      case 'whisper':
        return await this.handleWhisperDocument(mediaId, message, context);
      default:
        return {
          text: context.fallback('unsupportedFile'),
          hasMedia: true,
          mediaType: message.type,
        };
    }
  }

  private async handleVisionDocument(
    mediaId: string,
    message: WhatsAppMessage,
    context: HandlerContext
  ): Promise<ResolvedInbound> {
    const handlerName = 'vision';
    const observation = startEventObservation('image_described', {
      input: context.redactInput({ mediaId, requestId: context.requestId, userId: context.userId, handler: handlerName }),
      metadata: {
        channel: 'whatsapp',
        mediaId,
        requestId: context.requestId,
        handler: handlerName,
        userId: context.userId,
      },
    });

    try {
      let description = await context.media.describeImage(mediaId);
      if (!description.trim()) {
        description = context.fallback('imageError');
      }
      const fallbackUsed = description === context.fallback('imageError');
      endObservation(observation, {
        output: fallbackUsed ? { redacted: true } : context.redactText(description),
        metadata: {
          status: fallbackUsed ? 'fallback' : 'processed',
          mediaId,
        },
      });
      return {
        text: description,
        hasMedia: true,
        mediaType: message.type,
      };
    } catch (error) {
      endObservation(observation, {
        output: { redacted: true },
        metadata: {
          status: 'error',
          mediaId,
          errorName: error instanceof Error ? error.name : 'unknown',
        },
      });
      return {
        text: context.fallback('imageError'),
        hasMedia: true,
        mediaType: message.type,
      };
    }
  }

  private async handleWhisperDocument(
    mediaId: string,
    message: WhatsAppMessage,
    context: HandlerContext
  ): Promise<ResolvedInbound> {
    const handlerName = 'whisper';
    const observation = startEventObservation('audio_transcribed', {
      input: context.redactInput({ mediaId, requestId: context.requestId, userId: context.userId, handler: handlerName }),
      metadata: {
        channel: 'whatsapp',
        mediaId,
        requestId: context.requestId,
        handler: handlerName,
        userId: context.userId,
      },
    });

    try {
      let transcript = await context.media.transcribeAudio(mediaId);
      if (!transcript.trim()) {
        transcript = context.fallback('audioError');
      }
      const fallbackUsed = transcript === context.fallback('audioError');
      endObservation(observation, {
        output: fallbackUsed ? { redacted: true } : context.redactText(transcript),
        metadata: {
          status: fallbackUsed ? 'fallback' : 'processed',
          mediaId,
        },
      });
      return {
        text: transcript,
        hasMedia: true,
        mediaType: message.type,
      };
    } catch (error) {
      endObservation(observation, {
        output: { redacted: true },
        metadata: {
          status: 'error',
          mediaId,
          errorName: error instanceof Error ? error.name : 'unknown',
        },
      });
      return {
        text: context.fallback('audioError'),
        hasMedia: true,
        mediaType: message.type,
      };
    }
  }
}

class TextInboundHandler implements InboundHandler {
  canHandle(message: WhatsAppMessage): boolean {
    return message.type === 'text';
  }

  async handle(message: WhatsAppMessage, context: HandlerContext): Promise<ResolvedInbound> {
    whatsappServiceLogger.info('Processing text message', {
      requestId: context.requestId,
      userId: maskId(context.userId),
      length: message.text?.body?.length ?? 0,
    });
    return {
      text: message.text?.body || '',
      hasMedia: false,
      mediaType: message.type,
    };
  }
}

class UnsupportedInboundHandler implements InboundHandler {
  canHandle(): boolean {
    return true;
  }

  async handle(message: WhatsAppMessage, context: HandlerContext): Promise<ResolvedInbound> {
    whatsappServiceLogger.info('Unsupported message type', { type: message.type });
    return {
      text: context.fallback('unsupportedMessageType', { type: message.type }),
      hasMedia: message.type !== 'text',
      mediaType: message.type,
    };
  }
}
