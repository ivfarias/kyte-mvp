let sequenceCounter = 0;

export function generateOperationalId(prefix: string = 'op'): string {
  const timestamp = Date.now();
  const processId = process.pid || 0;
  sequenceCounter = (sequenceCounter + 1) % 1000000;
  return `${prefix}-${timestamp}-${processId}-${sequenceCounter}`;
}
