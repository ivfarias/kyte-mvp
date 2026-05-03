import { describe, expect, it, vi } from 'vitest';
import { ToolCallError } from '@openai/agents-core';
import { runWithPolicies } from '../../../agents/core/runWithPolicies.js';

const mockAgent = { id: 'test-agent' } as any;

describe('runWithPolicies isToolError retry behavior', () => {
  it('retries on ToolCallError up to maxToolErrorRetries', async () => {
    let attempts = 0;
    const runFn = vi.fn().mockImplementation(async () => {
      attempts++;
      if (attempts < 3) {
        throw new ToolCallError('tool error', 'Tool call failed', []);
      }
      return { history: [], newItems: [], finalOutput: 'success' };
    });

    const result = await runWithPolicies({
      agent: mockAgent,
      input: 'test',
      maxToolErrorRetries: 2,
      runFn,
    });

    expect(attempts).toBe(3);
    expect(result.finalOutput).toBe('success');
  });

  it('does NOT retry on plain Error', async () => {
    let attempts = 0;
    const runFn = vi.fn().mockImplementation(async () => {
      attempts++;
      throw new Error('plain error');
    });

    await expect(
      runWithPolicies({
        agent: mockAgent,
        input: 'test',
        maxToolErrorRetries: 2,
        runFn,
      })
    ).rejects.toThrow('plain error');

    expect(attempts).toBe(1);
  });

  it('does NOT retry on Error with "tool" in message (not a ToolCallError)', async () => {
    let attempts = 0;
    const runFn = vi.fn().mockImplementation(async () => {
      attempts++;
      throw new Error('this is a tool-related failure');
    });

    await expect(
      runWithPolicies({
        agent: mockAgent,
        input: 'test',
        maxToolErrorRetries: 2,
        runFn,
      })
    ).rejects.toThrow('this is a tool-related failure');

    expect(attempts).toBe(1);
  });

  it('retries on ToolCallError with empty message', async () => {
    let attempts = 0;
    const runFn = vi.fn().mockImplementation(async () => {
      attempts++;
      if (attempts < 2) {
        throw new ToolCallError('', '', []);
      }
      return { history: [], newItems: [], finalOutput: 'ok' };
    });

    const result = await runWithPolicies({
      agent: mockAgent,
      input: 'test',
      maxToolErrorRetries: 1,
      runFn,
    });

    expect(attempts).toBe(2);
    expect(result.finalOutput).toBe('ok');
  });
});
