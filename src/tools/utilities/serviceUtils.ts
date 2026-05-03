export const validateService = <T>(context: unknown, serviceName: string): T | null => {
  const record = typeof context === 'object' && context !== null
    ? context as Record<string, unknown>
    : null;
  return (record?.[serviceName] as T | undefined) ?? null;
};
