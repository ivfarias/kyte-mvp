import { createLogger } from '../../shared/utils/logging.js';

const logger = createLogger('ToolCallTracker');

export class ToolCallTracker {
  private toolResults: Map<string, Promise<unknown>>;
  private turnStartTime: number;
  private static readonly TURN_TIMEOUT_MS = 60000; // 60 seconds

  constructor() {
    this.toolResults = new Map();
    this.turnStartTime = Date.now();
  }

  hasBeenCalled(toolName: string): boolean {
    this.checkTurnTimeout();
    for (const key of this.toolResults.keys()) {
      if (key.startsWith(`${toolName}:`)) return true;
    }
    return false;
  }

  reset(): void {
    logger.debug(`Resetting tool call tracker (${this.toolResults.size} memoized entries)`);
    this.toolResults.clear();
    this.turnStartTime = Date.now();
  }

  getCalledTools(): string[] {
    const names = new Set<string>();
    for (const key of this.toolResults.keys()) {
      const colonIdx = key.indexOf(':');
      if (colonIdx > 0) names.add(key.slice(0, colonIdx));
    }
    return Array.from(names);
  }

  hasMemoizedResult(toolKey: string): boolean {
    this.checkTurnTimeout();
    return this.toolResults.has(toolKey);
  }

  getMemoizedResult(toolKey: string): Promise<unknown> | undefined {
    this.checkTurnTimeout();
    return this.toolResults.get(toolKey);
  }

  setMemoizedResult(toolKey: string, result: Promise<unknown>): void {
    this.checkTurnTimeout();
    this.toolResults.set(toolKey, result);
  }

  clearMemoizedResult(toolKey: string): void {
    this.checkTurnTimeout();
    this.toolResults.delete(toolKey);
  }

  private checkTurnTimeout(): void {
    const elapsed = Date.now() - this.turnStartTime;
    if (elapsed > ToolCallTracker.TURN_TIMEOUT_MS) {
      logger.debug(`Turn timeout reached (${elapsed}ms), auto-resetting tracker`);
      this.reset();
    }
  }
}

/**
 * Create a tool wrapper that tracks calls while preserving tool metadata
 */
export function wrapToolWithTracking(
  tool: any,
  toolName: string,
  tracker: ToolCallTracker
): any {
  // Tools use invoke() method, not execute() - SDK wraps the execute function we provide
  const wrappedInvoke = (invokeContext: any, paramsJson: string) => {
    const toolKey = `${toolName}:${paramsJson || '{}'}`;
    if (tracker.hasMemoizedResult(toolKey)) {
      logger.debug(`Returning memoized result for ${toolName}`);
      return tracker.getMemoizedResult(toolKey) as Promise<unknown>;
    }

    const invocation = Promise.resolve(tool.invoke(invokeContext, paramsJson)).catch((error) => {
      // Do not keep failed results memoized for the rest of the turn.
      tracker.clearMemoizedResult(toolKey);
      throw error;
    });
    tracker.setMemoizedResult(toolKey, invocation);
    return invocation;
  };

  return {
    ...tool,
    invoke: wrappedInvoke
  };
}
