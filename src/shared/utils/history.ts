import type { AgentInputItem } from '@openai/agents';

const TOOL_TYPES = new Set([
  'tool_call', 'tool-call', 'toolcall',
  'tool_result', 'tool-output', 'tool_output',
  'function_call', 'function-call', 'functioncall',
  'function_call_result',
]);

function itemType(item: AgentInputItem): string {
  return String((item as { type?: unknown })?.type || '').toLowerCase();
}

function itemRole(item: AgentInputItem): string {
  return String((item as { role?: unknown })?.role || '').toLowerCase();
}

function isReasoningOrMessage(item: AgentInputItem): boolean {
  const t = itemType(item);
  if (t === 'reasoning') return true;
  return t === 'message' && (itemRole(item) === 'user' || itemRole(item) === 'assistant');
}

function fallbackFilter(items: AgentInputItem[]): AgentInputItem[] {
  return (items || []).filter((item) => !TOOL_TYPES.has(itemType(item)) && isReasoningOrMessage(item));
}

const MAX_REASONING_ITEMS_IN_HISTORY = 2;

function capReasoningItems(items: AgentInputItem[]): AgentInputItem[] {
  const reasoningCount = items.filter((item) => itemType(item) === 'reasoning').length;
  if (reasoningCount <= MAX_REASONING_ITEMS_IN_HISTORY) return items;

  let dropped = 0;
  const excess = reasoningCount - MAX_REASONING_ITEMS_IN_HISTORY;
  return items.filter((item) => {
    if (itemType(item) !== 'reasoning') return true;
    if (dropped < excess) { dropped++; return false; }
    return true;
  });
}

export function filterHistoryForModel(items: AgentInputItem[] | null | undefined): AgentInputItem[] {
  if (!items || !Array.isArray(items) || items.length === 0) return [];

  // Use fallbackFilter for tool removal (preserves reasoning items correctly,
  // unlike removeAllTools which strips ALL reasoning whenever tool calls are present).
  // Then cap reasoning to MAX_REASONING_ITEMS_IN_HISTORY.
  const filtered = fallbackFilter(items);
  return capReasoningItems(filtered);
}

export function windowHistoryByMessageCount(
  items: AgentInputItem[] | null | undefined,
  maxMessages: number
): AgentInputItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  if (!Number.isFinite(maxMessages) || maxMessages <= 0) return [];
  if (items.length <= maxMessages) return items;
  return items.slice(-Math.trunc(maxMessages));
}

function isMessage(item: AgentInputItem): boolean {
  return itemType(item) === 'message' && (itemRole(item) === 'user' || itemRole(item) === 'assistant');
}

function messagesOnlyFilter(items: AgentInputItem[] | null | undefined): AgentInputItem[] {
  return (items || []).filter(isMessage);
}

export function windowReplayableMessageHistoryByCount(
  items: AgentInputItem[] | null | undefined,
  maxMessages: number
): AgentInputItem[] {
  return windowHistoryByMessageCount(messagesOnlyFilter(items), maxMessages);
}

export function extractTextContent(content: unknown): string {
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part: any) => {
        if (typeof part?.text === 'string') return part.text.trim();
        if (typeof part === 'string') return part.trim();
        return '';
      })
      .filter(Boolean)
      .join(' ')
      .trim();
  }
  if (content && typeof (content as { text?: unknown }).text === 'string') {
    return String((content as { text?: unknown }).text).trim();
  }
  return '';
}

export function buildConversationTranscriptSystemItem(
  items: AgentInputItem[] | null | undefined,
  maxMessages = 8
): AgentInputItem | null {
  const history = windowReplayableMessageHistoryByCount(items ?? [], maxMessages);
  if (history.length === 0) return null;

  const lines = history
    .map((item) => {
      const entry = item as { type?: unknown; role?: unknown; content?: unknown };
      if (itemType(item) !== 'message') return '';
      const role = itemRole(item);
      if (role !== 'user' && role !== 'assistant') return '';
      const text = extractTextContent(entry.content);
      if (!text) return '';
      const speaker = role === 'user' ? 'User' : 'Assistant';
      return `${speaker}: ${text}`;
    })
    .filter(Boolean);

  if (lines.length === 0) return null;

  return {
    type: 'message',
    role: 'system',
    content: `Previous conversation transcript for continuity:\n${lines.join('\n')}`,
  } as AgentInputItem;
}
