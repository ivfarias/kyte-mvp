import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const CAPABILITY_REPORT_MANDATE = readFileSync(
  path.join(__dirname, 'content', 'capability-listing.mandate.md'),
  'utf8'
).replace(/^---\n[\s\S]*?\n---\n?/, '').trim();

export function buildCapabilityReportContract(): string {
  return CAPABILITY_REPORT_MANDATE;
}
