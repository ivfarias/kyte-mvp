/**
 * Unsupported Action Contract — compatibility shim.
 *
 * Behavioral guidance for unsupported actions has been consolidated into
 * agents.mandate.md (AGENTS bootstrap layer). This function now returns an
 * empty string so callers need no updates.
 */
export function buildUnsupportedActionContract(): string {
  return '';
}
