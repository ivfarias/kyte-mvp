import { describe, expect, it } from 'vitest';

import { ContractRuntimeConfigSchema } from '../../../agents/contracts/types.js';
import { config } from '../../../shared/config/config.js';

describe('ContractRuntimeConfigSchema', () => {
  it('applies default values', () => {
    expect(ContractRuntimeConfigSchema.parse({})).toEqual({
      historyWindow: 12,
      bootstrapMaxChars: 12000,
      bootstrapTotalMaxChars: 60000,
    });
  });

  it('accepts overrides', () => {
    expect(
      ContractRuntimeConfigSchema.parse({
        historyWindow: 20,
        bootstrapMaxChars: 500,
        bootstrapTotalMaxChars: 2000,
      })
    ).toEqual({
      historyWindow: 20,
      bootstrapMaxChars: 500,
      bootstrapTotalMaxChars: 2000,
    });
  });
});

describe('config.agent.contractRuntime', () => {
  it('keeps default history window at 12', () => {
    expect(config.agent.contractRuntime.historyWindow).toBe(12);
  });

  it('does not expose legacy inputHistoryMax config', () => {
    expect('inputHistoryMax' in config.agent).toBe(false);
  });
});
