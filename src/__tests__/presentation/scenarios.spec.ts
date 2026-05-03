import { describe, it, expect, vi } from 'vitest';
import {
  getScenarioById,
  listScenarios,
  normalizeScenarioId,
  runScenarioWithService,
} from '../../presentation/cli/scenarios.js';

describe('CLI scenario harness', () => {
  it('lists all scripted scenarios', () => {
    const summaries = listScenarios();
    expect(summaries.length).toBeGreaterThanOrEqual(4);
    expect(summaries[0]).toHaveProperty('id', 'scenario-1');
    summaries.forEach((summary) => {
      expect(summary.stepCount).toBeGreaterThan(0);
    });
  });

  it('normalizes numeric and slug ids', () => {
    expect(normalizeScenarioId('1')).toBe('scenario-1');
    expect(normalizeScenarioId('scenario-3')).toBe('scenario-3');
    expect(normalizeScenarioId(' Scenario-4 ')).toBe('scenario-4');
    expect(normalizeScenarioId('unknown')).toBeNull();
  });

  it('runs a scenario using a stubbed WhatsApp service', async () => {
    const scenario = getScenarioById('scenario-3');
    expect(scenario).toBeDefined();

    const responses = [
      'Carrinho com 2 Cappuccinos pronto. Preciso do seu nome completo, telefone, forma de pagamento e se será entrega ou retirada.',
      'Pedido confirmado, João! Total R$ 15.80 via PIX – acompanhe em https://grano-cafe.com/orders/abc123',
    ];

    const mockService = {
      processMessage: vi.fn().mockImplementation(async () => responses.shift() ?? ''),
    };

    const result = await runScenarioWithService({
      service: mockService,
      scenarioId: 'scenario-3',
      userId: '5511999999999',
    });

    expect(mockService.processMessage).toHaveBeenCalledTimes(scenario!.steps.length);
    expect(result.steps).toHaveLength(scenario!.steps.length);
    result.steps.forEach((stepResult) => {
      expect(stepResult.actualResponse.length).toBeGreaterThan(0);
      stepResult.validations.forEach((validation) => {
        expect(validation.passed).toBe(true);
      });
    });
    expect(result.passedValidations).toBe(result.totalValidations);
  });

  it('throws when scenario id is unknown', async () => {
    const service = { processMessage: vi.fn().mockResolvedValue('ok') };
    await expect(
      runScenarioWithService({
        service,
        scenarioId: 'scenario-999',
        userId: 'test',
      })
    ).rejects.toThrow(/not found/i);
  });
});

