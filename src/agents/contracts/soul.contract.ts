import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SOUL_MANDATE = readFileSync(
  path.join(__dirname, 'content', 'soul.mandate.md'),
  'utf8'
).trim();

export interface SoulContractInput {
  persona: string;
  guardrails?: string[];
}

export function buildSoulContract(input: SoulContractInput): string {
  const guardrails = (input.guardrails ?? [])
    .map((line) => `- ${line}`)
    .join('\n');
  return [
    `persona=${input.persona}`,
    guardrails ? `guardrails:\n${guardrails}` : 'guardrails:\n- none',
    SOUL_MANDATE,
  ].join('\n');
}
