import { tool, UserError, type RunContext } from '@openai/agents';
import { z } from 'zod';

import { getToolCtx, requireUserId, type AppRunContext } from '../../shared/types/AppRunContext.js';
import { PARSED_FILE_TTL_MS } from '../../shared/constants/cache.js';
import { config } from '../../shared/config/config.js';
import { HttpClient } from '../../infrastructure/external/clients/http/HttpClient.js';
import { isHttpStatus } from '../../infrastructure/external/clients/http/errorStatus.js';
import { endObservation, startSpanObservation } from '../../infrastructure/langfuse/observability.js';

const Params = z
  .object({
    mode: z.literal('latest_upload').default('latest_upload'),
    sheet: z.union([z.string(), z.number()]).nullable().default(null),
    delimiter: z.string().nullable().default(null),
    maxBytes: z.number().nullable().default(null),
  })
  .strict();

type ParamsType = z.infer<typeof Params>;

type ParsedResult<T = unknown> = {
  source: 'latest_upload';
  metadata: Record<string, unknown>;
  parsed: T;
};

const LatestUploadResponseSchema = z.object({
  source: z.literal('latest_upload'),
  metadata: z.record(z.string(), z.unknown()).optional(),
  parsed: z.unknown(),
});

type LatestUploadResponse = z.infer<typeof LatestUploadResponseSchema>;

const LATEST_UPLOAD_TIMEOUT_MS = 8000;
const fileIngestionHttpClient = new HttpClient(config.urls.fileIngestionWorker, LATEST_UPLOAD_TIMEOUT_MS, 0);

async function fetchLatestUpload(userId: string, ctx: AppRunContext): Promise<ParsedResult> {
  const cache = ctx?.cache;
  const key = `parsed-file:${userId}`;
  const cached = cache?.get?.(key);

  if (cached !== undefined) {
    return {
      source: 'latest_upload',
      metadata: {
        origin: 'whatsapp_upload',
        cacheKey: key,
        cacheHit: true,
      },
      parsed: cached,
    };
  }

  const fetched = await fetchLatestUploadFromWorker(userId).catch((error) => {
    if (error instanceof UserError) throw error;
    throw new UserError('No parsed file available for this user.');
  });

  try {
    cache?.set?.(key, fetched.parsed, PARSED_FILE_TTL_MS);
  } catch {
    // intentionally swallowed — cache write failure is non-blocking
  }

  return {
    source: fetched.source,
    metadata: {
      ...(fetched.metadata ?? {}),
      cacheKey: fetched.metadata?.cacheKey ?? key,
      origin: fetched.metadata?.origin ?? 'whatsapp_upload',
      cacheHit: false,
    },
    parsed: fetched.parsed,
  };
}

async function fetchLatestUploadFromWorker(userId: string): Promise<LatestUploadResponse> {
  const headers: Record<string, string> = {};
  if (config.whatsapp.agentBearerToken) {
    headers.Authorization = `Bearer ${config.whatsapp.agentBearerToken}`;
  }

  let json: unknown;
  try {
    json = await fileIngestionHttpClient.request({
      method: 'GET',
      path: '/user-files/latest',
      query: { userId },
      headers,
      timeoutMs: LATEST_UPLOAD_TIMEOUT_MS,
      retries: 0,
      responseType: 'json',
      noRetryStatuses: [404],
    });
  } catch (error) {
    if (isHttpStatus(error, 404)) {
      throw new UserError('No parsed file available for this user.');
    }
    throw error;
  }

  const parsed = LatestUploadResponseSchema.safeParse(json);

  if (!parsed.success) {
    throw new Error('Invalid response from file ingestion worker');
  }

  const { source, metadata, parsed: parsedData } = parsed.data;
  return { source, metadata: metadata ?? {}, parsed: parsedData };
}

export const ingestUserFileTool = tool({
  name: 'ingest_user_file',
  description:
    'Retrieve structured data from the most recent WhatsApp file upload. Returns normalized JSON with metadata.',
  parameters: Params,
  async execute(rawParams: ParamsType, runContext: RunContext<AppRunContext> | undefined) {
    const params = Params.parse(rawParams);
    const ctx = getToolCtx(runContext);
    const userId = requireUserId(ctx);

    const trace = startSpanObservation('tool.ingest_user_file', {
      metadata: {
        mode: params.mode,
        userId,
      },
    });

    try {
      const result = await fetchLatestUpload(userId, ctx);

      endObservation(trace, {
        metadata: {
          status: 'success',
          mode: params.mode,
        },
      });

      return result;
    } catch (error) {
      endObservation(trace, {
        metadata: { status: 'error', mode: params.mode },
        output: { error: error instanceof Error ? error.message : String(error) },
      });
      throw error;
    }
  },
});
