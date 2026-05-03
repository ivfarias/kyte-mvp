import { Agent } from '@openai/agents';
import { ToolCallError } from '@openai/agents-core';
import { describe, expect, it, vi } from 'vitest';

import { runWithPolicies } from '../../agents/core/runWithPolicies.js';
import { DEFAULT_OPENAI_TEXT_MODEL } from '../../shared/constants/agent.js';

const dummyAgent = {} as Agent;

describe('runWithPolicies', () => {
  it('retries tool errors with a bounded retry policy', async () => {
    const runFn = vi
      .fn()
      .mockRejectedValueOnce(new ToolCallError('tool failed', 'Tool execution failed', []))
      .mockResolvedValueOnce({ finalOutput: 'ok', history: [] });

    const result = await runWithPolicies({
      agent: dummyAgent,
      input: 'hello',
      runFn,
      maxToolErrorRetries: 1,
    });

    expect(runFn).toHaveBeenCalledTimes(2);
    expect(result.finalOutput).toBe('ok');
  });

  it('applies exponential backoff between tool retries', async () => {
    vi.useFakeTimers();
    try {
      const runFn = vi
        .fn()
        .mockRejectedValueOnce(new ToolCallError('tool failed (1)', 'Tool execution failed', []))
        .mockRejectedValueOnce(new ToolCallError('tool failed (2)', 'Tool execution failed', []))
        .mockResolvedValueOnce({ finalOutput: 'ok', history: [] });

      const promise = runWithPolicies({
        agent: dummyAgent,
        input: 'hello',
        runFn,
        maxToolErrorRetries: 2,
      });

      expect(runFn).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(200);
      expect(runFn).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(400);
      expect(runFn).toHaveBeenCalledTimes(3);

      await expect(promise).resolves.toMatchObject({ finalOutput: 'ok' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('maps max-turn errors with a stable code', async () => {
    const runFn = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('max turns reached'), { name: 'MaxTurnsExceededError' }));

    await expect(
      runWithPolicies({
        agent: dummyAgent,
        input: 'hello',
        runFn,
      })
    ).rejects.toMatchObject({
      code: 'MAX_TURNS_EXCEEDED',
    });
  });

  it('groups trace metadata by requestId/sessionId', async () => {
    const traceSpy = vi.fn(async (_meta, fn) => fn());
    const runFn = vi.fn().mockResolvedValue({ finalOutput: 'ok', history: [] });

    await runWithPolicies({
      agent: dummyAgent,
      input: 'hello',
      runFn,
      requestId: 'req-123',
      sessionId: 'sid-456',
      withTraceFn: traceSpy,
    });

    expect(traceSpy).toHaveBeenCalledTimes(1);
    expect(traceSpy.mock.calls[0]?.[0]).toMatchObject({
      requestId: 'req-123',
      sessionId: 'sid-456',
      traceGroup: 'req-123:sid-456',
    });
  });

  it('passes previousResponseId through to the runner', async () => {
    const runFn = vi.fn().mockResolvedValue({ finalOutput: 'ok', history: [] });

    await runWithPolicies({
      agent: dummyAgent,
      input: 'hello',
      runFn,
      previousResponseId: 'resp_123',
    });

    expect(runFn).toHaveBeenCalledWith(
      expect.anything(),
      'hello',
      expect.objectContaining({
        previousResponseId: 'resp_123',
      })
    );
  });

  it('maps run timeout aborts with a stable code', async () => {
    vi.useFakeTimers();
    try {
      const runFn = vi.fn((_agent, _input, options: { signal?: AbortSignal }) => {
        return new Promise((_, reject) => {
          options.signal?.addEventListener(
            'abort',
            () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
            { once: true }
          );
        });
      });

      const promise = runWithPolicies({
        agent: dummyAgent,
        input: 'hello',
        runFn,
        runTimeoutMs: 100,
      });
      const assertion = expect(promise).rejects.toMatchObject({
        code: 'RUN_TIMEOUT_EXCEEDED',
      });

      await vi.advanceTimersByTimeAsync(120);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it('passes session to the SDK runner', async () => {
    const runFn = vi.fn().mockResolvedValue({ finalOutput: 'ok', history: [] });
    const session = { getItems: vi.fn(), getSessionId: vi.fn().mockResolvedValue('sid-1') } as any;

    await runWithPolicies({
      agent: dummyAgent,
      input: 'hello',
      runFn,
      session,
    });

    expect(runFn).toHaveBeenCalledWith(
      expect.anything(),
      'hello',
      expect.objectContaining({ session })
    );
  });

  it('enforces timeout even when runner does not observe abort signal', async () => {
    vi.useFakeTimers();
    try {
      const runFn = vi.fn(() => new Promise(() => {}));
      const promise = runWithPolicies({
        agent: dummyAgent,
        input: 'hello',
        runFn,
        runTimeoutMs: 100,
      });
      const assertion = expect(promise).rejects.toMatchObject({
        code: 'RUN_TIMEOUT_EXCEEDED',
      });
      await vi.advanceTimersByTimeAsync(120);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it.skipIf(!(process.env.OPENAI_API_KEY && process.env.RUN_LIVE_OPENAI_TESTS === '1'))('runs live integration against OpenAI using gpt-5-mini when explicitly enabled', async () => {
    const liveAgent = Agent.create({
      name: 'live_runtime_check',
      instructions: 'Reply with exactly LIVE_OK and nothing else.',
      model: DEFAULT_OPENAI_TEXT_MODEL,
      outputType: 'text',
    });

    const result = await runWithPolicies({
      agent: liveAgent,
      input: 'Return the verification token now.',
      maxTurns: 2,
    });

    const finalOutput = typeof result.finalOutput === 'string'
      ? result.finalOutput.trim()
      : String(result.finalOutput ?? '').trim();

    expect(finalOutput).toBe('LIVE_OK');
  }, 30000);
});
