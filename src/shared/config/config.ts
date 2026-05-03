import { z } from 'zod';
import { ContractRuntimeConfigSchema } from '../../agents/contracts/types.js';
import { asString } from '../utils/stringHelpers.js';

const EnvSchema = z
  .object({
    NODE_ENV: z.string().optional(),
    VERCEL: z.string().optional(),

    // Server
    PORT: z.string().optional(),
    HOST: z.string().optional(),

    // Mongo
    MONGODB_CONNECTION_STRING: z.string().optional(),
    KYTE_DATA_DBNAME: z.string().optional(),
    KYTE_DATA_COLLECTION: z.string().optional(),
    KYTE_THREAD_COLLECTION: z.string().optional(),

    // OpenAI
    OPENAI_API_KEY: z.string().default(''),
    OPENAI_MODEL: z.string().optional(),
    OPENAI_REASONING_EFFORT: z.enum(['none', 'minimal', 'low', 'medium', 'high']).optional(),
    OPENAI_VERBOSITY: z.enum(['low', 'medium', 'high']).optional(),
    OPENAI_RUN_TIMEOUT_MS: z.string().optional(),
    OPENAI_VISION_MODEL: z.string().optional(),
    OPENAI_VISION_DETAIL: z.enum(['low', 'high', 'auto']).optional(),
    OPENAI_AUDIO_TRANSCRIPTION_MODEL: z.string().optional(),

    // WhatsApp
    WHATSAPP_PHONE_NUMBER_ID: z.string().default(''),
    WHATSAPP_ACCESS_TOKEN: z.string().default(''),
    WEBHOOK_VERIFY_TOKEN: z.string().optional(),
    WHATSAPP_ASYNC_AGENT: z.string().optional(),
    WHATSAPP_AGENT_BEARER_TOKEN: z.string().optional(),
    WHATSAPP_GRAPH_API_VERSION: z.string().optional(),
    WHATSAPP_MEDIA_MAX_DIRECT_BYTES: z.string().optional(),
    WHATSAPP_MEDIA_MIN_BYTES: z.string().optional(),
    WHATSAPP_APP_SECRET: z.string().optional(),

    // Workers / URLs
    PUBLIC_BASE_URL: z.string().optional(),
    FILE_INGESTION_WORKER_URL: z.string().optional(),
    CRON_SECRET: z.string().optional(),

    // Agent controls
    AGENT_MAX_TURNS: z.string().optional(),
    PORTFOLIO_MAX_TURNS: z.string().optional(),
    CHECKOUT_MAX_TURNS: z.string().optional(),
    ENGAGEMENT_ACTIVE_WINDOW_HOURS: z.string().optional(),

    LOG_LEVEL: z.string().optional(),
    DEV_TERMINAL_STREAM: z.string().optional(),
    AGENTS_TRACING: z.string().optional(),

    // Langfuse
    LANGFUSE_PUBLIC_KEY: z.string().optional(),
    LANGFUSE_SECRET_KEY: z.string().optional(),
    LANGFUSE_HOST: z.string().optional(),
    LANGFUSE_ENVIRONMENT: z.string().optional(),
    LANGFUSE_SAMPLE_RATE: z.string().optional(),
    LANGFUSE_CAPTURE_MESSAGE_BODIES: z.string().optional(),
    LANGFUSE_PROMPT_LABEL: z.string().optional(),
    LANGFUSE_PROMPT_CACHE_TTL_SECONDS: z.string().optional(),
    LANGFUSE_PROMPT_FETCH_TIMEOUT_MS: z.string().optional(),

    // Conversation API
    CONVERSATION_API_BASE_URL: z.string().optional(),
    CONVERSATION_API_SUBSCRIPTION_KEY: z.string().optional(),
    CONVERSATION_API_TIMEOUT_MS: z.string().optional(),
    CONVERSATION_API_RETRIES: z.string().optional(),
    CONVERSATION_API_MAX_BATCH_MESSAGES: z.string().optional(),
    CONVERSATION_API_WID: z.string().optional(),
    SMART_ASSISTANT_API_URL: z.string().optional(),
    SMART_ASSISTANT_API_KEY: z.string().optional(),
    SMART_ASSISTANT_API_TIMEOUT_MS: z.string().optional(),
    SMART_ASSISTANT_API_RETRIES: z.string().optional(),
    USE_CONVERSATION_API: z.string().optional(),
    USE_MEMORY_API: z.string().optional(),
    USE_PROFILE_API: z.string().optional(),
    PROFILE_API_BASE_URL: z.string().optional(),
    ENABLE_USER_SKILLS: z.string().optional(),

    // Kyte Auth
    KYTE_AUTH_API_URL: z.string().optional(),
    KYTE_SERVER_KEY: z.string().optional(),
    KYTE_ADMIN_EMAIL: z.string().optional(),
    KAI_WHATSAPP_NUMBER: z.string().optional(),
    KYTE_ACCESS_URL: z.string().optional(),
    KYTE_DOWNLOAD_URL: z.string().optional(),

  })
  .passthrough();

