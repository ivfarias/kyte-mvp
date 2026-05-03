import type { AgentInputItem } from '@openai/agents';
import chalk from 'chalk';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { KYTE_COLORS } from '../../shared/utils/logging.js';
import { safeStringify } from '../../shared/utils/safeJson.js';
import type { TurnAnalysis, RuntimeSelection } from '../runtime/types.js';

type MessageEntry = {
  role: 'user' | 'agent';
  text: string;
  at: string;           // ISO timestamp
  durationMs?: number;  // only for agent messages
};

type ToolCallEntry = {
  name: string;
  args: unknown;
  result: unknown;
  durationMs: number;
  success: boolean;
  at: string;
};

type ErrorEntry = {
  source: string;
  message: string;
  stack: string;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
};

export type AgentSetup = {
  startedAt: string;
  userId: string;
  sessionId: string;
  model: string;
  maxTurns: number;
  tools: string[];
  systemPrompt: string;  // full, no truncation
};

export type RunError = {
  name: string;
  message: string;
  stack?: string;
};

export type RuntimeTurnEntry = {
  requestId: string;
  locale: string;
  latestUserMessage: string;
  rawInputTurns?: AgentInputItem[];   // prior conversation window passed to agent
  modelInputSnapshot?: Array<Record<string, unknown>>; // JSON-safe clone of actual model input
  deterministicRenderer: RuntimeSelection['deterministicRenderer'];
  activeBundles: RuntimeSelection['activeBundles'];
  exposedToolNames: string[];
  resolvedSkillIds: string[];
  compiledContracts?: string;         // the system prompt / contract block compiled for this turn
  promptSource: RuntimeSelection['promptSource'];
  toolCalls?: AgentInputItem[];       // tool calls made during this turn
  toolResults?: AgentInputItem[];     // tool results produced during this turn
  finalOutput?: string;              // final text output for this turn
  runError?: RunError;               // error captured when the model run fails completely
  transientErrors?: RunError[];      // errors that were retried and recovered — run succeeded
  turnAnalysis: TurnAnalysis;
  runtimeSelection: RuntimeSelection;
  at?: string;
};

type RuntimeTurnCompletion = Pick<
  RuntimeTurnEntry,
  'compiledContracts' | 'rawInputTurns' | 'modelInputSnapshot' | 'toolCalls' | 'toolResults' | 'finalOutput' | 'runError' | 'transientErrors'
>;

const palette = {
  divider: chalk.hex(KYTE_COLORS.divider),
  accent:  chalk.hex(KYTE_COLORS.accent),
  text:    chalk.hex(KYTE_COLORS.text),
  warn:    chalk.hex(KYTE_COLORS.warn),
  error:   chalk.hex(KYTE_COLORS.error),
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Format total milliseconds as "Xm Ys". */
function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${seconds}s`;
}

/** Format a Date as "YYYY-MM-DD HH:MM:SS". */
function formatDateTime(d: Date): string {
  return (
    `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ` +
    `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
  );
}

/** Return elapsed time from sessionStart to eventAt as "[MM:SS]". */
function relativeTimestamp(sessionStart: Date, eventAt: string): string {
  const diffMs = new Date(eventAt).getTime() - sessionStart.getTime();
  const totalSeconds = Math.max(0, Math.floor(diffMs / 1000));
  const mm = Math.floor(totalSeconds / 60);
  const ss = totalSeconds % 60;
  return `[${pad2(mm)}:${pad2(ss)}]`;
}

/** Truncate a string to maxLen, appending "…" if truncated. */
function truncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen - 1) + '…';
}

/**
 * Produces a JSON-safe deep clone of an AgentInputItem array (or a plain string message).
 * Unlike safeStringify, this does not replace circular refs with "[Circular]" strings —
 * AgentInputItem objects are plain data by design and should not contain cycles.
 */
export function cloneInputItems(input: AgentInputItem[] | string): Array<Record<string, unknown>> {
  const items: unknown[] = typeof input === 'string'
    ? [{ role: 'user', content: input }]
    : input;
  try {
    return JSON.parse(JSON.stringify(items)) as Array<Record<string, unknown>>;
  } catch {
    return [];
  }
}

/** Format agent message duration as "[X.Xs]". */
function formatAgentDuration(ms: number): string {
  return `[${(ms / 1000).toFixed(1)}s]`;
}

/** Format tool call duration as "[Xms]". */
function formatToolDuration(ms: number): string {
  return `[${ms}ms]`;
}

