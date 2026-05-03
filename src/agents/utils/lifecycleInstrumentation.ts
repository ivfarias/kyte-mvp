import { Agent } from '@openai/agents';
import { normalizeToolCallId } from '../../shared/utils/apiPayloads.js';

export interface AgentLifecycleSink {
  onToolStart?(payload: { toolName: string; tool?: unknown; details?: unknown }): void;
  onToolEnd?(payload: { toolName: string; tool?: unknown; result?: unknown; details?: unknown }): void;
  onToolError?(payload: { toolName: string; tool?: unknown; error: unknown; details?: unknown }): void;
  onHandoff?(payload: { toAgentName: string; input?: unknown }): void;
}

const agentLifecycleSinks = new WeakMap<Agent, Set<AgentLifecycleSink>>();
export const INTERNAL_AGENT_TOOL_ERROR_EVENT = 'agent_tool_error';

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function firstNonEmptyString(candidates: unknown[]): string | null {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      return candidate;
    }
  }
  return null;
}

export function resolveLifecycleToolMetadata(
  tool: unknown,
  details: unknown
): { toolName: string | null; toolCallId: string | null } {
  try {
    const toolRecord = asRecord(tool);
    const detailsRecord = asRecord(details);
    const rawItemRecord = asRecord(detailsRecord?.rawItem);
    const toolCallRecord =
      asRecord(detailsRecord?.toolCall) ??
      asRecord(detailsRecord?.tool_call) ??
      asRecord(rawItemRecord?.toolCall) ??
      asRecord(rawItemRecord?.tool_call);
    const functionRecord = asRecord(toolCallRecord?.function);
    const nestedToolRecord = asRecord(toolCallRecord?.tool);

    const toolName = firstNonEmptyString([
      toolRecord?.name,
      rawItemRecord?.name,
      functionRecord?.name,
      nestedToolRecord?.name,
      toolCallRecord?.tool_name,
      toolCallRecord?.name,
      detailsRecord?.name,
    ]);

    const toolCallId = firstNonEmptyString([
      toolCallRecord?.callId,
      toolCallRecord?.call_id,
      toolCallRecord?.id,
      detailsRecord?.toolCallId,
      detailsRecord?.tool_call_id,
      detailsRecord?.callId,
      detailsRecord?.call_id,
      detailsRecord?.id,
      rawItemRecord?.toolCallId,
      rawItemRecord?.tool_call_id,
      rawItemRecord?.callId,
      rawItemRecord?.call_id,
      rawItemRecord?.id,
    ]);

    return {
      toolName,
      toolCallId: normalizeToolCallId(toolCallId),
    };
  } catch {
    return {
      toolName: null,
      toolCallId: null,
    };
  }
}

export function resolveLifecycleToolName(tool: unknown, details: unknown): string {
  return resolveLifecycleToolMetadata(tool, details).toolName ?? 'unknown_tool';
}

export function resolveLifecycleToolCallId(tool: unknown, details: unknown): string | null {
  return resolveLifecycleToolMetadata(tool, details).toolCallId;
}

/**
 * Explicit exception boundary for SDK internals.
 *
 * `agent_tool_error` is not exposed in public Agent hook typings in the
 * installed SDK version, but we still consume it for error observability.
 * Keep all undocumented event usage inside this helper so public lifecycle
 * hooks remain clean elsewhere.
 */
export function registerInternalToolErrorObserver(
  agent: Agent,
  onToolError: (payload: { toolName: string; tool?: unknown; error: unknown; details?: unknown }) => void
): void {
  agent.on(INTERNAL_AGENT_TOOL_ERROR_EVENT as any, (_context: any, tool: any, error: any, details: any) => {
    const toolName = resolveLifecycleToolName(tool, details);
    onToolError({ toolName, tool, error, details });
  });
}

export function registerAgentLifecycleObservers(
  agent: Agent | null | undefined,
  sink: AgentLifecycleSink
): void {
  if (!agent) return;

  let sinks = agentLifecycleSinks.get(agent);
  if (!sinks) {
    sinks = new Set<AgentLifecycleSink>();
    agentLifecycleSinks.set(agent, sinks);

    agent.on('agent_tool_start', (_context, tool, details) => {
      const toolName = resolveLifecycleToolName(tool, details);
      sinks?.forEach((s) => s.onToolStart?.({ toolName, tool, details }));
    });

    agent.on('agent_tool_end', (_context, tool, result, details) => {
      const toolName = resolveLifecycleToolName(tool, details);
      sinks?.forEach((s) => s.onToolEnd?.({ toolName, tool, result, details }));
    });

    registerInternalToolErrorObserver(agent, ({ toolName, tool, error, details }) => {
      sinks?.forEach((s) => s.onToolError?.({ toolName, tool, error, details }));
    });

    agent.on('agent_handoff', (_context, toAgent) => {
      const toAgentRecord = asRecord(toAgent);
      const toAgentName = firstNonEmptyString([
        toAgentRecord?.id,
        toAgentRecord?.name,
      ]) ?? 'unknown_agent';
      sinks?.forEach((s) => s.onHandoff?.({ toAgentName }));
    });
  }

  sinks.add(sink);
}