const parsed = EnvSchema.parse(process.env);

const env = parsed.NODE_ENV || 'development';
const tracingEnabled = parsed.AGENTS_TRACING === '1';
const langfusePublicKey = (parsed.LANGFUSE_PUBLIC_KEY || '').trim();
const langfuseSecretKey = (parsed.LANGFUSE_SECRET_KEY || '').trim();
const langfuseHost = (parsed.LANGFUSE_HOST || 'https://us.cloud.langfuse.com').trim();
const langfuseEnvironment = (parsed.LANGFUSE_ENVIRONMENT || env).trim();
const parsedSampleRate = parsed.LANGFUSE_SAMPLE_RATE ? Number(parsed.LANGFUSE_SAMPLE_RATE) : undefined;
const langfuseSampleRate = Number.isFinite(parsedSampleRate) ? parsedSampleRate : undefined;
const langfusePromptLabel = (parsed.LANGFUSE_PROMPT_LABEL || 'production').trim();
const rawCaptureBodies = parsed.LANGFUSE_CAPTURE_MESSAGE_BODIES?.trim()?.toLowerCase();
const langfuseCaptureMessageBodies = !rawCaptureBodies || rawCaptureBodies === '1' || rawCaptureBodies === 'true';
const toSafeInt = (value: string | undefined, fallback: number, opts: { min?: number; max?: number } = {}): number => {
  const parsedValue = value !== undefined ? Number(value) : NaN;
  if (!Number.isFinite(parsedValue)) return fallback;
  const intValue = Math.trunc(parsedValue);
  if (opts.min !== undefined && intValue < opts.min) return fallback;
  if (opts.max !== undefined && intValue > opts.max) return fallback;
  return intValue;
};

const langfusePromptCacheSeconds = toSafeInt(parsed.LANGFUSE_PROMPT_CACHE_TTL_SECONDS, 300, { min: 1 });
const langfusePromptCacheMs = langfusePromptCacheSeconds * 1000;
const langfusePromptFetchTimeoutMs = toSafeInt(
  parsed.LANGFUSE_PROMPT_FETCH_TIMEOUT_MS,
  env === 'development' ? 6000 : 2000,
  { min: 500, max: 20000 }
);
const langfuseEnabled = Boolean(langfusePublicKey && langfuseSecretKey);
const contractRuntimeConfig = ContractRuntimeConfigSchema.parse({});

function normalizeConversationApiBaseUrl(value: string | undefined): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return '';

  try {
    const parsedUrl = new URL(trimmed);
    const normalizedPath = parsedUrl.pathname.replace(/\/+$/, '') || '/';

    // In local dev/test we normalize legacy `/kyte-ai` to root to avoid route 404s.
    // In production-like environments keep the configured path unchanged.
    if (normalizedPath === '/' || (normalizedPath === '/kyte-ai' && (env === 'development' || env === 'test'))) {
      return parsedUrl.origin;
    }

    parsedUrl.pathname = normalizedPath;
    parsedUrl.search = '';
    parsedUrl.hash = '';
    return parsedUrl.toString();
  } catch {
    return trimmed;
  }
}