export class DevSessionCollector {
  private startedAt: Date;
  private messages: MessageEntry[];
  private toolCalls: ToolCallEntry[];
  private errors: Map<string, ErrorEntry>;  // keyed by message string
  private agentSetup: AgentSetup | null;
  private runtimeTurns: RuntimeTurnEntry[];

  constructor() {
    this.startedAt = new Date();
    this.messages = [];
    this.toolCalls = [];
    this.errors = new Map();
    this.agentSetup = null;
    this.runtimeTurns = [];
  }

  // Public recording API

  recordMessage(role: 'user' | 'agent', text: string, durationMs?: number): void {
    const entry: MessageEntry = {
      role,
      text,
      at: new Date().toISOString(),
    };
    if (role === 'agent' && durationMs !== undefined) {
      entry.durationMs = durationMs;
    }
    this.messages.push(entry);
  }

  recordToolCall(
    name: string,
    args: unknown,
    result: unknown,
    durationMs: number,
    success: boolean,
  ): void {
    this.toolCalls.push({
      name,
      args,
      result,
      durationMs,
      success,
      at: new Date().toISOString(),
    });
  }

  recordError(source: string, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    const stack   = error instanceof Error ? (error.stack ?? '') : '';
    const now     = new Date().toISOString();

    const existing = this.errors.get(message);
    if (existing) {
      existing.count++;
      existing.lastSeenAt = now;
      return;
    }

    this.errors.set(message, {
      source,
      message,
      stack,
      count:       1,
      firstSeenAt: now,
      lastSeenAt:  now,
    });
  }

  isSetupRecorded(): boolean {
    return this.agentSetup !== null;
  }

  recordAgentSetup(setup: AgentSetup): void {
    if (this.agentSetup) return;
    this.agentSetup = setup;
  }

  recordRuntimeTurn(entry: RuntimeTurnEntry): void {
    this.runtimeTurns.push({
      ...entry,
      at: entry.at ?? new Date().toISOString(),
    });
  }

  completeRuntimeTurn(requestId: string, completion: RuntimeTurnCompletion): void {
    // Use findLast so that in a replay scenario (two turns sharing the same requestId),
    // the most recent entry is completed rather than the first (original) one.
    const entry = this.runtimeTurns.findLast((t) => t.requestId === requestId);
    if (!entry) return;
    if (completion.compiledContracts !== undefined) entry.compiledContracts = completion.compiledContracts;
    if (completion.rawInputTurns !== undefined) entry.rawInputTurns = completion.rawInputTurns;
    if (completion.modelInputSnapshot !== undefined) entry.modelInputSnapshot = completion.modelInputSnapshot;
    if (completion.toolCalls !== undefined) entry.toolCalls = completion.toolCalls;
    if (completion.toolResults !== undefined) entry.toolResults = completion.toolResults;
    if (completion.finalOutput !== undefined) entry.finalOutput = completion.finalOutput;
    if (completion.runError !== undefined) entry.runError = completion.runError;
    if (completion.transientErrors !== undefined) entry.transientErrors = completion.transientErrors;
    entry.promptSource = entry.runtimeSelection.promptSource;
  }

  getRuntimeTurns(): RuntimeTurnEntry[] {
    return [...this.runtimeTurns];
  }

  getRecordedErrors(): ErrorEntry[] {
    return Array.from(this.errors.values());
  }

  // Static helper

