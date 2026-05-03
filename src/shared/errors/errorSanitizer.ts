export function sanitizeError(
  error: unknown,
  includeStack: boolean = false
): {
  message: string;
  code: string;
  stack?: string;
} {
  const env = process.env.NODE_ENV || 'development';
  const isDevelopment = env === 'development';

  if (error instanceof Error) {
    const ownName = Object.prototype.hasOwnProperty.call(error, 'name') && typeof (error as any).name === 'string'
      ? (error as any).name.trim()
      : '';
    const inheritedName = (!ownName && typeof (error as any).name === 'string') ? (error as any).name.trim() : '';
    const ctorName = (!ownName && !inheritedName && (error as any)?.constructor?.name) ? String((error as any).constructor.name).trim() : '';

    let resolvedCode = 'ERROR';
    if (ownName) {
      resolvedCode = ownName;
    } else if (inheritedName && inheritedName !== 'Error') {
      resolvedCode = inheritedName;
    } else if (ctorName && ctorName !== 'Error') {
      resolvedCode = ctorName;
    }

    return {
      message: isDevelopment ? error.message : 'An error occurred',
      code: resolvedCode,
      ...(isDevelopment && includeStack ? { stack: error.stack } : {}),
    };
  }

  return {
    message: 'An unexpected error occurred',
    code: 'UNKNOWN_ERROR',
  };
}
