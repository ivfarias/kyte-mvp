import { describe, expect, it, vi } from 'vitest';

import { ToolCallTracker, wrapToolWithTracking } from '../../../agents/utils/ToolCallTracker.js';

describe('ToolCallTracker wrapper memoization', () => {
  it('returns memoized result for repeated calls with the same params', async () => {
    const tracker = new ToolCallTracker();
    const invoke = vi.fn().mockResolvedValue({ ok: true, value: 42 });
    const wrapped = wrapToolWithTracking({ name: 'test_tool', invoke }, 'test_tool', tracker);
    const params = JSON.stringify({ foo: 'bar' });

    const first = await wrapped.invoke({ context: {} }, params);
    const second = await wrapped.invoke({ context: {} }, params);

    expect(first).toEqual({ ok: true, value: 42 });
    expect(second).toEqual({ ok: true, value: 42 });
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('does not memoize failed calls and allows retry on the same params', async () => {
    const tracker = new ToolCallTracker();
    const invoke = vi.fn()
      .mockRejectedValueOnce(new Error('temporary failure'))
      .mockResolvedValueOnce({ ok: true });
    const wrapped = wrapToolWithTracking({ name: 'test_tool', invoke }, 'test_tool', tracker);
    const params = JSON.stringify({ retry: true });

    await expect(wrapped.invoke({ context: {} }, params)).rejects.toThrow('temporary failure');
    const second = await wrapped.invoke({ context: {} }, params);

    expect(second).toEqual({ ok: true });
    expect(invoke).toHaveBeenCalledTimes(2);
  });
});
