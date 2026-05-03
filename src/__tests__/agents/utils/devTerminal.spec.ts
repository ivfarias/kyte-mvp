import { afterEach, describe, expect, it, vi } from 'vitest';

import * as runPolicies from '../../../agents/core/runWithPolicies.js';
import { runAgentWithDevTerminalSupport } from '../../../agents/utils/devTerminal.js';
import { runWithPolicies } from '../../../agents/core/runWithPolicies.js';

type DevTerminalRunInput = Parameters<typeof runAgentWithDevTerminalSupport>[0];
type PolicyRunResult = Awaited<ReturnType<typeof runPolicies.runWithPolicies>>;

describe('runWithPolicies - SDK-native behavior', () => {
  describe('reasoningItemIdPolicy', () => {
    it('does NOT pass reasoningItemIdPolicy: omit to the SDK runner', async () => {
      // RED phase: this test defines the correct behavior.
      // The root cause of the 400 error was reasoningItemIdPolicy: 'omit' being set
      // in runWithPolicies.ts:132 and devTerminal.ts:275 (now removed).
      // With 'omit', the SDK strips ids from reasoning items, but function_call items
      // keep their original IDs referencing those now-anonymous reasoning items — causing
      // the 400 "provided without its required 'reasoning' item" error.
      // The fix is to REMOVE reasoningItemIdPolicy so the SDK default 'preserve' is used.
      const mockRun = vi.fn().mockResolvedValue({
        history: [],
        newItems: [],
        finalOutput: 'test',
        lastResponseId: 'resp_test',
      });

      await runWithPolicies({
        agent: { instructions: 'test' } as any,
        input: 'hello',
        runFn: mockRun as any,
      });

      // Third argument to runner(agent, input, options) is the options object
      const runnerOptions = mockRun.mock.calls[0]?.[2] as Record<string, unknown> | undefined;
      // The fix: reasoningItemIdPolicy must NOT be 'omit'
      // SDK default is 'preserve' which keeps reasoning IDs intact for function_call pairing
      expect(runnerOptions?.reasoningItemIdPolicy).not.toBe('omit');
    });
  });
});

describe('runAgentWithDevTerminalSupport - non-streaming', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('forwards previousResponseId to runWithPolicies', async () => {
    const runSpy = vi.spyOn(runPolicies, 'runWithPolicies').mockResolvedValue({
      history: [],
      finalOutput: 'ok',
      lastResponseId: 'resp_next_123',
      newItems: [],
    } as PolicyRunResult);

    const result = await runAgentWithDevTerminalSupport({
      agent: { on: vi.fn() } as unknown as DevTerminalRunInput['agent'],
      input: 'hello',
      agentContext: { requestId: 'req-1', sessionId: 'sid-1' },
      maxTurns: 3,
      previousResponseId: 'resp_prev_123',
      lifecycleLoggingEnabled: false,
      logger: {},
      originalMessage: 'hello',
      preCount: 0,
    });

    // All calls go through runWithPolicies (no streaming branch)
    expect(runSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        previousResponseId: 'resp_prev_123',
      })
    );
    expect(result.lastResponseId).toBe('resp_next_123');
  });

  it('retries expired container with previousResponseId preserved (no longer undefined)', async () => {
    const runSpy = vi.spyOn(runPolicies, 'runWithPolicies')
      .mockRejectedValueOnce(new Error('container is expired'))
      .mockResolvedValueOnce({
        history: [],
        finalOutput: 'ok',
        lastResponseId: 'resp_next_456',
        newItems: [],
      } as PolicyRunResult);

    const result = await runAgentWithDevTerminalSupport({
      agent: { on: vi.fn() } as unknown as DevTerminalRunInput['agent'],
      input: 'hello',
      agentContext: { requestId: 'req-2', sessionId: 'sid-2' },
      maxTurns: 3,
      previousResponseId: 'resp_prev_999',
      lifecycleLoggingEnabled: false,
      logger: {},
      originalMessage: 'hello',
      preCount: 0,
    });

    expect(runSpy).toHaveBeenCalledTimes(2);
    // After Phase 2 (not yet done), previousResponseId would be preserved in retry.
    // For now (Phase 1): retry still uses original previousResponseId (not undefined).
    // This is a behavioral improvement over the old streaming path that passed undefined.
    expect(runSpy.mock.calls[0]?.[0]).toMatchObject({
      previousResponseId: 'resp_prev_999',
    });
    expect(runSpy.mock.calls[1]?.[0]).toMatchObject({
      previousResponseId: 'resp_prev_999', // Same value (not stripped to undefined)
    });
    expect(result.finalText).toBe('ok');
    expect(result.lastResponseId).toBe('resp_next_456');
  });

  it('passes session to runWithPolicies (non-streaming path)', async () => {
    const session = { getItems: vi.fn(), getSessionId: vi.fn().mockResolvedValue('sid-1') } as any;
    const runSpy = vi.spyOn(runPolicies, 'runWithPolicies').mockResolvedValue({
      history: [],
      finalOutput: 'ok',
      lastResponseId: 'resp_next',
      newItems: [],
    } as PolicyRunResult);

    await runAgentWithDevTerminalSupport({
      agent: { on: vi.fn() } as unknown as DevTerminalRunInput['agent'],
      input: 'hello',
      agentContext: { requestId: 'req-1', sessionId: 'sid-1' },
      maxTurns: 3,
      session,
      lifecycleLoggingEnabled: false,
      logger: {},
      originalMessage: 'hello',
      preCount: 0,
    });

    expect(runSpy).toHaveBeenCalledWith(
      expect.objectContaining({ session })
    );
  });
});

describe('runAgentWithDevTerminalSupport - response id threading', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns lastResponseId from runWithPolicies result', async () => {
    vi.spyOn(runPolicies, 'runWithPolicies').mockResolvedValue({
      history: [],
      finalOutput: 'hello world',
      lastResponseId: 'resp_123_from_api',
      newItems: [],
    } as PolicyRunResult);

    const result = await runAgentWithDevTerminalSupport({
      agent: { on: vi.fn() } as unknown as DevTerminalRunInput['agent'],
      input: 'test',
      agentContext: { requestId: 'req-p2-2', sessionId: 'sid-p2-2' },
      maxTurns: 3,
      previousResponseId: undefined,
      lifecycleLoggingEnabled: false,
      logger: {},
      originalMessage: 'test',
      preCount: 0,
    });

    // Phase 2: lastResponseId must be returned so PortfolioAgent can persist it
    expect(result.lastResponseId).toBe('resp_123_from_api');
  });

  it('passes previousResponseId even when undefined (turn 1 of a session)', async () => {
    const runSpy = vi.spyOn(runPolicies, 'runWithPolicies').mockResolvedValue({
      history: [],
      finalOutput: 'ok',
      lastResponseId: 'resp_first',
      newItems: [],
    } as PolicyRunResult);

    await runAgentWithDevTerminalSupport({
      agent: { on: vi.fn() } as unknown as DevTerminalRunInput['agent'],
      input: 'hello',
      agentContext: { requestId: 'req-p2-3', sessionId: 'sid-p2-3' },
      maxTurns: 3,
      previousResponseId: undefined, // Turn 1: no prior response
      lifecycleLoggingEnabled: false,
      logger: {},
      originalMessage: 'hello',
      preCount: 0,
    });

    // previousResponseId: undefined is valid (turn 1) — runWithPolicies accepts it
    expect(runSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        previousResponseId: undefined,
      })
    );
  });
});
