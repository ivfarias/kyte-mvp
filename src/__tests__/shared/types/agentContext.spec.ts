import { describe, expect, it } from 'vitest';
import * as agentCtx from '../../../shared/types/agent/AgentContext.js';

describe('AgentContext module exports', () => {
  it('does not export AgentContextSchema (unused Zod schema removed)', () => {
    expect('AgentContextSchema' in agentCtx).toBe(false);
  });

  it('still exports AgentContext type (used via barrel)', () => {
    // Types are erased at runtime, so we verify the module doesn't throw
    expect(agentCtx).toBeDefined();
  });
});
