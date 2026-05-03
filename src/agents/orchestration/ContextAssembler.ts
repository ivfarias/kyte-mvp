import type { AgentInputItem } from '@openai/agents';
import { windowHistoryByMessageCount } from '../../shared/utils/history.js';

export interface ContextAssemblerInput {
  history?: AgentInputItem[] | null;
  memory?: string | null;
  ltmEntries?: string | null;
}

export interface AssembledContext {
  history: AgentInputItem[];
  memory: string;
  ltmEntries: string;
}

export class ContextAssembler {
  constructor(private readonly historyWindow = 12) {}

  assemble(input: ContextAssemblerInput): AssembledContext {
    return {
      history: windowHistoryByMessageCount(input.history ?? [], this.historyWindow),
      memory: input.memory?.trim() ?? '',
      ltmEntries: input.ltmEntries?.trim() ?? '',
    };
  }
}
