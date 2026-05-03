import type { Agent } from '@openai/agents';
import { config } from '../../shared/config/config.js';
import { startEventObservation, startToolObservation, endObservation, type ObservationHandle } from '../../infrastructure/langfuse/observability.js';
import { registerAgentLifecycleObservers, resolveLifecycleToolCallId } from './lifecycleInstrumentation.js';

const instrumentedAgents = new WeakSet<Agent>();

const CUSTOM_TOOL_DETAILS: Record<string, { sourcePath: string }> = {
  get_user_profile: { sourcePath: 'src/tools/profile/userProfile.tool.ts' },
  update_user_profile: { sourcePath: 'src/tools/profile/updateUserProfile.tool.ts' },
};

function safeObservationKey(details: any, fallback: string): string {
  return resolveLifecycleToolCallId(undefined, details) ?? fallback;
}

export function instrumentAgentForLangfuse(agent: Agent | undefined, metadata: { agentId: string; agentName?: string }) {
  if (!agent || instrumentedAgents.has(agent) || !config.langfuse.enabled) return;
  instrumentedAgents.add(agent);

  const activeToolObservations = new Map<string, ObservationHandle>();

  registerAgentLifecycleObservers(agent, {
    onToolStart: ({ toolName, tool, details }) => {
      try {
        const fallbackKey = `${metadata.agentId}:default`;
        const key = safeObservationKey(details, fallbackKey);
        if (activeToolObservations.has(key)) return;
        const toolInfo = CUSTOM_TOOL_DETAILS[toolName];
        const detailsAny = details as any;
        const args = detailsAny?.toolCall?.function?.arguments ?? detailsAny?.arguments ?? null;
        const observation = startToolObservation('agent_tool', {
          input: config.langfuse.captureMessageBodies ? { arguments: args } : { redacted: true },
          metadata: {
            agentId: metadata.agentId,
            agentName: metadata.agentName ?? metadata.agentId,
            toolName,
            toolCallId: key,
            toolDescription: (tool as { description?: unknown } | undefined)?.description ?? (detailsAny?.tool ?? detailsAny?.toolCall)?.description,
            toolSourcePath: toolInfo?.sourcePath,
            toolKind: toolInfo ? 'custom' : 'external',
          },
        });
        activeToolObservations.set(key, observation);
      } catch { }
    },
    onToolEnd: ({ toolName, tool, result, details }) => {
      try {
        const fallbackKey = `${metadata.agentId}:default`;
        const key = safeObservationKey(details, fallbackKey);
        const observation = activeToolObservations.get(key);
        if (!observation) return;
        const toolInfo = CUSTOM_TOOL_DETAILS[toolName];
        const detailsAny = details as any;
        const outputPayload = config.langfuse.captureMessageBodies
          ? { result }
          : { redacted: true };
        endObservation(observation, {
          output: outputPayload,
          metadata: {
            status: 'completed',
            toolName,
            toolCallId: key,
            toolDescription: (tool as { description?: unknown } | undefined)?.description ?? (detailsAny?.tool ?? detailsAny?.toolCall)?.description,
            toolSourcePath: toolInfo?.sourcePath,
            toolKind: toolInfo ? 'custom' : 'external',
          },
        });
        activeToolObservations.delete(key);
      } catch { }
    },
    onToolError: ({ toolName, tool, error, details }) => {
      try {
        const fallbackKey = `${metadata.agentId}:default`;
        const key = safeObservationKey(details, fallbackKey);
        const observation = activeToolObservations.get(key);
        if (!observation) return;
        const toolInfo = CUSTOM_TOOL_DETAILS[toolName];
        const detailsAny = details as any;
        endObservation(observation, {
          output: { redacted: true },
          metadata: {
            status: 'error',
            toolName,
            toolCallId: key,
            errorName: error instanceof Error ? error.name : 'unknown',
            toolDescription: (tool as { description?: unknown } | undefined)?.description ?? (detailsAny?.tool ?? detailsAny?.toolCall)?.description,
            toolSourcePath: toolInfo?.sourcePath,
            toolKind: toolInfo ? 'custom' : 'external',
          },
        });
        activeToolObservations.delete(key);
      } catch { }
    },
    onHandoff: ({ toAgentName, input }) => {
      try {
        const observation = startEventObservation('agent_handoff', {
          input: config.langfuse.captureMessageBodies ? { handoffInput: input } : { redacted: true },
          metadata: {
            fromAgent: metadata.agentId,
            toAgent: toAgentName,
          },
        });
        endObservation(observation);
      } catch { }
    },
  });
}
