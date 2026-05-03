import { createLogger } from "../../../../shared/utils/logging.js";
import { config } from '../../../../shared/config/config.js';

const httpLogger = createLogger('HttpClient');

const SLOW_REQUEST_THRESHOLD_RATIO = 0.75;
const RETRY_BASE_DELAY_MS = 200;
const isTestEnv = () => process.env.NODE_ENV === 'test';

export interface HttpRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path?: string;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string | undefined>;
  timeoutMs?: number;
  retries?: number;
  responseType?: 'json' | 'text' | 'arraybuffer';
  silentStatuses?: number[];
  noRetryStatuses?: number[];
}

type HttpErrorWithMetadata = Error & {
  status?: number;
  statusCode?: number;
  responseBody?: unknown;
  responseText?: string;
};

type AttemptFailureClassification = {
  isAbort: boolean;
  timedOut: boolean;
  isSilent: boolean;
  shouldNotRetry: boolean;
};

type PreparedRequest = {
  method: string;
  url: string;
  timeoutMs: number;
  retries: number;
  headers: Record<string, string>;
  body: BodyInit | undefined;
  shouldLog: boolean;
  requestLogData: {
    method: string;
    url: string;
    headers: Record<string, string>;
    body?: unknown;
    rawBody?: unknown;
    timeoutMs: number;
    retries: number;
  };
  opts: HttpRequestOptions;
};

export class HttpClient {
  private readonly baseUrl: string;
  private readonly defaultTimeout: number;
  private readonly defaultRetries: number;

  constructor(baseUrl?: string, timeoutMs?: number, retries?: number) {
    const resolvedBase = (baseUrl ?? config.conversationApi.baseUrl)?.trim() ?? '';
    this.baseUrl = resolvedBase;
    this.defaultTimeout = timeoutMs ?? config.conversationApi.timeoutMs;
    this.defaultRetries = retries ?? config.conversationApi.retries;
  }

  private static isAbsoluteUrl(path: string): boolean {
    return /^[a-z][a-z0-9+.-]*:/.test(path);
  }

