import { Agent, type AgentInputItem, type RunItem, type Session } from '@openai/agents';
import { user } from '@openai/agents-core';
import chalk from 'chalk';
import { filterHistoryForModel } from '../../shared/utils/history.js';
import { formatOneSentence } from '../../shared/utils/formatting.js';
import { runWithPolicies } from '../core/runWithPolicies.js';
import { config } from '../../shared/config/config.js';
import { registerAgentLifecycleObservers } from './lifecycleInstrumentation.js';
import { type AgentSetup, type DevSessionCollector, getActiveCollector } from './DevSessionCollector.js';

const DEV_HOOK_PREFIX = chalk.bold.magenta('[DEV][hooks]');
const DEV_PREFIX = chalk.bold.cyan('[DEV]');

const TOOL_FORWARD = chalk.cyan('→');
const TOOL_BACK = chalk.green('←');
const TOOL_FAIL = chalk.red('✖');
const HANDOFF_FORWARD = chalk.yellow('↪');

const registeredAgents = new Set<Agent>();
const collectorRegistrations = new WeakSet<Agent>();

type AgentMeta = { name: string; toolNames: string[]; systemPrompt: string };

function resolveAgentMeta(agent: Agent): AgentMeta {
  const a = agent as { name?: unknown; tools?: unknown; instructions?: unknown };
  const name = typeof a.name === 'string' && a.name ? a.name : 'unknown';
  const toolNames = Array.isArray(a.tools)
    ? (a.tools as { name?: unknown }[]).map((t) => (typeof t.name === 'string' ? t.name : '?'))
    : [];
  const systemPrompt = typeof a.instructions === 'string' ? a.instructions : '<dynamic>';
  return { name, toolNames, systemPrompt };
}

function wireCollectorToAgent(agent: Agent, collector: DevSessionCollector): void {
  if (collectorRegistrations.has(agent)) return;
  collectorRegistrations.add(agent);
  const toolStartTimes = new Map<string, number>();
  registerAgentLifecycleObservers(agent, {
    onToolStart: ({ toolName }) => {
      toolStartTimes.set(toolName, Date.now());
    },
    onToolEnd: ({ toolName, result, details }) => {
      const startMs = toolStartTimes.get(toolName);
      const durationMs = startMs !== undefined ? Date.now() - startMs : 0;
      toolStartTimes.delete(toolName);
      collector.recordToolCall(toolName, details, result, durationMs, true);
    },
    onToolError: ({ toolName, error, details }) => {
      const startMs = toolStartTimes.get(toolName);
      const durationMs = startMs !== undefined ? Date.now() - startMs : 0;
      toolStartTimes.delete(toolName);
      collector.recordToolCall(toolName, details, null, durationMs, false);
      collector.recordError(toolName, error);
    },
  });
}

function toPreview(value: unknown): string {
  try {
    if (value === undefined || value === null) return '';
    if (typeof value === 'string') return formatOneSentence(value.slice(0, 160));
    if (typeof value === 'object') return JSON.stringify(value).slice(0, 160);
    return String(value).slice(0, 160);
  } catch {
    return '';
  }
}

