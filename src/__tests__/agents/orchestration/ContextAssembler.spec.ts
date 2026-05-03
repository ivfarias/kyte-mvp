import { describe, expect, it } from 'vitest';
import type { AgentInputItem } from '@openai/agents';

import { ContextAssembler } from '../../../agents/orchestration/ContextAssembler.js';

function readTextContent(item: AgentInputItem): string {
  if (item.type !== 'message' || typeof item.content !== 'string') {
    throw new Error('Expected message item with string content');
  }
  return item.content;
}

describe('ContextAssembler', () => {
  it('returns a 12-message window and includes memory and ltm fragments', () => {
    const messages = Array.from({ length: 15 }, (_, index) => ({
      type: 'message',
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: `message-${index + 1}`,
    })) as AgentInputItem[];

    const assembler = new ContextAssembler();
    const result = assembler.assemble({
      history: messages,
      memory: 'favorite_category=coffee',
      ltmEntries: 'profile-memory-1',
    });

    expect(result.history).toHaveLength(12);
    expect(readTextContent(result.history[0])).toBe('message-4');
    expect(readTextContent(result.history[11])).toBe('message-15');
    expect(result.memory).toBe('favorite_category=coffee');
    expect(result.ltmEntries).toBe('profile-memory-1');
  });

  it('accepts custom history window size', () => {
    const messages = Array.from({ length: 6 }, (_, index) => ({
      type: 'message',
      role: 'user',
      content: `message-${index + 1}`,
    })) as AgentInputItem[];

    const assembler = new ContextAssembler(3);
    const result = assembler.assemble({ history: messages });

    expect(result.history).toHaveLength(3);
    expect(readTextContent(result.history[0])).toBe('message-4');
    expect(readTextContent(result.history[2])).toBe('message-6');
    expect(result.memory).toBe('');
    expect(result.ltmEntries).toBe('');
  });

  it('handles empty history array', () => {
    const assembler = new ContextAssembler();
    const result = assembler.assemble({ history: [] });
    expect(result.history).toHaveLength(0);
    expect(result.memory).toBe('');
    expect(result.ltmEntries).toBe('');
  });

  it('handles undefined memory and ltmEntries', () => {
    const messages = [{ type: 'message', role: 'user', content: 'hello' }] as AgentInputItem[];
    const assembler = new ContextAssembler();
    const result = assembler.assemble({ history: messages });
    expect(result.history).toHaveLength(1);
    expect(result.memory).toBe('');
    expect(result.ltmEntries).toBe('');
  });

  it('handles null memory', () => {
    const messages = [{ type: 'message', role: 'user', content: 'hello' }] as AgentInputItem[];
    const assembler = new ContextAssembler();
    const result = assembler.assemble({ history: messages, memory: null, ltmEntries: 'ltm' });
    expect(result.memory).toBe('');
    expect(result.ltmEntries).toBe('ltm');
  });

  it('handles null ltmEntries', () => {
    const messages = [{ type: 'message', role: 'user', content: 'hello' }] as AgentInputItem[];
    const assembler = new ContextAssembler();
    const result = assembler.assemble({ history: messages, memory: 'mem', ltmEntries: null });
    expect(result.memory).toBe('mem');
    expect(result.ltmEntries).toBe('');
  });

  it('assemble returns history with correct item types (AgentInputItem)', () => {
    const messages = [
      { type: 'message', role: 'user', content: 'hello' },
      { type: 'message', role: 'assistant', content: 'hi there' },
    ] as AgentInputItem[];
    const assembler = new ContextAssembler();
    const result = assembler.assemble({ history: messages });
    expect(result.history).toHaveLength(2);
    expect(result.history[0].type).toBe('message');
    expect(result.history[1].type).toBe('message');
  });

  it('assemble result has all required fields: history, memory, ltmEntries', () => {
    const assembler = new ContextAssembler();
    const result = assembler.assemble({});
    expect(result).toHaveProperty('history');
    expect(result).toHaveProperty('memory');
    expect(result).toHaveProperty('ltmEntries');
    expect(Array.isArray(result.history)).toBe(true);
    expect(typeof result.memory).toBe('string');
    expect(typeof result.ltmEntries).toBe('string');
  });

  it('history items maintain their role field (user/assistant distinction)', () => {
    const messages = [
      { type: 'message', role: 'user', content: 'hello' },
      { type: 'message', role: 'assistant', content: 'hi there' },
      { type: 'message', role: 'user', content: 'how are you' },
    ] as AgentInputItem[];
    const assembler = new ContextAssembler();
    const result = assembler.assemble({ history: messages });
    expect((result.history[0] as { role: string }).role).toBe('user');
    expect((result.history[1] as { role: string }).role).toBe('assistant');
    expect((result.history[2] as { role: string }).role).toBe('user');
  });

  it('handles single message in history', () => {
    const messages = [{ type: 'message', role: 'user', content: 'only one' }] as AgentInputItem[];
    const assembler = new ContextAssembler();
    const result = assembler.assemble({ history: messages });
    expect(result.history).toHaveLength(1);
    expect(readTextContent(result.history[0])).toBe('only one');
  });

  it('handles exactly window-size messages', () => {
    const messages = Array.from({ length: 12 }, (_, index) => ({
      type: 'message',
      role: 'user',
      content: `msg-${index + 1}`,
    })) as AgentInputItem[];
    const assembler = new ContextAssembler();
    const result = assembler.assemble({ history: messages });
    expect(result.history).toHaveLength(12);
    expect(readTextContent(result.history[0])).toBe('msg-1');
    expect(readTextContent(result.history[11])).toBe('msg-12');
  });

  it('window size of 1 returns only the last message', () => {
    const messages = [
      { type: 'message', role: 'user', content: 'first' },
      { type: 'message', role: 'assistant', content: 'second' },
      { type: 'message', role: 'user', content: 'last' },
    ] as AgentInputItem[];
    const assembler = new ContextAssembler(1);
    const result = assembler.assemble({ history: messages });
    expect(result.history).toHaveLength(1);
    expect(readTextContent(result.history[0])).toBe('last');
  });
});