  private appendQuery(url: URL, query: HttpRequestOptions['query']): void {
    if (!query) return;
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined) continue;
      url.searchParams.set(k, String(v));
    }
  }

  private joinPathSegments(basePath: string, relativePath: string): string {
    const trimmedBase = basePath.replace(/\/+$/, '');
    const trimmedRelative = relativePath.replace(/^\/+/, '');
    if (!trimmedRelative) {
      return trimmedBase || '/';
    }
    const merged = [trimmedBase, trimmedRelative].filter(Boolean).join('/');
    return merged.startsWith('/') ? merged : `/${merged}`;
  }

  private buildUrl(path: string | undefined, query?: HttpRequestOptions['query']): string {
    if (path && HttpClient.isAbsoluteUrl(path)) {
      const absolute = new URL(path);
      this.appendQuery(absolute, query);
      return absolute.toString();
    }

    if (!this.baseUrl) {
      throw new TypeError('HttpClient baseUrl is not configured for relative requests');
    }

    const target = new URL(this.baseUrl);
    const effectivePath = path?.replace(/^\/+/, '') ?? '';

    if (effectivePath) {
      target.pathname = this.joinPathSegments(target.pathname, effectivePath);
      target.search = '';
    }

    this.appendQuery(target, query);
    return target.toString();
  }

  private buildHeaders(
    opts: HttpRequestOptions,
    isFormData: boolean,
    isUrlEncoded: boolean
  ): Record<string, string> {
    return {
      ...(!isFormData && !isUrlEncoded && { 'Content-Type': 'application/json' }),
      ...(config.conversationApi.subscriptionKey && {
        'Ocp-Apim-Subscription-Key': config.conversationApi.subscriptionKey
      }),
      ...(opts.headers || {}),
    };
  }

  private serializeBody(
    opts: HttpRequestOptions,
    isFormData: boolean,
    isUrlEncoded: boolean
  ): BodyInit | undefined {
    if (isFormData) return opts.body as FormData;
    if (isUrlEncoded) return opts.body as string;
    if (opts.body !== undefined) return JSON.stringify(opts.body);
    return undefined;
  }

  private async throwForHttpError(
    res: Response,
    opts: HttpRequestOptions,
    url: string,
    method: string,
    elapsedMs: number
  ): Promise<never> {
    const text = await res.text().catch(() => '');
    let responseBody: unknown = text;
    if (text) {
      try {
        responseBody = JSON.parse(text);
      } catch {
        responseBody = text;
      }
    }

    const err = new Error(`HTTP ${res.status} ${res.statusText}: ${text}`) as HttpErrorWithMetadata;
    err.status = res.status;
    err.statusCode = res.status;
    err.responseBody = responseBody;
    err.responseText = text;
    const silentStatuses = opts.silentStatuses ?? [];
    const isSilentStatus = silentStatuses.includes(res.status);

    if (!isSilentStatus && !isTestEnv()) {
      httpLogger.error('HTTP error response', undefined, {
        url,
        method,
        status: res.status,
        statusText: res.statusText,
        responseBody: text,
        elapsedMs
      });
    }

    throw err;
  }

  private async parseResponse<T>(
    res: Response,
    responseType: HttpRequestOptions['responseType']
  ): Promise<T> {
    if (responseType === 'arraybuffer') {
      return (await res.arrayBuffer()) as T;
    }
    if (responseType === 'text') {
      return (await res.text()) as T;
    }

    const contentType = res.headers.get('content-type') || '';
    if (responseType === 'json' || contentType.includes('application/json')) {
      return (await res.json()) as T;
    }
    return (await res.text()) as unknown as T;
  }

  private toNumericStatus(error: unknown): number | null {
    const candidate = Number((error as { status?: unknown })?.status);
    return Number.isFinite(candidate) ? candidate : null;
  }

  private isAbortLikeError(error: unknown, signal: AbortSignal | undefined): boolean {
    const name = (error as { name?: unknown })?.name;
    return name === 'AbortError' || name === 'TimeoutError' || signal?.aborted === true;
  }

  private isTimedOutError(error: unknown, signal: AbortSignal | undefined): boolean {
    const name = (error as { name?: unknown })?.name;
    return name === 'TimeoutError' || (signal?.aborted === true && signal?.reason?.name === 'TimeoutError');
  }

  private statusMatches(status: number | null, statuses: number[] | undefined): boolean {
    return status !== null && (statuses ?? []).includes(status);
  }

  private classifyAttemptFailure(
    error: unknown,
    signal: AbortSignal | undefined,
    opts: HttpRequestOptions
  ): AttemptFailureClassification {
    const status = this.toNumericStatus(error);
    return {
      isAbort: this.isAbortLikeError(error, signal),
      timedOut: this.isTimedOutError(error, signal),
      isSilent: this.statusMatches(status, opts.silentStatuses),
      shouldNotRetry: this.statusMatches(status, opts.noRetryStatuses),
    };
  }

  private async executeAttempt<T>(input: {
    url: string;
    method: string;
    headers: Record<string, string>;
    body: BodyInit | undefined;
    signal: AbortSignal | undefined;
    opts: HttpRequestOptions;
    timeoutMs: number;
    attempt: number;
    shouldLog: boolean;
  }): Promise<T> {
    const startedAt = Date.now();
    const res = await fetch(input.url, {
      method: input.method,
      headers: input.headers,
      body: input.body,
      signal: input.signal,
    });
    const elapsedMs = Date.now() - startedAt;

    if (elapsedMs > input.timeoutMs * SLOW_REQUEST_THRESHOLD_RATIO) {
      httpLogger.info('HTTP request completed slowly', {
        url: input.url,
        method: input.method,
        attempt: input.attempt,
        elapsedMs,
        timeoutMs: input.timeoutMs,
      });
    }

    if (!res.ok) {
      await this.throwForHttpError(res, input.opts, input.url, input.method, elapsedMs);
    }

    const responseData = await this.parseResponse<T>(res, input.opts.responseType);
    if (input.shouldLog) {
      httpLogger.debug('HTTP request succeeded', {
        url: input.url,
        method: input.method,
        status: res.status,
        elapsedMs,
        responsePreview: input.opts.responseType === 'arraybuffer' ? '<binary>' : this.getResponsePreview(responseData),
      });
    }
    return responseData;
  }

  private logAttemptFailure(input: {
    failure: AttemptFailureClassification;
    url: string;
    method: string;
    attempt: number;
    elapsedMs: number;
    timeoutMs: number;
    error: unknown;
  }): void {
    if (input.failure.isSilent || isTestEnv()) return;
    httpLogger.warn('HTTP request failed', {
      url: input.url,
      method: input.method,
      attempt: input.attempt,
      abort: input.failure.isAbort,
      timedOut: input.failure.timedOut,
      elapsedMs: input.elapsedMs,
      timeoutMs: input.timeoutMs,
      err: String(input.error),
    });
  }

  private buildRequestBodyPreview(
    body: unknown,
    isFormData: boolean,
    isUrlEncoded: boolean
  ): { body?: unknown; rawBody?: unknown } {
    if (isFormData) return { body: '<FormData>' };
    if (isUrlEncoded) return { body, rawBody: body };
    if (body === undefined) return {};
    return { body: this.sanitizeBody(body) };
  }

  private prepareRequest(opts: HttpRequestOptions): PreparedRequest {
    const method = opts.method ?? 'GET';
    const url = this.buildUrl(opts.path, opts.query);
    const timeoutMs = opts.timeoutMs ?? this.defaultTimeout;
    const retries = opts.retries ?? this.defaultRetries;
    const isFormData = opts.body instanceof FormData;
    const isUrlEncoded = typeof opts.body === 'string' && opts.headers?.['Content-Type'] === 'application/x-www-form-urlencoded';
    const headers = this.buildHeaders(opts, isFormData, isUrlEncoded);
    const body = this.serializeBody(opts, isFormData, isUrlEncoded);
    const shouldLog = !url.includes('/add-conversation-message');
    const requestLogData = {
      method,
      url,
      headers: this.sanitizeHeaders(headers),
      ...this.buildRequestBodyPreview(opts.body, isFormData, isUrlEncoded),
      timeoutMs,
      retries,
    };
    return { method, url, timeoutMs, retries, headers, body, shouldLog, requestLogData, opts };
  }

  private logFinalFailure(input: {
    error: unknown;
    isSilent: boolean;
    url: string;
    method: string;
    attempts: number;
    timeoutMs: number;
  }): void {
    if (input.isSilent || isTestEnv()) return;
    httpLogger.error('HTTP request failed after retries', input.error instanceof Error ? input.error : undefined, {
      url: input.url,
      method: input.method,
      attempts: input.attempts,
      timeoutMs: input.timeoutMs,
    });
  }

  private async executeWithRetries<T>(input: PreparedRequest): Promise<T> {
    const maxAttempts = input.retries + 1;
    let lastError: unknown;
    let lastErrorSilent = false;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const signal = input.timeoutMs > 0 ? AbortSignal.timeout(input.timeoutMs) : undefined;
      const attemptStart = Date.now();
      try {
        return await this.executeAttempt<T>({
          url: input.url,
          method: input.method,
          headers: input.headers,
          body: input.body,
          signal,
          opts: input.opts,
          timeoutMs: input.timeoutMs,
          attempt,
          shouldLog: input.shouldLog,
        });
      } catch (error) {
        lastError = error;
        const elapsedMs = Date.now() - attemptStart;
        const failure = this.classifyAttemptFailure(error, signal, input.opts);
        lastErrorSilent = failure.isSilent;
        this.logAttemptFailure({
          failure,
          url: input.url,
          method: input.method,
          attempt,
          elapsedMs,
          timeoutMs: input.timeoutMs,
          error,
        });
        if (attempt >= maxAttempts || failure.isSilent || failure.shouldNotRetry) break;
        await new Promise((resolve) => setTimeout(resolve, RETRY_BASE_DELAY_MS * attempt));
      }
    }

    this.logFinalFailure({
      error: lastError,
      isSilent: lastErrorSilent,
      url: input.url,
      method: input.method,
      attempts: maxAttempts,
      timeoutMs: input.timeoutMs,
    });
    throw lastError ?? new Error('HTTP request failed after retries');
  }

  async request<T = unknown>(opts: HttpRequestOptions): Promise<T> {
    const prepared = this.prepareRequest(opts);
    if (prepared.shouldLog) {
      httpLogger.debug('HTTP request', prepared.requestLogData);
    }
    return this.executeWithRetries<T>(prepared);
  }

  private sanitizeHeaders(headers: Record<string, string>): Record<string, string> {
    if (!headers['Ocp-Apim-Subscription-Key']) return headers;
    return { ...headers, 'Ocp-Apim-Subscription-Key': '***REDACTED***' };
  }

  private sanitizeBody(body: unknown): unknown {
    if (typeof body !== 'object' || body === null) return body;
    const sanitized = { ...(body as Record<string, unknown>) };
    
    const sensitiveFields = ['email', 'password', 'token', 'key', 'secret'];
    for (const field of sensitiveFields) {
      if (field in sanitized && typeof sanitized[field] === 'string') {
        const val = sanitized[field] as string;
        if (field === 'email' && val.includes('@')) {
          const [local, domain] = val.split('@');
          sanitized[field] = `${local.substring(0, 3)}***@${domain}`;
        } else if (val.length > 8) {
          sanitized[field] = `${val.substring(0, 4)}***${val.substring(val.length - 4)}`;
        } else {
          sanitized[field] = '***';
        }
      }
    }
    return sanitized;
  }

  private truncate(str: string, maxLength = 200): string {
    return str.length > maxLength ? `${str.substring(0, maxLength)}...` : str;
  }

  private getResponsePreview(data: unknown): string {
    const str = typeof data === 'string' ? data : JSON.stringify(data);
    return this.truncate(str);
  }
}

export const conversationHttpClient = new HttpClient();
