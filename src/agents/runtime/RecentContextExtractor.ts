import type { AgentInputItem } from '@openai/agents';

import {
  extractTextContent,
  windowReplayableMessageHistoryByCount,
} from '../../shared/utils/history.js';

const DEFAULT_MAX_TURNS = 3;

export function extractRecentContext(
  history: readonly unknown[],
  maxTurns: number = DEFAULT_MAX_TURNS
): string {
  const recent = windowReplayableMessageHistoryByCount(
    history as AgentInputItem[],
    maxTurns * 2
  );

  return recent
    .map((item) => {
      const entry = item as { role?: unknown; content?: unknown };
      const prefix = entry.role === 'user' ? 'User' : 'Assistant';
      const text = extractTextContent(entry.content);
      return text ? `${prefix}: ${text}` : '';
    })
    .filter(Boolean)
    .join('\n');
}
