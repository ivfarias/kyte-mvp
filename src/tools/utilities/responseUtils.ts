import { formatOneSentence } from '../../shared/utils/formatting.js';
import type { ToolSuccessResponse, ToolErrorResponse } from './types.js';

export function createErrorResponse(
  error: string,
  message: string,
  extra?: Record<string, unknown>
): ToolErrorResponse {
  return {
    success: false,
    error,
    response: formatOneSentence(message),
    ...(extra ?? {}),
  };
}

export function createErrorFromException(
  err: unknown,
  fallbackCode = 'UNKNOWN_ERROR',
  fallbackMessage = 'An unexpected error occurred'
): ToolErrorResponse {
  if (err instanceof Error) {
    return createErrorResponse(fallbackCode, err.message);
  }
  return createErrorResponse(fallbackCode, fallbackMessage);
}

export function createSuccessResponse<T = Record<string, unknown>>(
  message: string,
  options?: {
    data?: T;
    extra?: Record<string, unknown>;
  }
): ToolSuccessResponse<T> {
  return {
    success: true,
    response: formatOneSentence(message),
    ...(options?.data && { data: options.data }),
    ...(options?.extra ?? {}),
  };
} 