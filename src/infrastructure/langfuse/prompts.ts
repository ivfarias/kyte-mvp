import { Langfuse } from 'langfuse';
import type { LangfusePromptClient, TextPromptClient } from 'langfuse';
import { config } from '../../shared/config/config.js';
import { createLogger } from '../../shared/utils/logging.js';

const logger = createLogger('LangfusePrompts');
const LANGFUSE_FAILURE_COOLDOWN_MS = 60_000;

type PromptFallback = string | (() => string);

interface PromptResolutionOptions {
  name: string;
  label?: string;
  version?: number;
  variables?: Record<string, unknown>;
  fallback: PromptFallback;
  cacheTtlMs?: number;
}

let client: Langfuse | null = null;
let promptClientUnavailableLogged = false;
let promptFetchDisabledUntilMs = 0;
let promptFetchDisabledLogAtMs = 0;

function isCircuitOpen(nowMs = Date.now()): boolean {
  return promptFetchDisabledUntilMs > nowMs;
}

function shouldTripCircuit(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const normalized = message.toLowerCase();
  return (
    normalized.includes('timeout') ||
    normalized.includes('network') ||
    normalized.includes('fetch') ||
    normalized.includes('econnreset') ||
    normalized.includes('enotfound') ||
    normalized.includes('eai_again') ||
    normalized.includes('socket') ||
    normalized.includes('aborted')
  );
}

function tripCircuit(error: unknown): void {
  if (!shouldTripCircuit(error)) return;
  const now = Date.now();
  promptFetchDisabledUntilMs = now + LANGFUSE_FAILURE_COOLDOWN_MS;
  client = null;

  if (now - promptFetchDisabledLogAtMs > 10_000) {
    promptFetchDisabledLogAtMs = now;
    logger.warn('Langfuse prompt fetch temporarily disabled after failures; using fallback prompts.', {
      cooldownMs: LANGFUSE_FAILURE_COOLDOWN_MS,
      disabledUntil: new Date(promptFetchDisabledUntilMs).toISOString(),
      reason: error instanceof Error ? error.message : String(error),
    });
  }
}

function resolveFallback(fallback: PromptFallback): string {
  return typeof fallback === 'function' ? fallback() : fallback;
}

function ensureClient(): Langfuse | null {
  if (!config.langfuse.promptManagement.enabled) {
    if (!promptClientUnavailableLogged) {
      logger.debug('Langfuse prompt management disabled via configuration.');
      promptClientUnavailableLogged = true;
    }
    return null;
  }

  if (client) return client;

  try {
    client = new Langfuse({
      publicKey: config.langfuse.publicKey,
      secretKey: config.langfuse.secretKey,
      baseUrl: config.langfuse.host,
      environment: config.langfuse.environment,
      enabled: config.langfuse.promptManagement.enabled,
    });
    return client;
  } catch (error) {
    logger.error('Failed to initialise Langfuse prompt client; falling back to static prompts.', undefined, {
      error: error instanceof Error ? error.message : String(error)
    });
    promptClientUnavailableLogged = true;
    return null;
  }
}

function toSeconds(valueMs?: number): number | undefined {
  if (valueMs === undefined) return undefined;
  if (valueMs <= 0) return 0;
  return Math.round(valueMs / 1000);
}

function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce((acc: unknown, key) => {
    if (acc === null || acc === undefined) return undefined;
    if (typeof acc !== 'object') return undefined;
    return (acc as Record<string, unknown>)[key];
  }, obj);
}

function detectMissingVariables(prompt: TextPromptClient, variables: Record<string, unknown>): string[] {
  const matches = prompt.prompt.match(/{{\s*([a-zA-Z0-9_.]+)\s*}}/g);
  if (!matches) return [];

  const seen = new Set<string>();
  const missing: string[] = [];
  for (const match of matches) {
    const key = match.replace(/{{|}}|\s/g, '');
    if (!key || seen.has(key)) continue;
    seen.add(key);

    if (getNestedValue(variables, key) == null) {
      missing.push(key);
    }
  }

  return missing;
}

function isTextPrompt(prompt: LangfusePromptClient): prompt is TextPromptClient {
  return prompt.type === 'text';
}

function stringifyVariables(source: Record<string, unknown>): Record<string, string> {
  const result: Record<string, string> = {};

  for (const [key, value] of Object.entries(source)) {
    if (value == null) continue;

    if (typeof value === 'string') {
      result[key] = value;
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      result[key] = String(value);
    } else {
      try {
        result[key] = JSON.stringify(value);
      } catch {
        result[key] = String(value);
      }
    }
  }

  return result;
}

async function loadPrompt(options: PromptResolutionOptions): Promise<LangfusePromptClient | null> {
  const clientInstance = ensureClient();
  if (!clientInstance) return null;

  const label = options.version !== undefined ? undefined : (options.label ?? config.langfuse.promptManagement.label);
  const cacheTtlSeconds = toSeconds(options.cacheTtlMs ?? config.langfuse.promptManagement.cacheTtlMs);
  const fetchTimeoutMs = config.langfuse.promptManagement.fetchTimeoutMs;

  return clientInstance.getPrompt(options.name, options.version, {
    label,
    type: 'text',
    cacheTtlSeconds,
    fetchTimeoutMs,
    maxRetries: 0,
  });
}

export interface ResolvedLangfusePrompt {
  text: string;
  source: 'langfuse_prompt' | 'local_shell';
}

export async function resolveLangfuseTextPrompt(options: PromptResolutionOptions): Promise<ResolvedLangfusePrompt> {
  const fallback = options.fallback;
  const context = {
    prompt: options.name,
    version: options.version,
    label: options.label ?? config.langfuse.promptManagement.label,
  };
  if (isCircuitOpen()) {
    return { text: resolveFallback(fallback), source: 'local_shell' };
  }

  if (!config.langfuse.promptManagement.enabled) {
    return { text: resolveFallback(fallback), source: 'local_shell' };
  }

  try {
    const prompt = await loadPrompt(options);
    if (!prompt) {
      return { text: resolveFallback(fallback), source: 'local_shell' };
    }

    if (!isTextPrompt(prompt)) {
      logger.warn('Requested Langfuse prompt is not a text prompt; using fallback.', {
        ...context,
        type: prompt.type
      });
      return { text: resolveFallback(fallback), source: 'local_shell' };
    }

    const rawVariables = options.variables ?? {};

    const missing = detectMissingVariables(prompt, rawVariables);
    if (missing.length > 0) {
      logger.warn('Langfuse prompt missing variables; falling back.', {
        ...context,
        missing,
      });
      return { text: resolveFallback(fallback), source: 'local_shell' };
    }

    const preparedVariables = stringifyVariables(rawVariables);
    return { text: prompt.compile(preparedVariables), source: 'langfuse_prompt' };
  } catch (error) {
    tripCircuit(error);
    logger.warn('Failed to fetch Langfuse prompt; using fallback.', {
      ...context,
      error: error instanceof Error ? error.message : String(error)
    });
    return { text: resolveFallback(fallback), source: 'local_shell' };
  }
}