export function ensureLifecycleLogging(agent: Agent | null | undefined): void {
  if (!agent || registeredAgents.has(agent)) return;

  const toolStartTimes = new Map<string, number>();

  registerAgentLifecycleObservers(agent, {
    onToolStart: ({ toolName, details }) => {
      toolStartTimes.set(toolName, Date.now());
      let argsSuffix = '';
      try {
        if (details !== undefined && details !== null) {
          const raw = typeof details === 'string' ? details : JSON.stringify(details);
          const preview = raw.slice(0, 120);
          argsSuffix = chalk.dim(`  args=${preview}`);
        }
      } catch { /* noop */ }
      console.log(`${DEV_HOOK_PREFIX} ${chalk.bold.white('Tool')} ${TOOL_FORWARD} ${chalk.bold(toolName)}${argsSuffix}`);
    },
    onToolEnd: ({ toolName, result }) => {
      const startTime = toolStartTimes.get(toolName);
      const durationMs = startTime !== undefined ? Date.now() - startTime : undefined;
      toolStartTimes.delete(toolName);
      const preview = toPreview(result);
      const resultSuffix = preview ? chalk.dim(`  result=${preview}`) : '';
      const durationSuffix = durationMs !== undefined ? chalk.dim(` [${durationMs}ms]`) : '';
      console.log(`${DEV_HOOK_PREFIX} ${chalk.bold.white('Tool')} ${TOOL_BACK} ${chalk.bold(toolName)}${resultSuffix}${durationSuffix}`);
    },
    onToolError: ({ toolName, error }) => {
      const startTime = toolStartTimes.get(toolName);
      const durationMs = startTime !== undefined ? Date.now() - startTime : undefined;
      toolStartTimes.delete(toolName);
      const message = error instanceof Error ? error.message : String(error ?? '');
      const durationSuffix = durationMs !== undefined ? chalk.dim(` [${durationMs}ms]`) : '';
      console.log(`${DEV_HOOK_PREFIX} ${chalk.bold.white('Tool')} ${TOOL_FAIL} ${chalk.bold(toolName)}  ${chalk.red(message)}${durationSuffix}`);
    },
    onHandoff: ({ toAgentName }) => {
      console.log(`${DEV_HOOK_PREFIX} ${chalk.bold.yellow('Handoff')} ${HANDOFF_FORWARD} ${chalk.bold(toAgentName)}`);
    },
  });

  registeredAgents.add(agent);
}

export function printTurnHeader(
  agent: Agent,
  opts: { attemptNumber: number; maxTurns: number; tracingEnabled: boolean }
): void {
  if (!opts.tracingEnabled) return;

  const dividerLine = chalk.dim('─────────────────────────────────────────────────────────');
  const turnDivider = chalk.dim(`─── Turn ${opts.attemptNumber} / ${opts.maxTurns} ──────────────────────────────`);

  const { name, toolNames, systemPrompt } = resolveAgentMeta(agent);
  const toolsStr = toolNames.length === 0
    ? 'none'
    : toolNames.length > 4
      ? `${toolNames.slice(0, 4).join(', ')} (+${toolNames.length - 4} more)`
      : toolNames.join(', ');
  const promptStr = systemPrompt === '<dynamic>' ? '<dynamic>' : `"${systemPrompt.slice(0, 120)}..."`;

  console.log(`${DEV_PREFIX} ${turnDivider}`);
  console.log(`${DEV_PREFIX} Agent:     ${name}`);
  console.log(`${DEV_PREFIX} Tools:     ${toolsStr}`);
  console.log(`${DEV_PREFIX} Prompt:    ${promptStr}`);
  console.log(`${DEV_PREFIX} ${dividerLine}`);
}

export function previewHistoryForDevTerminal(
  enabled: boolean,
  priorWindow: AgentInputItem[]
): void {
  if (!enabled) return;
  try {
    const sanitized = filterHistoryForModel(priorWindow || []);
    const show = sanitized.slice(-3);
    console.log('[DEV] Loaded history items (last 3):');
    for (let i = 0; i < show.length; i += 1) {
      const it = show[i] as { role?: unknown; type?: unknown; content?: unknown };
      const role = it?.role || it?.type;
      const text = Array.isArray(it?.content)
        ? (
          (it.content.find((c) => {
            const part = c as { type?: unknown };
            return typeof part.type === 'string' && part.type.includes('text');
          }) as { text?: unknown } | undefined)?.text || ''
        )
        : (typeof it?.content === 'string' ? it.content : '');
      const preview = toPreview(text);
      const index = (priorWindow as AgentInputItem[]).length - show.length + i + 1;
      console.log(`#${index} ${String(role)}: ${preview}`);
    }
  } catch { /* noop */ }
}

