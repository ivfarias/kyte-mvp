import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../infrastructure/langfuse/observability.js', () => ({
  startEventObservation: vi.fn(() => ({
    end: vi.fn(),
    updateOtelSpanAttributes: vi.fn(),
    updateTrace: vi.fn(),
  })),
  startToolObservation: vi.fn(() => ({
    end: vi.fn(),
    updateOtelSpanAttributes: vi.fn(),
    updateTrace: vi.fn(),
  })),
  endObservation: vi.fn(),
}));

import { config } from '../../../shared/config/config.js';
import { instrumentAgentForLangfuse } from '../../../agents/utils/tracing.js';
import {
  endObservation,
  startEventObservation,
  startToolObservation,
} from '../../../infrastructure/langfuse/observability.js';

type AgentHandler = (...args: unknown[]) => void;

describe('instrumentAgentForLangfuse', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    config.langfuse.enabled = true;
    config.langfuse.captureMessageBodies = true;
  });

  it('preserves tool descriptions from the original tool payload', () => {
    const handlers = new Map<string, AgentHandler>();
    const fakeAgent = {
      on: vi.fn((event: string, handler: AgentHandler) => {
        handlers.set(event, handler);
      }),
    };

    instrumentAgentForLangfuse(fakeAgent as never, {
      agentId: 'portfolio-agent',
      agentName: 'Kai',
    });

    handlers.get('agent_tool_start')?.(
      {},
      { name: 'connect_kyte_account', description: 'Connect Kyte account' },
      { toolCall: { id: 'tool-1', function: { name: 'connect_kyte_account' } } }
    );

    expect(startToolObservation).toHaveBeenCalledWith(
      'agent_tool',
      expect.objectContaining({
        metadata: expect.objectContaining({
          toolDescription: 'Connect Kyte account',
        }),
      })
    );
  });

  it('uses public handoff hook shape and ignores unofficial fallback arguments', () => {
    const handlers = new Map<string, AgentHandler>();
    const fakeAgent = {
      on: vi.fn((event: string, handler: AgentHandler) => {
        handlers.set(event, handler);
      }),
    };

    instrumentAgentForLangfuse(fakeAgent as never, {
      agentId: 'portfolio-agent',
      agentName: 'Kai',
    });

    handlers.get('agent_handoff')?.(
      {},
      { name: 'Kyte Support' },
      undefined,
      { reason: 'needs product support' }
    );

    expect(startEventObservation).toHaveBeenCalledWith(
      'agent_handoff',
      expect.objectContaining({
        input: {
          handoffInput: undefined,
        },
      })
    );
    expect(endObservation).toHaveBeenCalled();
  });
});