  static makeSessionDir(): string {
    const now = new Date();
    const stamp =
      `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}` +
      `-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
    return `logs/dev-session-${stamp}`;
  }

  buildTerminalSummary(sessionDir: string): string {
    const now        = new Date();
    const elapsedMs  = now.getTime() - this.startedAt.getTime();
    const dividerStr = '━'.repeat(56);
    const divider    = chalk.dim(dividerStr);

    const lines: string[] = [];

    // Top divider
    lines.push(divider);

    // Header line: SESSION SUMMARY  <date>  (<duration>)
    lines.push(
      '  ' +
      chalk.bold.white('SESSION SUMMARY') +
      '  ' +
      chalk.dim(formatDateTime(now)) +
      '  ' +
      chalk.dim(`(${formatDuration(elapsedMs)})`)
    );

    lines.push(divider);

    // User / Session / Model / Turns — only if agentSetup is present
    if (this.agentSetup) {
      const { userId, sessionId, model, maxTurns } = this.agentSetup;
      lines.push(
        '  ' +
        palette.text('User:') + '     ' + palette.accent(userId) +
        '  |  ' +
        palette.text('Session:') + ' ' + palette.accent(sessionId)
      );
      lines.push(
        '  ' +
        palette.text('Model:') + '    ' + palette.accent(model) +
        '   |  ' +
        palette.text('Turns:') + '   ' + palette.accent(String(maxTurns)) + ' max'
      );
    }

    lines.push('');

    // CONVERSATION
    const exchangeCount = this.messages.filter(m => m.role === 'user').length;
    lines.push(
      '  ' + chalk.bold.white('CONVERSATION') + '  ' +
      chalk.dim(`(${exchangeCount} exchange${exchangeCount !== 1 ? 's' : ''})`)
    );

    for (const msg of this.messages) {
      const ts       = relativeTimestamp(this.startedAt, msg.at);
      const label    = msg.role === 'user' ? 'You' : 'Kai';
      const rawText  = truncate(msg.text, 80);
      const durationSuffix =
        msg.role === 'agent' && msg.durationMs !== undefined
          ? '  ' + chalk.dim(formatAgentDuration(msg.durationMs))
          : '';

      lines.push(
        '  ' +
        palette.accent('•') + ' ' +
        chalk.dim(ts) + '  ' +
        palette.text.bold(label + ':') + ' ' +
        palette.text(rawText) +
        durationSuffix
      );
    }

    lines.push('');

    // TOOL CALLS
    const toolTotal = this.toolCalls.length;
    lines.push(
      '  ' + chalk.bold.white('TOOL CALLS') + '  ' +
      chalk.dim(`(${toolTotal} total)`)
    );

    // Collapse repeated tool names; track first occurrence timing & success
    type ToolSummary = {
      name: string;
      durationMs: number;
      success: boolean;
      count: number;
    };
    const toolSummaryMap = new Map<string, ToolSummary>();

    for (const tc of this.toolCalls) {
      const existing = toolSummaryMap.get(tc.name);
      if (existing) {
        existing.count++;
      } else {
        toolSummaryMap.set(tc.name, {
          name:       tc.name,
          durationMs: tc.durationMs,
          success:    tc.success,
          count:      1,
        });
      }
    }

    for (const summary of toolSummaryMap.values()) {
      const countSuffix = summary.count > 1 ? '  ' + chalk.dim(`×${summary.count}`) : '';
      const statusIcon  = summary.success ? chalk.green('✓') : chalk.red('✖');
      lines.push(
        '  ' +
        palette.accent('•') + ' ' +
        palette.text(summary.name.padEnd(24)) +
        chalk.dim(formatToolDuration(summary.durationMs)) + ' ' +
        statusIcon +
        countSuffix
      );
    }

    lines.push('');

    // ERRORS
    const errorEntries = Array.from(this.errors.values());
    lines.push(
      '  ' + chalk.bold.white('ERRORS') + '  ' +
      chalk.dim(`(${errorEntries.length} unique)`)
    );

    for (const entry of errorEntries) {
      const label    = truncate(`${entry.source}: ${entry.message}`, 100);
      const countStr = entry.count > 1 ? '  ' + chalk.dim(`×${entry.count}`) : '';
      lines.push(
        '  ' +
        chalk.red('✖') + ' ' +
        palette.error(label) +
        countStr
      );
    }

    lines.push('');

    // Reports path
    lines.push(
      '  ' + palette.text('Reports →') + ' ' + palette.accent(`./${sessionDir}/`)
    );

    // Bottom divider
    lines.push(divider);

    return lines.join('\n');
  }

  async writeReports(sessionDir: string): Promise<void> {
    await mkdir(sessionDir, { recursive: true });

    const agentSetupJson    = safeStringify(this.agentSetup ?? {});
    const conversationJson  = safeStringify(this.messages);
    const toolsJson         = safeStringify(this.toolCalls);
    const errorsJson        = safeStringify(Array.from(this.errors.values()));
    const runtimeTurnsJson  = safeStringify(this.runtimeTurns);

    await Promise.all([
      writeFile(path.join(sessionDir, 'agent-setup.json'),   agentSetupJson   + '\n', 'utf8'),
      writeFile(path.join(sessionDir, 'conversation.json'),  conversationJson + '\n', 'utf8'),
      writeFile(path.join(sessionDir, 'tools.json'),         toolsJson        + '\n', 'utf8'),
      writeFile(path.join(sessionDir, 'errors.json'),        errorsJson       + '\n', 'utf8'),
      writeFile(path.join(sessionDir, 'runtime-turns.json'), runtimeTurnsJson + '\n', 'utf8'),
    ]);
  }
}

// Global registry – one active collector per dev terminal session

let _activeCollector: DevSessionCollector | null = null;

export function setActiveCollector(c: DevSessionCollector | null): void {
  _activeCollector = c;
}

export function getActiveCollector(): DevSessionCollector | null {
  return _activeCollector;
}
