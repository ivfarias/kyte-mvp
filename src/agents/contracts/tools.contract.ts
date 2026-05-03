import { getCompactToolDescriptor, isInternalTool } from './toolRegistry.js';

export interface ToolDescriptor {
  name: string;
  description?: string;
}

export type AgentToolContractKey =
  | 'portfolio'
  | 'finance'
  | 'operations'
  | 'retail'
  | 'digital';

export interface ToolsContractInput {
  tools: ToolDescriptor[];
}

function buildToolRow(tool: ToolDescriptor): string {
  const compact = getCompactToolDescriptor(tool.name);
  if (compact) {
    const lines = [
      `tool=${tool.name}`,
      `purpose=${compact.purpose}`,
      `when=${compact.when}`,
    ];
    if (compact.criticalConstraint) {
      lines.push(`criticalConstraint=${compact.criticalConstraint}`);
    }
    return lines.join('\n');
  }
  return [`tool=${tool.name}`, `purpose=${tool.description ?? 'no description'}`].join('\n');
}

export function buildToolsContract(input: ToolsContractInput): string {
  const rows = [...(input.tools ?? [])]
    .sort((a, b) => a.name.localeCompare(b.name))
    .filter((tool) => !isInternalTool(tool.name))
    .map(buildToolRow);

  return rows.join('\n\n');
}
