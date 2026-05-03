import { z } from 'zod';

/** JSON.stringify with circular-reference and Error-object protection. */
export function safeStringify(val: unknown, indent = 2): string {
  const seen = new WeakSet<object>();
  return JSON.stringify(val, (_key, value) => {
    if (value instanceof Error) {
      return { name: value.name, message: value.message, stack: value.stack };
    }
    if (typeof value === 'object' && value !== null) {
      if (seen.has(value)) return '[Circular]';
      seen.add(value);
    }
    return value;
  }, indent);
}

export class SafeJsonError extends Error {
  constructor(
    message: string,
    public readonly type: 'PARSE_ERROR' | 'VALIDATION_ERROR',
    public readonly cause?: unknown
  ) {
    super(message);
    this.name = 'SafeJsonError';
  }
}

export function safeJsonParse<T>(
  input: string,
  schema: z.ZodSchema<T>,
  maxLength: number = 10000
): T {
  if (input.length > maxLength) {
    throw new SafeJsonError(
      `Input exceeds maximum length of ${maxLength}`,
      'VALIDATION_ERROR'
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch (error) {
    throw new SafeJsonError(
      'Invalid JSON format',
      'PARSE_ERROR',
      error
    );
  }

  const result = schema.safeParse(parsed);
  if (!result.success) {
    throw new SafeJsonError(
      'Schema validation failed',
      'VALIDATION_ERROR',
      result.error
    );
  }

  return result.data;
}
