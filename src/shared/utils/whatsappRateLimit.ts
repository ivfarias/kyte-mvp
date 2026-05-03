const DEFAULT_MAX_BACKOFF_MS = 60_000;
export const WHATSAPP_PAIR_LIMIT_WINDOW_MS = 6_000;
export const WHATSAPP_MAX_PAIR_SEND_ATTEMPTS = 3;

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function computePairSpacingDelayMs(lastSentAtMs: number | undefined, nowMs = Date.now()): number {
  if (!lastSentAtMs || lastSentAtMs <= 0) return 0;
  const elapsed = nowMs - lastSentAtMs;
  return elapsed >= WHATSAPP_PAIR_LIMIT_WINDOW_MS ? 0 : WHATSAPP_PAIR_LIMIT_WINDOW_MS - elapsed;
}

export function computePairRetryDelayMs(retryNumber: number): number {
  const attempt = Math.max(1, retryNumber);
  const backoff = Math.pow(4, attempt) * 1000;
  return Math.min(Math.max(WHATSAPP_PAIR_LIMIT_WINDOW_MS, backoff), DEFAULT_MAX_BACKOFF_MS);
}

const PAIR_RATE_LIMIT_CODE = 131056;

export function isPairRateLimitError(error: unknown): boolean {
  if (!error) return false;
  const anyError = error as any;
  if (anyError?.code === PAIR_RATE_LIMIT_CODE) return true;
  if (anyError?.error?.code === PAIR_RATE_LIMIT_CODE) return true;
  if (anyError?.response?.data?.error?.code === PAIR_RATE_LIMIT_CODE) return true;
  const message = typeof anyError?.message === 'string' ? anyError.message : typeof error === 'string' ? error : '';
  return message.includes(`"code":${PAIR_RATE_LIMIT_CODE}`) || message.includes(`code":${PAIR_RATE_LIMIT_CODE}`) || message.includes(`#${PAIR_RATE_LIMIT_CODE}`);
}
