import OpenAI, { toFile } from 'openai';
import { createLogger } from "../../../shared/utils/logging.js";
import { extractResponseText } from '../../../shared/utils/openaiResponse.js';
import { config } from '../../../shared/config/config.js';
import {
  DEFAULT_OPENAI_AUDIO_TRANSCRIPTION_MODEL,
  DEFAULT_OPENAI_VISION_DETAIL,
  DEFAULT_OPENAI_VISION_MODEL,
  buildDefaultOpenAIResponsesSettings,
} from '../../../shared/constants/agent.js';
import { HttpClient } from '../../external/clients/http/HttpClient.js';

export type MediaHandler = 'vision' | 'whisper' | 'unsupported';

export interface WhatsAppApiConfig {
  phoneNumberId: string;
  accessToken: string;
}

interface DownloadedMedia {
  buffer: Buffer;
  mimeType: string;
  sha256?: string;
}

export class MediaProcessingService {
  private config: WhatsAppApiConfig;
  private openai: OpenAI;
  private static MAX_FILE_SIZE = 10 * 1024 * 1024;
  private logger = createLogger('MediaProcessingService');
  private graphApiClient: HttpClient;

  constructor(apiConfig: WhatsAppApiConfig, openai: OpenAI) {
    this.config = apiConfig;
    this.openai = openai;
    this.graphApiClient = new HttpClient(config.whatsapp.baseUrl);
  }

  private logMediaOperation(operation: string, mediaId: string, data?: Record<string, unknown>): void {
    const logData = { mediaId, ...data };
    this.logger.info(`${operation}`, logData);
  }

  private handleMediaProcessingError(operation: string, mediaId: string, error: unknown): string {
    this.logger.error(`${operation} failed for media`, error instanceof Error ? error : undefined, {
      operation,
      mediaId
    });
    return '';
  }

  public determineFileHandler(mimeType?: string, filename?: string): MediaHandler {
    const mime = mimeType?.toLowerCase() || '';
    const extension = filename?.split('.').pop()?.toLowerCase() || '';

    if (mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp'].includes(extension)) {
      return 'vision';
    }
    if (mime.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'ogg', 'aac'].includes(extension)) {
      return 'whisper';
    }

    return 'unsupported';
  }

  private async getMediaMetadata(mediaId: string, fields = 'url,mime_type'): Promise<Record<string, unknown>> {
    const query: Record<string, string> = { fields };
    if (this.config.phoneNumberId) query.phone_number_id = this.config.phoneNumberId;

    const data = await this.graphApiClient.request<Record<string, unknown>>({
      path: `/${mediaId}`,
      query,
      headers: { Authorization: `Bearer ${this.config.accessToken}` },
      timeoutMs: 10000,
    });
    return data;
  }

  private async downloadMediaWithMetadata(mediaId: string): Promise<DownloadedMedia> {
    this.logMediaOperation('Downloading media', mediaId);
    try {
      const meta = await this.getMediaMetadata(mediaId);
      this.logMediaOperation('Media metadata retrieved', mediaId, {
        hasUrl: !!meta.url,
        mimeType: meta.mime_type,
        sha256: meta.sha256
      });
      const url = meta.url as string;
      if (!url) throw new Error('No download URL found in media metadata');
      
      const dynamicClient = new HttpClient(url);
      const ab = await dynamicClient.request<ArrayBuffer>({
        path: '',
        responseType: 'arraybuffer',
        headers: { Authorization: `Bearer ${this.config.accessToken}` },
        timeoutMs: 10000,
      });

      this.logMediaOperation('Media downloaded successfully', mediaId, {
        size: ab.byteLength,
      });
      return {
        buffer: Buffer.from(ab),
        mimeType: typeof meta.mime_type === 'string' ? meta.mime_type : '',
        sha256: typeof meta.sha256 === 'string' ? meta.sha256 : undefined,
      };
    } catch (err) {
      this.logger.error('Media download failed', err instanceof Error ? err : undefined, { mediaId });
      throw err;
    }
  }

  public async downloadMedia(mediaId: string): Promise<Buffer> {
    return (await this.downloadMediaWithMetadata(mediaId)).buffer;
  }

  public async transcribeAudio(mediaId: string): Promise<string> {
    this.logMediaOperation('Starting audio transcription', mediaId);
    try {
      const downloaded = await this.downloadMediaWithMetadata(mediaId);
      if (downloaded.buffer.length > MediaProcessingService.MAX_FILE_SIZE) {
        return this.handleMediaProcessingError('audio transcription', mediaId, new Error('File too large'));
      }
      const mimeType = (downloaded.mimeType || '').toLowerCase();
      const mimeToExt: Record<string, string> = {
        'audio/ogg': 'ogg',
        'audio/opus': 'ogg', // WhatsApp voice notes are OGG/Opus
        'audio/mpeg': 'mp3',
        'audio/mp3': 'mp3',
        'audio/wav': 'wav',
        'audio/x-wav': 'wav',
        'audio/webm': 'webm',
        'audio/flac': 'flac',
        'audio/mp4': 'm4a',
        'audio/mpga': 'mpga',
        'video/mp4': 'mp4', // some clients send short audios as mp4 containers
      };
      const ext = mimeToExt[mimeType] || 'ogg';
      this.logMediaOperation('Audio buffer ready for Whisper', mediaId, { size: downloaded.buffer.length, mimeType, ext });
      const file = await toFile(downloaded.buffer, `audio.${ext}`, mimeType ? { type: mimeType as any } : undefined);
      const resp = await this.openai.audio.transcriptions.create({
        file,
        model: DEFAULT_OPENAI_AUDIO_TRANSCRIPTION_MODEL,
        response_format: 'text',
      });
      const transcript = (resp as any).text || (typeof resp === 'string' ? resp : '');
      this.logger.info('Audio transcription complete', {
        length: transcript.length,
        mediaId,
        model: DEFAULT_OPENAI_AUDIO_TRANSCRIPTION_MODEL,
      });
      return transcript;
    } catch (err) {
      return this.handleMediaProcessingError('audio transcription', mediaId, err);
    }
  }

  public async describeImage(mediaId: string): Promise<string> {
    this.logMediaOperation('Starting image description', mediaId);
    try {
      const downloaded = await this.downloadMediaWithMetadata(mediaId);
      const mimeType = downloaded.mimeType || 'image/jpeg';
      const base64 = downloaded.buffer.toString('base64');
      this.logMediaOperation('Image downloaded and converted to base64', mediaId, {
        mimeType,
        bufferSize: downloaded.buffer.length,
        base64Length: base64.length
      });
      const resp = await this.openai.responses.create({
        model: DEFAULT_OPENAI_VISION_MODEL,
        ...buildDefaultOpenAIResponsesSettings(DEFAULT_OPENAI_VISION_MODEL),
        input: [
          {
            role: 'user',
            content: [
              { type: 'input_text', text: 'Descreva brevemente a imagem.' },
              {
                type: 'input_image',
                image_url: `data:${mimeType};base64,${base64}`,
                detail: DEFAULT_OPENAI_VISION_DETAIL,
              },
            ],
          },
        ],
      });
      const description = extractResponseText(resp);
      this.logger.info('Image description complete', {
        length: description.length,
        mediaId,
        model: DEFAULT_OPENAI_VISION_MODEL,
        detail: DEFAULT_OPENAI_VISION_DETAIL,
      });
      return description;
    } catch (err) {
      return this.handleMediaProcessingError('image description', mediaId, err);
    }
  }

}
