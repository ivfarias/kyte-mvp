import type { AgentInputItem } from '@openai/agents';
import type { ApiMessage, SessionDTO } from '../../infrastructure/external/clients/conversation/ConversationHistoryApiClient.js';
import { ensureIsoTimestamp, type IsoLike } from '../utils/apiPayloads.js';

export interface ConversationMessageMetadata {
  cartId?: string | null;
  customerId?: string | null;
  aid?: string | null;
  language?: string | null;
  checkoutState?: string | null;
  [key: string]: unknown;
}

export interface ConversationMessage {
  role: 'user' | 'assistant';
  text: string;
  timestamp?: IsoLike;
  metadata?: ConversationMessageMetadata;
}

function extractMetadata(entry: any): ConversationMessageMetadata | undefined {
  const raw = entry?.metadata ?? entry?.message?.metadata;
  if (!raw || typeof raw !== 'object') return undefined;
  const metadata: ConversationMessageMetadata = {};
  const assign = (key: keyof ConversationMessageMetadata, value: unknown) => {
    if (typeof value === 'string' && value.trim()) {
      metadata[key] = value.trim();
    } else if (value !== undefined) {
      metadata[key] = value as any;
    }
  };
  assign('cartId', raw.cartId ?? raw.cart_id);
  assign('customerId', raw.customerId ?? raw.customer_id);
  assign('aid', raw.aid);
  assign('language', raw.language);
  assign('checkoutState', raw.checkoutState ?? raw.checkout_state);
  const keys = Object.keys(raw);
  for (const key of keys) {
    if (!(key in metadata)) {
      metadata[key] = raw[key];
    }
  }
  return metadata;
}

function toConversationMessage(item: AgentInputItem | null | undefined): ConversationMessage | null {
  if (!item) return null;
  const entry = item as any;
  const type = entry?.type ?? 'message';
  if (type !== 'message') return null;

  const role = entry?.role;
  if (role !== 'user' && role !== 'assistant') return null;

  const content = entry?.content;
  let text: string | undefined;
  if (typeof content === 'string') {
    text = content;
  } else if (content && typeof content?.text === 'string') {
    text = content.text;
  } else if (Array.isArray(content)) {
    const parts = content
      .map((part: any) => {
        if (typeof part?.text === 'string') return part.text.trim();
        if (typeof part === 'string') return part.trim();
        return undefined;
      })
      .filter((value): value is string => Boolean(value && value.length > 0));
    if (parts.length > 0) {
      text = parts.join(' ');
    }
  }

  const trimmed = text?.trim();
  if (!trimmed) return null;

  const metadata = extractMetadata(entry);

  return {
    role,
    text: trimmed,
    timestamp: entry?.timestamp as IsoLike,
    ...(metadata ? { metadata } : {}),
  };
}

export function agentItemsToConversationMessages(history: AgentInputItem[]): ConversationMessage[] {
  const out: ConversationMessage[] = [];
  for (const item of history) {
    const normalized = toConversationMessage(item);
    if (normalized) {
      out.push(normalized);
    }
  }
  return out;
}

export function agentItemsToApiTurns(history: AgentInputItem[]): ApiMessage[] {
  return agentItemsToConversationMessages(history).map((message) => ({
    role: message.role,
    message: message.text,
    content: message.text,
    timestamp: ensureIsoTimestamp(message.timestamp),
    type: 'message',
    metadata: message.metadata,
  }));
}

export function apiSessionToAgentItems(session: SessionDTO): AgentInputItem[] {
  const msgs = session.messages || [];
  const out: AgentInputItem[] = [];
  for (const m of msgs) {
    const partType = m.role === 'user' ? 'input_text' : 'output_text';
    out.push({
      type: 'message',
      role: m.role,
      content: [{ type: partType, text: m.content }],
      metadata: m.metadata,
    } as any);
  }
  return out;
}

export function isConversationMessage(item: AgentInputItem | null | undefined): boolean {
  return toConversationMessage(item) !== null;
}

/**
 * Returns true for items that must be preserved in the SDK context window.
 * Reasoning models return paired reasoning+message items; sending a message
 * without its required reasoning item causes a 400 error.
 */
export function isSDKContextItem(item: AgentInputItem | null | undefined): boolean {
  if (!item) return false;
  const type = String((item as any)?.type ?? 'message').toLowerCase();
  return type === 'message' || type === 'reasoning' || type === 'reasoning_text';
}