function normalizeKyteAuthApiUrl(value: string | undefined): string {
  const fallback = env === 'development'
    ? 'https://kyte-api-stage.kyte.site/api/auth'
    : 'https://kyte-api.kyte.site/api/auth';
  const trimmed = (value || '').trim();
  if (!trimmed) return fallback;

  try {
    const parsedUrl = new URL(trimmed);
    const normalizedPath = parsedUrl.pathname.replace(/\/+$/, '') || '/';
    parsedUrl.pathname = normalizedPath === '/' ? '/api/auth' : normalizedPath;
    parsedUrl.search = '';
    parsedUrl.hash = '';
    return parsedUrl.toString();
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}

const defaultGraphApiVersion = 'v21.0';
const rawGraphApiVersion = (parsed.WHATSAPP_GRAPH_API_VERSION || defaultGraphApiVersion).trim();
const ensureVPrefix = (version: string): string =>
  version.startsWith('v') ? version : `v${version}`;

const normalizedGraphApiVersion = ensureVPrefix(rawGraphApiVersion);
const whatsappBaseUrl = `https://graph.facebook.com/${normalizedGraphApiVersion}`;
const whatsappMaxDirectBytes = toSafeInt(parsed.WHATSAPP_MEDIA_MAX_DIRECT_BYTES, 10 * 1024 * 1024, {
  min: 1024,
  max: 10 * 1024 * 1024
});
const whatsappMinBytes = toSafeInt(parsed.WHATSAPP_MEDIA_MIN_BYTES, 1024, { min: 1 });
const engagementActiveWindowHours = toSafeInt(parsed.ENGAGEMENT_ACTIVE_WINDOW_HOURS, 24, { min: 1 });

if (!['development', 'test'].includes(env) && tracingEnabled && !langfuseEnabled) {
  throw new Error('Langfuse credentials are required when tracing is enabled outside development.');
}

export const config = {
  env,
  logLevel: (parsed.LOG_LEVEL || '').toUpperCase(),
  vercel: parsed.VERCEL === '1',

  port: toSafeInt(parsed.PORT, 3000, { min: 1 }),
  host: parsed.HOST || '0.0.0.0',

  mongoUri: (() => {
    const url = parsed.MONGODB_CONNECTION_STRING;
    const currentEnv = process.env.NODE_ENV || 'development';
    if (!url && currentEnv !== 'test') {
      throw new Error(
        'MONGODB_CONNECTION_STRING is required. ' +
        'Set it in your .env file or environment variables.'
      );
    }
    return url || 'mongodb://localhost:27017';
  })(),
  dbName: parsed.KYTE_DATA_DBNAME || 'kyte-ai',
  profilesCollection: parsed.KYTE_DATA_COLLECTION || 'UserProfiles',
  threadCollection: parsed.KYTE_THREAD_COLLECTION || 'ConversationThreads',

  openaiApiKey: parsed.OPENAI_API_KEY,
  openai: {
    model: (parsed.OPENAI_MODEL || 'gpt-5-mini').trim(),
    reasoningEffort: parsed.OPENAI_REASONING_EFFORT || 'low',
    verbosity: parsed.OPENAI_VERBOSITY || 'low',
    runTimeoutMs: toSafeInt(parsed.OPENAI_RUN_TIMEOUT_MS, 35000, { min: 1000 }),
    visionModel: (parsed.OPENAI_VISION_MODEL || 'gpt-5-mini').trim(),
    visionDetail: parsed.OPENAI_VISION_DETAIL || 'low',
    audioTranscriptionModel: (parsed.OPENAI_AUDIO_TRANSCRIPTION_MODEL || 'gpt-4o-mini-transcribe').trim(),
  },

  whatsapp: {
    phoneNumberId: parsed.WHATSAPP_PHONE_NUMBER_ID,
    accessToken: parsed.WHATSAPP_ACCESS_TOKEN,
    graphApiVersion: normalizedGraphApiVersion,
    baseUrl: whatsappBaseUrl,
    verifyToken: parsed.WEBHOOK_VERIFY_TOKEN || '',
    asyncAgent: parsed.WHATSAPP_ASYNC_AGENT === '1',
    agentBearerToken: parsed.WHATSAPP_AGENT_BEARER_TOKEN || '',
    appSecret: (parsed.WHATSAPP_APP_SECRET || '').trim(),
    media: {
      maxDirectUploadBytes: whatsappMaxDirectBytes,
      minBytes: whatsappMinBytes,
    }
  },

  urls: {
    publicBaseUrl: parsed.PUBLIC_BASE_URL?.trim() || '',
    fileIngestionWorker: parsed.FILE_INGESTION_WORKER_URL?.trim() || '',
  },

  supabase: {
    url: parsed.SUPABASE_URL ?? '',
    serviceRoleKey: parsed.SUPABASE_SERVICE_ROLE_KEY ?? '',
    anonKey: parsed.SUPABASE_ANON_KEY ?? '',
  },

  cron: {
    secret: asString(parsed.CRON_SECRET) || '',
  },

  agent: {
    maxTurns: {
      // Reduced from 10 to 6 after single-orchestrator migration:
      // - multi-agent handoff turns were removed (previously consumed ~3-4 turns)
      // - fewer turns reduce latency and token spend on long conversations
      // - aligns with the current portfolio run timeout budget (~35s)
      portfolio: toSafeInt(parsed.PORTFOLIO_MAX_TURNS, 6, { min: 1 }),
      checkout: toSafeInt(parsed.CHECKOUT_MAX_TURNS, 6, { min: 1 }),
      default: toSafeInt(parsed.AGENT_MAX_TURNS, 4, { min: 1 }),
    },
    contractRuntime: contractRuntimeConfig,
  },

  devTerminalStream: parsed.DEV_TERMINAL_STREAM === '1',
  tracingEnabled,

  langfuse: {
    enabled: langfuseEnabled && tracingEnabled,
    host: langfuseHost,
    publicKey: langfusePublicKey,
    secretKey: langfuseSecretKey,
    environment: langfuseEnvironment,
    sampleRate: langfuseSampleRate,
    captureMessageBodies: langfuseCaptureMessageBodies,
    promptManagement: {
      enabled: langfuseEnabled,
      label: langfusePromptLabel,
      cacheTtlMs: langfusePromptCacheMs,
      fetchTimeoutMs: langfusePromptFetchTimeoutMs,
    },
  },

  conversationApi: {
    baseUrl: normalizeConversationApiBaseUrl(parsed.CONVERSATION_API_BASE_URL),
    subscriptionKey: (parsed.CONVERSATION_API_SUBSCRIPTION_KEY || '').trim(),
    timeoutMs: toSafeInt(parsed.CONVERSATION_API_TIMEOUT_MS, 25000, { min: 1000 }),
    retries: toSafeInt(parsed.CONVERSATION_API_RETRIES, 2, { min: 0 }),
    maxBatchMessages: toSafeInt(parsed.CONVERSATION_API_MAX_BATCH_MESSAGES, 6, { min: 1 }),
    wid: (parsed.CONVERSATION_API_WID || '').trim(),
  },

  profileApi: {
    baseUrl: (parsed.PROFILE_API_BASE_URL || '').trim(),
  },

  smartAssistantApi: {
    baseUrl: (parsed.SMART_ASSISTANT_API_URL || '').trim(),
    subscriptionKey: (parsed.SMART_ASSISTANT_API_KEY || '').trim(),
    timeoutMs: toSafeInt(
      parsed.SMART_ASSISTANT_API_TIMEOUT_MS,
      toSafeInt(parsed.CONVERSATION_API_TIMEOUT_MS, 25000, { min: 1000 }),
      { min: 1000 }
    ),
    retries: toSafeInt(
      parsed.SMART_ASSISTANT_API_RETRIES,
      toSafeInt(parsed.CONVERSATION_API_RETRIES, 2, { min: 0 }),
      { min: 0 }
    ),
  },

  featureFlags: {
    useConversationApi: parsed.USE_CONVERSATION_API !== '0',
    useMemoryApi: parsed.USE_MEMORY_API === '1',
    useProfileApi: parsed.USE_PROFILE_API !== '0',
    userSkills: parsed.ENABLE_USER_SKILLS === '1',
  },

  engagement: {
    activeWindowHours: engagementActiveWindowHours,
  },

  kyteAuth: {
    apiUrl: normalizeKyteAuthApiUrl(parsed.KYTE_AUTH_API_URL),
    serverKey: (parsed.KYTE_SERVER_KEY || '').trim(),
    adminEmail: (parsed.KYTE_ADMIN_EMAIL || 'kai@kyte.com').trim(),
    whatsappNumber: (parsed.KAI_WHATSAPP_NUMBER || '19894445983').trim(),
    accessUrl: (parsed.KYTE_ACCESS_URL || '').trim(),
    downloadUrl: (parsed.KYTE_DOWNLOAD_URL || '').trim(),
  },
};
