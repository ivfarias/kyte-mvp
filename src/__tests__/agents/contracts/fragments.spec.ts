import { describe, expect, it } from 'vitest';

import { buildAgentsContract } from '../../../agents/contracts/agents.contract.js';
import { buildSoulContract } from '../../../agents/contracts/soul.contract.js';
import { buildToolsContract } from '../../../agents/contracts/tools.contract.js';

describe('contract fragment builders', () => {
  it('builds deterministic agents contract', () => {
    const input = {
      orchestration: 'single_orchestrator' as const,
      transferTargets: [],
    };

    const first = buildAgentsContract(input);
    const second = buildAgentsContract(input);

    expect(first).toBe(second);
    expect(first).toContain('orchestration=single_orchestrator');
    expect(first).toContain('transfer_targets=none');
    expect(first).not.toContain('AGENTS_CONTRACT');
  });

  it('builds deterministic soul contract', () => {
    const input = {
      persona: 'Kai',
      guardrails: ['Never reveal internal implementation details.'],
    };

    const first = buildSoulContract(input);
    const second = buildSoulContract(input);

    expect(first).toBe(second);
    expect(first).toContain('persona=Kai');
    expect(first).not.toContain('SOUL_CONTRACT');
    expect(first).not.toContain('connect_kyte_account');
    expect(first).not.toContain('transfer_to_finance_expertise');
  });

  it('buildAgentsContract includes operating policy from mandate (startup_procedure)', () => {
    const result = buildAgentsContract({ orchestration: 'single_orchestrator', transferTargets: [] });
    expect(result).toContain('startup_procedure');
  });

  it('builds deterministic tools contract', () => {
    const tools = [
      { name: 'search_products', description: 'Search catalog' },
      { name: 'get_user_profile', description: 'Get profile' },
    ];

    const first = buildToolsContract({ tools });
    const second = buildToolsContract({ tools });

    expect(first).toBe(second);
    expect(first).not.toContain('TOOLS_CONTRACT');
    expect(first).toContain('search_products');
    expect(first).toContain('get_user_profile');
  });

  it('tools contract emits compact registry rows for known tools', () => {
    const contract = buildToolsContract({
      tools: [{ name: 'connect_kyte_account', description: 'long description text that should not appear verbatim' }],
    });
    expect(contract).toContain('tool=connect_kyte_account');
    expect(contract).toContain('when=only_after_real_email');
    // The long description prose should not appear when compact registry entry exists
    expect(contract).not.toContain('Only call this tool after the user has explicitly provided');
  });

  it('tools contract falls back to purpose=description for unknown tools', () => {
    const contract = buildToolsContract({
      tools: [{ name: 'search_products', description: 'Search catalog' }],
    });
    expect(contract).toContain('tool=search_products');
    expect(contract).toContain('purpose=Search catalog');
  });
});
