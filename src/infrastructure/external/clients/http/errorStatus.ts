export function httpStatusFromError(error: unknown): number {
  const raw = (error as { status?: unknown; response?: { status?: unknown } } | null)?.status
    ?? (error as { response?: { status?: unknown } } | null)?.response?.status;
  const status = Number(raw);
  return Number.isFinite(status) ? status : NaN;
}

export function isHttpStatus(error: unknown, statusCode: number): boolean {
  return httpStatusFromError(error) === statusCode;
}
