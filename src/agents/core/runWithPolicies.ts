import { run, type Agent, type AgentInputItem, type RunItem, type Session } from '@openai/agents';
import { ToolCallError } from '@openai/agents-core';

interface TypedHandoff {
  targetAgent: string;
  reason?: string;
  confidence?: number;
}

export interface RunPolicyErrorShape extends Error {
  code: 'MAX_TURNS_EXCEEDED' | 'INPUT_GUARDRAIL_TRIGGERED' | 'OUTPUT_GUARDRAIL_TRIGGERED' | 'RUN_TIMEOUT_EXCEEDED';
}

export class RunPolicyError extends Error implements RunPolicyErrorShape {
  code: RunPolicyErrorShape['code'];

  constructor(code: RunPolicyErrorShape['code'], message: string) {
    super(message);
    this.name = 'RunPolicyError';
    this.code = code;
  }
}

interface TraceMeta {
  requestId?: string;
  sessionId?: string;
  traceGroup: string;
}

type WithTraceFn = <T>(meta: TraceMeta, fn: () => Promise<T>) => Promise<T>;

export interface RunWithPoliciesInput {
  agent: Agent | any;
  input: AgentInputItem[] | string | any;
  context?: Record<string, any>;
  maxTurns?: number;
  requestId?: string;
  sessionId?: string;
  session?: Session;
  previousResponseId?: string;
  handoffs?: TypedHandoff[];
  maxToolErrorRetries?: number;
  runTimeoutMs?: number;
  signal?: AbortSignal;
  runFn?: typeof run;
  withTraceFn?: WithTraceFn;
}

const defaultWithTrace: WithTraceFn = async (_meta, fn) => fn();

function resolveErrorName(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  return String((error as any).name ?? '');
}

function resolveErrorMessage(error: unknown): string {
  if (!error || typeof error !== 'object') return String(error ?? '');
  return String((error as any).message ?? error);
}

function mapRunError(error: unknown): unknown {
  const name = resolveErrorName(error);
  if (name === 'MaxTurnsExceededError') {
    return new RunPolicyError('MAX_TURNS_EXCEEDED', resolveErrorMessage(error) || 'Max turns exceeded');
  }
  if (name === 'InputGuardrailTripwireTriggered') {
    return new RunPolicyError('INPUT_GUARDRAIL_TRIGGERED', resolveErrorMessage(error) || 'Input guardrail triggered');
  }
  if (name === 'OutputGuardrailTripwireTriggered') {
    return new RunPolicyError('OUTPUT_GUARDRAIL_TRIGGERED', resolveErrorMessage(error) || 'Output guardrail triggered');
  }
  return error;
}

export async function runWithPolicies(input: RunWithPoliciesInput): Promise<{ history: AgentInputItem[]; newItems: RunItem[]; finalOutput?: unknown; lastResponseId?: string }> {
  const runner = input.runFn ?? run;
  const withTraceFn = input.withTraceFn ?? defaultWithTrace;
  const maxToolErrorRetries = Math.max(0, Math.trunc(input.maxToolErrorRetries ?? 1));
  const traceMeta: TraceMeta = {
    requestId: input.requestId,
    sessionId: input.sessionId,
    traceGroup: `${input.requestId ?? 'no-request'}:${input.sessionId ?? 'no-session'}`,
  };

  const runTimeoutMs = Number.isFinite(input.runTimeoutMs as number) ? Math.trunc(input.runTimeoutMs as number) : 0;
  const context = {
    ...(input.context ?? {}),
    handoffs: input.handoffs ?? [],
  };

  let attempt = 0;
  for (;;) {
    const runController = new AbortController();
    let timeoutHandle: NodeJS.Timeout | null = null;
    let relayAbort: (() => void) | null = null;
    const cleanupSignal = () => {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
      if (input.signal && relayAbort) {
        input.signal.removeEventListener('abort', relayAbort);
        relayAbort = null;
      }
    };
    if (input.signal) {
      if (input.signal.aborted) {
        runController.abort((input.signal as AbortSignal).reason);
      } else {
        relayAbort = () => runController.abort((input.signal as AbortSignal).reason);
        input.signal.addEventListener(
          'abort',
          relayAbort,
          { once: true }
        );
      }
    }

    try {
      const runPromise = withTraceFn(traceMeta, () =>
        runner(input.agent as any, input.input as any, {
          context,
          maxTurns: input.maxTurns,
          session: input.session,
          previousResponseId: input.previousResponseId,
          signal: runController.signal,
        } as any)
      );
      const result = runTimeoutMs > 0
        ? await Promise.race([
            runPromise,
            new Promise<never>((_, reject) => {
              timeoutHandle = setTimeout(() => {
                runController.abort(new Error(`Run timeout after ${runTimeoutMs}ms`));
                reject(new RunPolicyError('RUN_TIMEOUT_EXCEEDED', `Run timed out after ${runTimeoutMs}ms`));
              }, runTimeoutMs);
            }),
          ])
        : await runPromise;
      return { history: result.history ?? [], newItems: result.newItems ?? [], finalOutput: result.finalOutput, lastResponseId: (result as any).lastResponseId };
    } catch (error) {
      if (error instanceof RunPolicyError && error.code === 'RUN_TIMEOUT_EXCEEDED') {
        throw error;
      }
      const mapped = mapRunError(error);
      if (mapped instanceof RunPolicyError) {
        throw mapped;
      }
      if (error instanceof ToolCallError && attempt < maxToolErrorRetries) {
        await new Promise((res) => setTimeout(res, 200 * Math.pow(2, attempt)));
        attempt += 1;
        continue;
      }
      throw mapped;
    } finally {
      cleanupSignal();
    }
  }
}
