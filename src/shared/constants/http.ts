/**
 * Shared HTTP timeout policies.
 * Centralizes commonly-used timeout values to avoid duplication across clients and services.
 */

/** Default HTTP request timeout for external API calls (5 seconds). */
export const DEFAULT_HTTP_TIMEOUT_MS = 5000 as const;
