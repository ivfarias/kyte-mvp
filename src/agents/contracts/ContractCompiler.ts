import { sanitizePromptLiteral } from './sanitizePromptLiteral.js';

export interface ContractCompilerInput {
  agents: string;
  soul: string;
  tools: string;
  skills?: string | null;
  activeSkill?: string | null;
  kyteGate?: string | null;
  postConnect?: string | null;
  method?: string | null;
  heartbeat?: string | null;
  memory?: string | null;
  ltm?: string | null;
  user?: string | null;
}

export interface ContractCompilerBudgets {
  bootstrapMaxChars: number;
  bootstrapTotalMaxChars: number;
}

export interface CompiledContract {
  sections: {
    agents: string;
    soul: string;
    tools: string;
    skills: string;
    activeSkill: string;
    kyteGate: string;
    postConnect: string;
    method: string;
    heartbeat: string;
    memory: string;
    ltm: string;
    user: string;
  };
  compiled: string;
}

function trimToBudget(text: string, budget: number): string {
  const safeBudget = Number.isFinite(budget) && budget > 0 ? Math.trunc(budget) : 0;
  if (safeBudget <= 0) return '';
  if (text.length <= safeBudget) return text;
  return text.slice(0, safeBudget);
}

function sanitizeTrimSection(value: string | null | undefined, budget: number): string {
  return trimToBudget(sanitizePromptLiteral(value), budget);
}

function wrapSection(id: string, content: string): string {
  return `<section id="${id}">\n${content}\n</section>`;
}

function compileSections(sections: CompiledContract['sections']): string {
  const parts: string[] = [];

  parts.push(wrapSection('AGENTS', sections.agents));
  parts.push(wrapSection('SOUL', sections.soul));
  parts.push(wrapSection('TOOLS', sections.tools));

  if (sections.skills.trim()) {
    parts.push(wrapSection('SKILLS', sections.skills));
  }

  if (sections.activeSkill.trim()) {
    parts.push(wrapSection('ACTIVE_SKILL', sections.activeSkill));
  }

  if (sections.kyteGate.trim()) {
    parts.push(wrapSection('KYTE_GATE', sections.kyteGate));
  }

  if (sections.postConnect.trim()) {
    parts.push(wrapSection('POST_CONNECT', sections.postConnect));
  }

  parts.push(wrapSection('METHOD', sections.method));

  if (sections.heartbeat.trim()) {
    parts.push(wrapSection('HEARTBEAT', sections.heartbeat));
  }

  parts.push(wrapSection('MEMORY', sections.memory));
  parts.push(wrapSection('LTM', sections.ltm));
  parts.push(wrapSection('USER', sections.user));

  return parts.join('\n\n');
}

export class ContractCompiler {
  constructor(private readonly budgets: ContractCompilerBudgets) {}

  compile(input: ContractCompilerInput): CompiledContract {
    const sectionBudget = this.budgets.bootstrapMaxChars;
    const totalBudget = this.budgets.bootstrapTotalMaxChars;

    const sections: CompiledContract['sections'] = {
      agents: sanitizeTrimSection(input.agents, sectionBudget),
      soul: sanitizeTrimSection(input.soul, sectionBudget),
      tools: sanitizeTrimSection(input.tools, sectionBudget),
      skills: sanitizeTrimSection(input.skills, sectionBudget),
      activeSkill: sanitizeTrimSection(input.activeSkill, sectionBudget),
      kyteGate: sanitizeTrimSection(input.kyteGate, sectionBudget),
      postConnect: sanitizeTrimSection(input.postConnect, sectionBudget),
      method: sanitizeTrimSection(input.method, sectionBudget),
      heartbeat: sanitizeTrimSection(input.heartbeat, sectionBudget),
      memory: sanitizeTrimSection(input.memory, sectionBudget),
      ltm: sanitizeTrimSection(input.ltm, sectionBudget),
      user: sanitizeTrimSection(input.user, sectionBudget),
    };

    const compiled = trimToBudget(compileSections(sections), totalBudget);
    return { sections, compiled };
  }
}
