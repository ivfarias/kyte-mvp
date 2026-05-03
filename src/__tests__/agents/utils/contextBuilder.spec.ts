import { describe, expect, it } from 'vitest';

import { buildAgentContext } from '../../../agents/utils/contextBuilder.js';

describe('buildAgentContext', () => {
  it('preserves distinct runtime fields even when they serialize similarly', () => {
    const context = buildAgentContext({
      userId: '5511999999999',
      flags: { canManageSkills: true },
      metadata: { canManageSkills: true },
    });

    expect(context.flags).toEqual({ canManageSkills: true });
    expect(context.metadata).toEqual({ canManageSkills: true });
  });

  it('preserves service instances in the run context', () => {
    const service = { getUserProfile: async () => null };
    const context = buildAgentContext({
      userId: '5511999999999',
      userProfileService: service,
    });

    expect(context.userProfileService).toBe(service);
  });
});
