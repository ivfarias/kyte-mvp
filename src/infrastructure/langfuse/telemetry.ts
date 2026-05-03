import { NodeSDK } from '@opentelemetry/sdk-node';
import { LangfuseSpanProcessor } from '@langfuse/otel';
import { config } from '../../shared/config/config.js';
import { asString } from '../../shared/utils/stringHelpers.js';

let sdk: NodeSDK | null = null;
let processor: LangfuseSpanProcessor | null = null;

function setEnvIfDefined(key: string, value: string | undefined | null) {
  const normalized = asString(value);
  if (normalized) {
    process.env[key] = normalized;
  }
}

function applyLangfuseEnv() {
  setEnvIfDefined('LANGFUSE_PUBLIC_KEY', config.langfuse.publicKey);
  setEnvIfDefined('LANGFUSE_SECRET_KEY', config.langfuse.secretKey);
  setEnvIfDefined('LANGFUSE_HOST', config.langfuse.host);
  setEnvIfDefined('LANGFUSE_TRACING_ENVIRONMENT', config.langfuse.environment);
  if (typeof config.langfuse.sampleRate === 'number') {
    process.env.LANGFUSE_SAMPLE_RATE = String(config.langfuse.sampleRate);
  }
}

export function startLangfuseTelemetry() {
  if (sdk || !config.langfuse.enabled) {
    return sdk;
  }

  applyLangfuseEnv();

  processor = new LangfuseSpanProcessor({
    publicKey: config.langfuse.publicKey,
    secretKey: config.langfuse.secretKey,
    baseUrl: config.langfuse.host,
    environment: config.langfuse.environment,
  });

  sdk = new NodeSDK({
    spanProcessors: [processor],
  });

  try {
    sdk.start();
  } catch {
    // Swallow startup issues to keep runtime resilient.
  }
  return sdk;
}

export async function flushLangfuseTelemetry() {
  await processor?.forceFlush().catch(() => undefined);
}

export async function shutdownLangfuseTelemetry() {
  const current = sdk;
  const currentProcessor = processor;
  sdk = null;
  processor = null;
  await Promise.allSettled([
    current?.shutdown(),
    currentProcessor?.shutdown?.(),
  ]);
}
