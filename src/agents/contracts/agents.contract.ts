import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const AGENTS_MANDATE = readFileSync(
  path.join(__dirname, 'content', 'agents.mandate.md'),
  'utf8'
).trim();

export interface AgentsContractInput {
  orchestration: 'single_orchestrator';
  transferTargets?: readonly string[];
}

export function buildAgentsContract(input: AgentsContractInput): string {
  return [
    `orchestration=${input.orchestration}`,
    `transfer_targets=${input.transferTargets?.length ? input.transferTargets.join(',') : 'none'}`,
    AGENTS_MANDATE,
  ].join('\n');
}