type RunWithDevTerminalOptions = {
  agent: Agent;
  input: AgentInputItem[] | string;
  agentContext: Record<string, unknown>;
  maxTurns: number;
  previousResponseId?: string;
  session?: Session;
  lifecycleLoggingEnabled: boolean;
  logger: { warn?: (msg: string) => void };
  originalMessage: string;
};

function toFinalText(output: unknown): string {
  if (typeof output === 'string') return output.trim();
  return String(output ?? '').trim();
}

export async function runAgentWithDevTerminalSupport({
  agent,
  input,
  agentContext,
  maxTurns,
  previousResponseId,
  session,
  lifecycleLoggingEnabled,
  logger,
  originalMessage,
}: RunWithDevTerminalOptions): Promise<{ history: AgentInputItem[]; finalText: string; lastResponseId?: string; newItems: RunItem[] }> {
  const contextMeta = agentContext as { requestId?: unknown; sessionId?: unknown };
  const requestId = typeof contextMeta.requestId === 'string' ? contextMeta.requestId : undefined;
  const sessionId = typeof contextMeta.sessionId === 'string' ? contextMeta.sessionId : undefined;
  const resolvedLatestUserMessage =
    agentContext?.latestUserMessage ?? (typeof originalMessage === 'string' ? originalMessage : '');

  const collector = getActiveCollector();
  if (collector) {
    wireCollectorToAgent(agent, collector);
    if (!collector.isSetupRecorded()) {
      const { toolNames, systemPrompt } = resolveAgentMeta(agent);
      const setup: AgentSetup = {
        startedAt: new Date().toISOString(),
        userId: typeof (agentContext as { userId?: unknown }).userId === 'string'
          ? (agentContext as { userId: string }).userId
          : '',
        sessionId: sessionId ?? '',
        model: config.openai.model,
        maxTurns,
        tools: toolNames,
        systemPrompt,
      };
      collector.recordAgentSetup(setup);
    }
  }

  type RunOnceResult = Awaited<ReturnType<typeof runWithPolicies>>;

  const runOnce = async (
    nextInput: AgentInputItem[] | string,
    nextContext: Record<string, unknown>
  ): Promise<RunOnceResult> =>
    runWithPolicies({
      agent,
      input: nextInput,
      context: nextContext,
      maxTurns,
      runTimeoutMs: config.openai.runTimeoutMs,
      requestId,
      sessionId,
      session,
      previousResponseId,
    });

  if (lifecycleLoggingEnabled) {
    ensureLifecycleLogging(agent);
  }

  let history: AgentInputItem[] = [];
  let finalText = '';
  let lastResponseId: string | undefined;
  let newItems: RunItem[] = [];
  let attemptNumber = 1;
  const runContext = {
    ...agentContext,
    latestUserMessage: resolvedLatestUserMessage,
  };

  try {
    printTurnHeader(agent, { attemptNumber, maxTurns, tracingEnabled: config.tracingEnabled });
    attemptNumber += 1;
    const result = await runOnce(input, runContext);
    history = result.history || [];
    finalText = toFinalText(result.finalOutput);
    lastResponseId = result.lastResponseId;
    newItems = result.newItems || [];
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error ?? '');
    if (/container is expired/i.test(message)) {
      logger?.warn?.('Expired container in history; retrying with latest user input and existing session context');
      printTurnHeader(agent, { attemptNumber, maxTurns, tracingEnabled: config.tracingEnabled });
      attemptNumber += 1;
      const result = await runOnce([user(originalMessage)], runContext);
      history = result.history || [];
      finalText = toFinalText(result.finalOutput);
      lastResponseId = result.lastResponseId;
      newItems = result.newItems || [];
    } else {
      throw error;
    }
  }

  return { history, finalText, lastResponseId, newItems };
}
