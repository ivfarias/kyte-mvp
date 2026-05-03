import { describe, expect, it, vi } from 'vitest';
import {
  registerInternalToolErrorObserver,
  INTERNAL_AGENT_TOOL_ERROR_EVENT,
} from '../../../agents/utils/lifecycleInstrumentation.js';

describe('registerInternalToolErrorObserver', () => {
  it('fences internal agent_tool_error hook behind explicit helper', () => {
    const handlers = new Map<string, (...args: unknown[]) => void>();
    const fakeAgent = {
      on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
        handlers.set(event, handler);
      }),
    };
    const onToolError = vi.fn();

    registerInternalToolErrorObserver(fakeAgent as never, onToolError);

    expect(fakeAgent.on).toHaveBeenCalledWith(
      INTERNAL_AGENT_TOOL_ERROR_EVENT,
      expect.any(Function)
    );

    handlers.get(INTERNAL_AGENT_TOOL_ERROR_EVENT)?.(
      {},
      { name: 'connect_kyte_account' },
      new Error('tool failed'),
      { toolCall: { id: 'tool-1', function: { name: 'connect_kyte_account' } } }
    );

    expect(onToolError).toHaveBeenCalledWith({
      toolName: 'connect_kyte_account',
      tool: { name: 'connect_kyte_account' },
      error: expect.any(Error),
      details: { toolCall: { id: 'tool-1', function: { name: 'connect_kyte_account' } } },
    });
  });
});
