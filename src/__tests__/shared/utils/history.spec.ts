import { describe, expect, it } from 'vitest';
import type { AgentInputItem } from '@openai/agents';

import { buildConversationTranscriptSystemItem, extractTextContent, filterHistoryForModel } from '../../../shared/utils/history.js';

describe('buildConversationTranscriptSystemItem', () => {
  it('removes tool items and caps reasoning items while keeping messages', () => {
    // IMPORTANT: removeAllTools from @openai/agents-core strips ALL reasoning items
    // whenever tool calls are present in the history (not just adjacent ones).
    // This test positions reasoning items AWAY from function_call so they survive.
    const filtered = filterHistoryForModel([
      {
        type: 'reasoning',
        id: 'rs_standalone',
      },
      {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: 'Meu caixa está apertado.' }],
      },
      {
        type: 'function_call',
        name: 'connect_kyte_account',
        call_id: 'call_123',
        arguments: '{}',
      },
      {
        type: 'function_call_result',
        call_id: 'call_123',
        output: 'connected',
      },
      {
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'Vamos organizar seu fluxo de caixa.' }],
      },
    ] as AgentInputItem[]);

    // removeAllTools strips function_call and function_call_result.
    // Reasoning items NOT adjacent to tool calls are preserved (up to MAX_REASONING_ITEMS_IN_HISTORY).
    expect(filtered).toEqual([
      {
        type: 'reasoning',
        id: 'rs_standalone',
      },
      {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: 'Meu caixa está apertado.' }],
      },
      {
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'Vamos organizar seu fluxo de caixa.' }],
      },
    ]);
  });

  it('caps reasoning items to MAX_REASONING_ITEMS_IN_HISTORY, dropping oldest first', () => {
    const filtered = filterHistoryForModel([
      { type: 'reasoning', id: 'rs_old_1' },
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'msg1' }] },
      { type: 'reasoning', id: 'rs_old_2' },
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'reply1' }] },
      { type: 'reasoning', id: 'rs_recent_1' },
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'msg2' }] },
      { type: 'reasoning', id: 'rs_recent_2' },
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'reply2' }] },
      { type: 'reasoning', id: 'rs_most_recent' },
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'msg3' }] },
    ] as AgentInputItem[]);

    // 5 reasoning items → cap at 2, drop oldest 3 (rs_old_1, rs_old_2, rs_recent_1)
    const reasoningItems = filtered.filter((i: any) => i.type === 'reasoning');
    expect(reasoningItems).toHaveLength(2);
    expect(reasoningItems.map((i: any) => i.id)).toEqual(['rs_recent_2', 'rs_most_recent']);
  });

  it('converts prior user and assistant messages into a safe system transcript', () => {
    const item = buildConversationTranscriptSystemItem([
      {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: 'Meu caixa está apertado.' }],
      },
      {
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'Vamos organizar seu fluxo de caixa.' }],
      },
      {
        type: 'reasoning',
        id: 'rs_123',
      },
    ] as AgentInputItem[]);

    expect(item).toMatchObject({
      type: 'message',
      role: 'system',
    });

    const text = extractTextContent(item?.content);
    expect(text).toContain('Previous conversation transcript for continuity:');
    expect(text).toContain('User: Meu caixa está apertado.');
    expect(text).toContain('Assistant: Vamos organizar seu fluxo de caixa.');
    expect(text).not.toContain('rs_123');
  });

  it('returns null when there are no replayable conversation messages', () => {
    const item = buildConversationTranscriptSystemItem([
      { type: 'reasoning', id: 'rs_only' },
    ] as AgentInputItem[]);

    expect(item).toBeNull();
  });
});
