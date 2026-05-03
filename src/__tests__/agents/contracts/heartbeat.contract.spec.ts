import { describe, expect, it } from 'vitest';

import { buildHeartbeatContract, type HeartbeatContractInput } from '../../../agents/contracts/heartbeat.contract.js';

describe('buildHeartbeatContract', () => {
  it('returns empty string when heartbeat context is null', () => {
    expect(buildHeartbeatContract(null)).toBe('');
  });

  it('builds reminder contract details', () => {
    const input: HeartbeatContractInput = {
      actionType: 'reminder',
      action: 'Lembrar de registrar vendas do dia',
      ruleId: 'rule-123',
      trigger: 'cron',
      schedule: '0 18 * * *',
      timeZone: 'America/Sao_Paulo',
    };

    const result = buildHeartbeatContract(input);

    expect(result).not.toContain('HEARTBEAT_CONTRACT');
    expect(result).toContain('<facts>');
    expect(result).toContain('invocation=proactive');
    expect(result).toContain('action_type=reminder');
    expect(result).toContain('trigger=cron');
    expect(result).toContain('schedule=0 18 * * *');
    expect(result).toContain('timezone=America/Sao_Paulo');
  });

  it('includes payload for report/action contexts', () => {
    const input: HeartbeatContractInput = {
      actionType: 'report',
      action: 'Weekly sales summary',
      ruleId: 'rule-456',
      trigger: 'poll',
      payload: { period: 'weekly', metrics: ['revenue', 'transactions'] },
    };

    const result = buildHeartbeatContract(input);

    expect(result).toContain('action_type=report');
    expect(result).toContain('payload=');
    expect(result).toContain('revenue');
  });

  // Defect 4: HEARTBEAT_CONTRACT must be facts-only (behavior owned by skills, not contract)
  describe('DEFECT-4: heartbeat contract must be facts-only', () => {
    it('contains <facts> and </facts> tags', () => {
      const input: HeartbeatContractInput = {
        actionType: 'reminder',
        action: 'Lembrar de registrar vendas do dia',
        ruleId: 'rule-123',
        trigger: 'cron',
        schedule: '0 18 * * *',
        timeZone: 'America/Sao_Paulo',
      };

      const result = buildHeartbeatContract(input);

      expect(result).toContain('<facts>');
      expect(result).toContain('</facts>');
    });

    it('does NOT contain a <directives> section', () => {
      const input: HeartbeatContractInput = {
        actionType: 'reminder',
        action: 'Lembrar de registrar vendas do dia',
        ruleId: 'rule-123',
        trigger: 'cron',
        schedule: '0 18 * * *',
        timeZone: 'America/Sao_Paulo',
      };

      const result = buildHeartbeatContract(input);

      expect(result).not.toContain('<directives>');
      expect(result).not.toContain('</directives>');
    });

    it('does NOT contain the behavioral directive prose', () => {
      const input: HeartbeatContractInput = {
        actionType: 'reminder',
        action: 'Lembrar de registrar vendas do dia',
        ruleId: 'rule-123',
        trigger: 'cron',
        schedule: '0 18 * * *',
        timeZone: 'America/Sao_Paulo',
      };

      const result = buildHeartbeatContract(input);

      expect(result).not.toContain('This message was NOT sent by the user');
      expect(result).not.toContain('Use this context to provide a relevant proactive follow-up');
    });
  });
});
