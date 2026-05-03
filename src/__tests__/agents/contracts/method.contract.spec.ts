import { describe, expect, it } from 'vitest';

import { buildMethodContract } from '../../../agents/contracts/method.contract.js';

describe('buildMethodContract', () => {
  it('builds level 0 contract with fundacao focus and no triggers', () => {
    const contract = buildMethodContract({
      level: 0,
      completedSteps: [],
    });

    expect(contract).not.toContain('METHOD_CONTRACT');
    expect(contract).toContain('<facts>');
    expect(contract).not.toContain('<directives>');
    expect(contract).not.toContain('## Level 0 — Foundation');
    expect(contract).toContain('level=0');
    expect(contract).toContain('focus=fundacao');
    expect(contract).toContain('completed_steps=none');
    expect(contract).toContain('next_actions=definir_identidade_e_politicas,estruturar_catalogo_basico,validar_preparo_para_vender');
    expect(contract).toContain('unlocked_triggers=none');
  });

  it('builds level 1 contract and filters completed steps from next actions', () => {
    const contract = buildMethodContract({
      level: 1,
      completedSteps: ['registrar_vendas_diarias', 'manter_estoque_atualizado'],
    });

    expect(contract).toContain('level=1');
    expect(contract).toContain('focus=criar_habitos');
    expect(contract).toContain('completed_steps=registrar_vendas_diarias,manter_estoque_atualizado');
    expect(contract).toContain('next_actions=registrar_clientes_e_historico,acompanhar_metricas_simples,organizar_catalogo_e_presenca');
    expect(contract).toContain('unlocked_triggers=none');
  });

  it('builds level 2 contract with rotina-focused actions', () => {
    const contract = buildMethodContract({
      level: 2,
      completedSteps: ['executar_rotina_diaria'],
    });

    expect(contract).toContain('level=2');
    expect(contract).toContain('focus=criar_rotinas');
    expect(contract).toContain('next_actions=executar_rotina_semanal,executar_rotina_mensal');
    expect(contract).toContain('unlocked_triggers=none');
  });

  it('builds level 3 contract with unlocked triggers', () => {
    const contract = buildMethodContract({
      level: 3,
      completedSteps: ['aumento_ticket_medio'],
    });

    expect(contract).toContain('level=3');
    expect(contract).toContain('focus=testar_gatilhos');
    expect(contract).toContain('next_actions=reativar_clientes_inativos,aumentar_frequencia_compra,expandir_alcance_canais');
    expect(contract).toContain('unlocked_triggers=aumento_ticket_medio,reativar_clientes_inativos,aumentar_frequencia_compra');
  });
});
