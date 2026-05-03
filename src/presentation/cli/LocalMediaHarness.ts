import fs from "fs/promises";
import path from "path";
import OpenAI, { toFile } from "openai";
import { MediaProcessingService } from "../../infrastructure/persistence/services/MediaProcessingService.js";
import { extractResponseText } from "../../shared/utils/openaiResponse.js";
import {
  DEFAULT_OPENAI_AUDIO_TRANSCRIPTION_MODEL,
  DEFAULT_OPENAI_VISION_DETAIL,
  DEFAULT_OPENAI_VISION_MODEL,
  DEFAULT_OPENAI_TEXT_MODEL,
  buildDefaultOpenAIResponsesSettings,
} from "../../shared/constants/agent.js";

export type HarnessMode = "vision" | "whisper" | "document";
export interface LocalMediaOptions {
  mode?: HarnessMode | "auto";
  prompt?: string;
}

export interface LocalMediaResult {
  mode: HarnessMode;
  text: string;
  promptUsed: string;
  meta: {
    mimeType: string;
    size: number;
    filename: string;
  };
}

const DEFAULT_PROMPTS: Record<HarnessMode, string> = {
  vision: "Descreva brevemente a imagem.",
  whisper: "Transcreva este áudio para texto.",
  document: "Resuma o documento destacando os pontos principais.",
};

const EXTENSION_TO_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  heic: "image/heic",
  heif: "image/heif",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/m4a",
  mp4: "video/mp4",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  aac: "audio/aac",
  flac: "audio/flac",
  txt: "text/plain",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  json: "application/json",
  pdf: "application/pdf",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

const LOCAL_FILE_SIZE_LIMIT = 10 * 1024 * 1024;

export class LocalMediaHarness {
  private readonly detector: MediaProcessingService;

  constructor(private readonly openai: OpenAI) {
    this.detector = new MediaProcessingService(
      { phoneNumberId: "", accessToken: "" },
      openai
    );
  }

  public async process(
    filePath: string,
    options: LocalMediaOptions = {}
  ): Promise<LocalMediaResult> {
    const resolved = path.resolve(filePath);
    const buffer = await fs.readFile(resolved);
    if (buffer.length === 0) throw new Error("File is empty.");
    if (buffer.length > LOCAL_FILE_SIZE_LIMIT)
      throw new Error("File exceeds 10 MB limit.");

    const extension = path.extname(resolved).replace(".", "").toLowerCase();
    const mimeType = EXTENSION_TO_MIME[extension] || "application/octet-stream";

    const requestedMode =
      options.mode && options.mode !== "auto" ? options.mode : undefined;
    const handler =
      requestedMode ?? this.detector.determineFileHandler(mimeType, path.basename(resolved));
    if (handler === "unsupported")
      throw new Error("Unsupported media type for local processing.");

    const prompt = (options.prompt ?? DEFAULT_PROMPTS[handler]).trim();

    let text = "";
    switch (handler) {
      case "vision":
        text = await this.describeImage(buffer, mimeType, prompt);
        break;
      case "whisper":
        text = await this.transcribeAudio(buffer, extension || "ogg", mimeType);
        break;
      default:
        text = await this.summarizeDocument(
          buffer,
          mimeType,
          prompt,
          path.basename(resolved)
        );
        break;
    }

    return {
      mode: handler,
      text: text.trim(),
      promptUsed: prompt,
      meta: {
        mimeType,
        size: buffer.length,
        filename: path.basename(resolved),
      },
    };
  }

  private async describeImage(
    buffer: Buffer,
    mimeType: string,
    prompt: string
  ): Promise<string> {
    const base64 = buffer.toString("base64");
    const resp = await this.openai.responses.create({
      model: DEFAULT_OPENAI_VISION_MODEL,
      ...buildDefaultOpenAIResponsesSettings(DEFAULT_OPENAI_VISION_MODEL),
      input: [
        {
          role: "user",
          content: [
            { type: "input_text", text: prompt },
            {
              type: "input_image",
              image_url: `data:${mimeType};base64,${base64}`,
              detail: DEFAULT_OPENAI_VISION_DETAIL,
            },
          ],
        },
      ],
    });
    return extractResponseText(resp);
  }

  private async transcribeAudio(
    buffer: Buffer,
    extension: string,
    mimeType: string
  ): Promise<string> {
    const file = await toFile(buffer, `audio.${extension || "ogg"}`, {
      type: mimeType,
    });
    const resp = await this.openai.audio.transcriptions.create({
      file,
      model: DEFAULT_OPENAI_AUDIO_TRANSCRIPTION_MODEL,
      response_format: "text",
    });
    return (resp as { text?: string })?.text?.trim?.() ?? "";
  }

  private async summarizeDocument(
    buffer: Buffer,
    mimeType: string,
    prompt: string,
    filename: string
  ): Promise<string> {
    const safeName = filename || `document.${this.extensionFromMime(mimeType)}`;
    const file = await toFile(buffer, safeName, { type: mimeType });
    const uploaded = await this.openai.files.create({
      file,
      purpose: "assistants",
    });
    const response = await this.openai.responses.create({
      model: DEFAULT_OPENAI_TEXT_MODEL,
      ...buildDefaultOpenAIResponsesSettings(),
      input: [
        {
          role: "user",
          content: [
            { type: "input_text", text: prompt },
            { type: "input_file", file_id: uploaded.id },
          ],
        },
      ],
    });
    return extractResponseText(response);
  }

  private extensionFromMime(mimeType: string): string {
    const entry = Object.entries(EXTENSION_TO_MIME).find(
      ([, value]) => value === mimeType
    );
    return entry ? entry[0] : "bin";
  }
}