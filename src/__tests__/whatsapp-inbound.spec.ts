import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('../infrastructure/langfuse/observability.js', () => {
  const createHandle = () => ({
    update: vi.fn(),
    updateOtelSpanAttributes: vi.fn(),
    end: vi.fn(),
  });
  return {
    startEventObservation: vi.fn(() => createHandle()),
    endObservation: vi.fn(),
    updateObservation: vi.fn(),
    updateLangfuseTrace: vi.fn(),
  };
});

import { WhatsAppInboundPipeline } from '../infrastructure/transport/whatsapp/inbound/WhatsAppInboundPipeline.js';
import { fallbackMessage } from '../infrastructure/transport/whatsapp/fallbacks.js';
import type { WhatsAppMessage } from '../shared/types/WhatsAppTypes.js';

type MediaService = ConstructorParameters<typeof WhatsAppInboundPipeline>[0];

class FakeMediaService {
  transcribeAudio = vi.fn().mockResolvedValue('transcribed audio');
  describeImage = vi.fn().mockResolvedValue('image description');
  determineFileHandler = vi.fn().mockReturnValue('unsupported');
}

describe('WhatsAppInboundPipeline', () => {
  let media: FakeMediaService;
  let pipeline: WhatsAppInboundPipeline;

  beforeEach(() => {
    media = new FakeMediaService();
    pipeline = new WhatsAppInboundPipeline(media as unknown as MediaService);
  });

  const baseOptions = {
    userId: 'user-1',
    requestId: 'req-1',
    language: 'en' as const,
    captureBodies: false,
    cache: undefined,
  };

  it('returns plain text for text messages', async () => {
    const message: WhatsAppMessage = {
      id: 'msg-text',
      from: 'user-1',
      type: 'text',
      text: { body: 'hello there' },
    };

    const sendUserMessage = vi.fn();
    const resolved = await pipeline.resolve(message, {
      ...baseOptions,
      sendUserMessage,
    });

    expect(resolved.text).toBe('hello there');
    expect(resolved.hasMedia).toBe(false);
    expect(sendUserMessage).not.toHaveBeenCalled();
  });

  it('falls back when audio media id is missing', async () => {
    const message: WhatsAppMessage = {
      id: 'msg-audio',
      from: 'user-1',
      type: 'audio',
    };

    const sendUserMessage = vi.fn();
    const resolved = await pipeline.resolve(message, {
      ...baseOptions,
      sendUserMessage,
    });

    expect(resolved.text).toBe(fallbackMessage('audioError', 'en'));
    expect(resolved.hasMedia).toBe(true);
    expect(media.transcribeAudio).not.toHaveBeenCalled();
  });

  it('returns unsupported fallback for non-audio/image documents', async () => {
    const message: WhatsAppMessage = {
      id: 'msg-doc',
      from: 'user-1',
      type: 'document',
      document: {
        id: 'doc-1',
        mime_type: 'application/json',
        filename: 'data.json',
      },
    };

    media.determineFileHandler.mockReturnValue('unsupported');

    const sendUserMessage = vi.fn();
    const resolved = await pipeline.resolve(message, {
      ...baseOptions,
      sendUserMessage,
    });

    expect(media.describeImage).not.toHaveBeenCalled();
    expect(media.transcribeAudio).not.toHaveBeenCalled();
    expect(sendUserMessage).not.toHaveBeenCalled();
    expect(resolved.text).toBe(fallbackMessage('unsupportedFile', 'en'));
    expect(resolved.hasMedia).toBe(true);
  });

  it('transcribes image media successfully', async () => {
    const message: WhatsAppMessage = {
      id: 'msg-image',
      from: 'user-1',
      type: 'image',
      image: { id: 'img-1' },
    };

    media.describeImage.mockResolvedValue('a beautiful sunset over the ocean');

    const sendUserMessage = vi.fn();
    const resolved = await pipeline.resolve(message, {
      ...baseOptions,
      sendUserMessage,
    });

    expect(media.describeImage).toHaveBeenCalledWith('img-1');
    expect(resolved.text).toBe('a beautiful sunset over the ocean');
    expect(resolved.hasMedia).toBe(true);
    expect(resolved.mediaType).toBe('image');
  });

  it('falls back to imageEmpty when description is empty string', async () => {
    const message: WhatsAppMessage = {
      id: 'msg-image',
      from: 'user-1',
      type: 'image',
      image: { id: 'img-1' },
    };

    media.describeImage.mockResolvedValue('');

    const sendUserMessage = vi.fn();
    const resolved = await pipeline.resolve(message, {
      ...baseOptions,
      sendUserMessage,
    });

    expect(resolved.text).toBe(fallbackMessage('imageEmpty', 'en'));
    expect(resolved.hasMedia).toBe(true);
  });

  it('falls back to imageError when media.describeImage throws', async () => {
    const message: WhatsAppMessage = {
      id: 'msg-image',
      from: 'user-1',
      type: 'image',
      image: { id: 'img-1' },
    };

    media.describeImage.mockRejectedValue(new Error('vision API failed'));

    const sendUserMessage = vi.fn();
    const resolved = await pipeline.resolve(message, {
      ...baseOptions,
      sendUserMessage,
    });

    expect(resolved.text).toBe(fallbackMessage('imageError', 'en'));
    expect(resolved.hasMedia).toBe(true);
  });

  it('transcribes voice message successfully', async () => {
    const message: WhatsAppMessage = {
      id: 'msg-voice',
      from: 'user-1',
      type: 'voice',
      voice: { id: 'voice-1' },
    };

    media.transcribeAudio.mockResolvedValue('this is a voice transcription');

    const sendUserMessage = vi.fn();
    const resolved = await pipeline.resolve(message, {
      ...baseOptions,
      sendUserMessage,
    });

    expect(media.transcribeAudio).toHaveBeenCalledWith('voice-1');
    expect(resolved.text).toBe('this is a voice transcription');
    expect(resolved.hasMedia).toBe(true);
    expect(resolved.mediaType).toBe('voice');
  });

  it('falls back to audioEmpty when transcript is empty string', async () => {
    const message: WhatsAppMessage = {
      id: 'msg-audio',
      from: 'user-1',
      type: 'audio',
      audio: { id: 'audio-1' },
    };

    media.transcribeAudio.mockResolvedValue('');

    const sendUserMessage = vi.fn();
    const resolved = await pipeline.resolve(message, {
      ...baseOptions,
      sendUserMessage,
    });

    expect(resolved.text).toBe(fallbackMessage('audioEmpty', 'en'));
    expect(resolved.hasMedia).toBe(true);
  });

  it('falls back to audioError when media.transcribeAudio throws', async () => {
    const message: WhatsAppMessage = {
      id: 'msg-audio',
      from: 'user-1',
      type: 'audio',
      audio: { id: 'audio-1' },
    };

    media.transcribeAudio.mockRejectedValue(new Error('whisper API failed'));

    const sendUserMessage = vi.fn();
    const resolved = await pipeline.resolve(message, {
      ...baseOptions,
      sendUserMessage,
    });

    expect(resolved.text).toBe(fallbackMessage('audioError', 'en'));
    expect(resolved.hasMedia).toBe(true);
  });

  it('handles PDF as vision document successfully', async () => {
    const message: WhatsAppMessage = {
      id: 'msg-doc',
      from: 'user-1',
      type: 'document',
      document: {
        id: 'doc-1',
        mime_type: 'application/pdf',
        filename: 'report.pdf',
      },
    };

    media.determineFileHandler.mockReturnValue('vision');
    media.describeImage.mockResolvedValue('PDF content describes quarterly earnings');

    const sendUserMessage = vi.fn();
    const resolved = await pipeline.resolve(message, {
      ...baseOptions,
      sendUserMessage,
    });

    expect(media.determineFileHandler).toHaveBeenCalledWith('application/pdf', 'report.pdf');
    expect(media.describeImage).toHaveBeenCalledWith('doc-1');
    expect(resolved.text).toBe('PDF content describes quarterly earnings');
    expect(resolved.hasMedia).toBe(true);
    expect(resolved.mediaType).toBe('document');
  });

  it('handles vision document with empty description → imageError fallback', async () => {
    const message: WhatsAppMessage = {
      id: 'msg-doc',
      from: 'user-1',
      type: 'document',
      document: {
        id: 'doc-1',
        mime_type: 'application/pdf',
        filename: 'report.pdf',
      },
    };

    media.determineFileHandler.mockReturnValue('vision');
    media.describeImage.mockResolvedValue('');

    const sendUserMessage = vi.fn();
    const resolved = await pipeline.resolve(message, {
      ...baseOptions,
      sendUserMessage,
    });

    expect(resolved.text).toBe(fallbackMessage('imageError', 'en'));
    expect(resolved.hasMedia).toBe(true);
  });

  it('handles vision document with throwing describeImage → imageError fallback', async () => {
    const message: WhatsAppMessage = {
      id: 'msg-doc',
      from: 'user-1',
      type: 'document',
      document: {
        id: 'doc-1',
        mime_type: 'application/pdf',
        filename: 'report.pdf',
      },
    };

    media.determineFileHandler.mockReturnValue('vision');
    media.describeImage.mockRejectedValue(new Error('vision API unavailable'));

    const sendUserMessage = vi.fn();
    const resolved = await pipeline.resolve(message, {
      ...baseOptions,
      sendUserMessage,
    });

    expect(resolved.text).toBe(fallbackMessage('imageError', 'en'));
    expect(resolved.hasMedia).toBe(true);
  });

  it('handles audio file as whisper document', async () => {
    const message: WhatsAppMessage = {
      id: 'msg-doc',
      from: 'user-1',
      type: 'document',
      document: {
        id: 'doc-1',
        mime_type: 'audio/mp3',
        filename: 'recording.mp3',
      },
    };

    media.determineFileHandler.mockReturnValue('whisper');
    media.transcribeAudio.mockResolvedValue('the user said hello and goodbye');

    const sendUserMessage = vi.fn();
    const resolved = await pipeline.resolve(message, {
      ...baseOptions,
      sendUserMessage,
    });

    expect(media.determineFileHandler).toHaveBeenCalledWith('audio/mp3', 'recording.mp3');
    expect(media.transcribeAudio).toHaveBeenCalledWith('doc-1');
    expect(resolved.text).toBe('the user said hello and goodbye');
    expect(resolved.hasMedia).toBe(true);
    expect(resolved.mediaType).toBe('document');
  });

  it('handles whisper document with empty transcript → audioError fallback', async () => {
    const message: WhatsAppMessage = {
      id: 'msg-doc',
      from: 'user-1',
      type: 'document',
      document: {
        id: 'doc-1',
        mime_type: 'audio/mp3',
        filename: 'recording.mp3',
      },
    };

    media.determineFileHandler.mockReturnValue('whisper');
    media.transcribeAudio.mockResolvedValue('');

    const sendUserMessage = vi.fn();
    const resolved = await pipeline.resolve(message, {
      ...baseOptions,
      sendUserMessage,
    });

    expect(resolved.text).toBe(fallbackMessage('audioError', 'en'));
    expect(resolved.hasMedia).toBe(true);
  });

  it('catches all unmatched message types and returns unsupportedMessageType fallback', async () => {
    const message: WhatsAppMessage = {
      id: 'msg-unknown',
      from: 'user-1',
      type: 'sticker',
    };

    const sendUserMessage = vi.fn();
    const resolved = await pipeline.resolve(message, {
      ...baseOptions,
      sendUserMessage,
    });

    expect(resolved.text).toBe(fallbackMessage('unsupportedMessageType', 'en', { type: 'sticker' }));
    expect(resolved.hasMedia).toBe(true);
    expect(resolved.mediaType).toBe('sticker');
  });

  it('text message with missing text.body → returns empty string', async () => {
    const message: WhatsAppMessage = {
      id: 'msg-text',
      from: 'user-1',
      type: 'text',
    };

    const sendUserMessage = vi.fn();
    const resolved = await pipeline.resolve(message, {
      ...baseOptions,
      sendUserMessage,
    });

    expect(resolved.text).toBe('');
    expect(resolved.hasMedia).toBe(false);
  });

  it('image message with id but describeImage returns whitespace only → uses imageEmpty fallback', async () => {
    const message: WhatsAppMessage = {
      id: 'msg-image',
      from: 'user-1',
      type: 'image',
      image: { id: 'img-1' },
    };

    media.describeImage.mockResolvedValue('   ');

    const sendUserMessage = vi.fn();
    const resolved = await pipeline.resolve(message, {
      ...baseOptions,
      sendUserMessage,
    });

    expect(resolved.text).toBe(fallbackMessage('imageEmpty', 'en'));
    expect(resolved.hasMedia).toBe(true);
  });
});
