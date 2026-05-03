# Dev Terminal Lifecycle Observability Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Make `pnpm run dev:terminal:trace` show reliable local tool and handoff activity from the actual agent lifecycle path, without depending on the current history fallback.

**Architecture:** Extract one shared lifecycle observer registration module that can fan out agent tool/handoff events to multiple sinks. Use that shared module from both Langfuse tracing and local dev-terminal logging, and register it for every portfolio/expertise agent instance instead of only the top-level runtime agent. Remove the history fallback after the shared lifecycle path is verified by focused tests.

**Tech Stack:** TypeScript, Vitest, OpenAI Agents SDK, existing Kai structured logging, Langfuse observability hooks

---

### Task 1: Capture the current broken behavior in tests

**Files:**
- Modify: `src/__tests__/agents/utils/devTerminal.spec.ts`
- Reference: `src/agents/utils/devTerminal.ts`
- Reference: `src/agents/PortfolioAgent.ts`

**Step 1: Write the failing test for silent top-level hooks**

Add a test that proves local dev-terminal logging must be driven by shared lifecycle registration instead of the current ad hoc top-level-only hook path.

```ts
it('logs tool activity through shared lifecycle instrumentation in streaming mode', async () => {
  const logs: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((value?: unknown) => {
    logs.push(String(value ?? ''));
  });

  const toolStartHandlers: Array<(...args: unknown[]) => void> = [];
  const toolEndHandlers: Array<(...args: unknown[]) => void> = [];
  const handoffHandlers: Array<(...args: unknown[]) => void> = [];

  const fakeAgent = {
    on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      if (event === 'agent_tool_start') toolStartHandlers.push(handler);
      if (event === 'agent_tool_end') toolEndHandlers.push(handler);
      if (event === 'agent_handoff') handoffHandlers.push(handler);
    }),
  };

  vi.spyOn(Runner.prototype, 'run').mockImplementation(async () => {
    toolStartHandlers.forEach((handler) => handler({}, { name: 'connect_kyte_account' }, { toolCall: { function: { name: 'connect_kyte_account' } } }));
    toolEndHandlers.forEach((handler) => handler({}, { name: 'connect_kyte_account' }, { connected: true }, { toolCall: { function: { name: 'connect_kyte_account' } } }));
    handoffHandlers.forEach((handler) => handler({}, { name: 'Kyte Support' }));

    return {
      completed: Promise.resolve(undefined),
      finalOutput: 'ok',
      history: [],
      lastResponseId: 'resp_shared_1',
      toTextStream: () => ({ pipe: vi.fn() }),
    } as any;
  });

  await runAgentWithDevTerminalSupport({
    agent: fakeAgent as any,
    input: 'hello',
    agentContext: { requestId: 'req-shared', sessionId: 'sid-shared' },
    maxTurns: 3,
    previousResponseId: undefined,
    devStreamEnabled: true,
    logger: {},
    originalMessage: 'hello',
    preCount: 0,
  });

  expect(logs.join('\n')).toContain('connect_kyte_account');
  expect(logs.join('\n')).toContain('Kyte Support');
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/agents/utils/devTerminal.spec.ts
```

Expected: FAIL because the current implementation still relies on separate local hook wiring and/or history fallback behavior.

**Step 3: Add a second failing test for portfolio-wide registration**

Extend `src/__tests__/PortfolioAgent.spec.ts` with a test that verifies local lifecycle instrumentation is registered for each expertise agent and both portfolio variants, not only the top-level runtime agent.

```ts
it('registers shared lifecycle instrumentation for portfolio and expertise agents', async () => {
  const registerSpy = vi.spyOn(lifecycleInstrumentation, 'registerAgentLifecycleObservers');
  new PortfolioAgent(userProfileServiceMock);
  expect(registerSpy).toHaveBeenCalled();
  expect(registerSpy.mock.calls.length).toBeGreaterThanOrEqual(6);
});
```

**Step 4: Run the portfolio test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts
```

Expected: FAIL because there is no shared registration path yet.

**Step 5: Commit the failing tests**

```bash
git add src/__tests__/agents/utils/devTerminal.spec.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "test: capture dev terminal lifecycle observability gaps"
```

### Task 2: Extract one shared lifecycle registration helper

**Files:**
- Create: `src/agents/utils/lifecycleInstrumentation.ts`
- Modify: `src/agents/utils/tracing.ts`
- Modify: `src/agents/utils/devTerminal.ts`
- Test: `src/__tests__/agents/utils/devTerminal.spec.ts`

**Step 1: Write the minimal shared helper**

Create a shared helper that registers agent lifecycle observers once per `Agent` and fans events out to sink callbacks.

```ts
export interface AgentLifecycleSink {
  onToolStart?(payload: { toolName: string; details?: unknown }): void;
  onToolEnd?(payload: { toolName: string; result?: unknown; details?: unknown }): void;
  onToolError?(payload: { toolName: string; error: unknown; details?: unknown }): void;
  onHandoff?(payload: { toAgentName: string; input?: unknown }): void;
}

export function registerAgentLifecycleObservers(
  agent: Agent | null | undefined,
  sink: AgentLifecycleSink
): void {
  if (!agent) return;
  // weak-map guard here
  agent.on('agent_tool_start', ...);
  agent.on('agent_tool_end', ...);
  agent.on('agent_handoff', ...);
}
```

**Step 2: Move tool-name resolution into the shared helper**

Put the event-shape parsing logic in the new helper so both local logging and Langfuse use the same source of truth.

```ts
function resolveLifecycleToolName(tool: unknown, details: unknown): string {
  // unify the broader resolver currently duplicated in devTerminal.ts and tracing.ts
}
```

**Step 3: Update `tracing.ts` to use the shared helper**

Replace direct `agent.on(...)` registration in `instrumentAgentForLangfuse()` with `registerAgentLifecycleObservers(agent, sink)`.

```ts
registerAgentLifecycleObservers(agent, {
  onToolStart: ({ toolName, details }) => { ... },
  onToolEnd: ({ toolName, result, details }) => { ... },
  onToolError: ({ toolName, error, details }) => { ... },
  onHandoff: ({ toAgentName, input }) => { ... },
});
```

**Step 4: Update `devTerminal.ts` to use the shared helper**

Replace the current ad hoc `ensureLifecycleLogging()` implementation with a thin local sink using the shared helper.

```ts
function ensureLifecycleLogging(agent: Agent | null | undefined): void {
  registerAgentLifecycleObservers(agent, {
    onToolStart: ({ toolName }) => console.log(...),
    onToolEnd: ({ toolName, result }) => console.log(...),
    onToolError: ({ toolName, error }) => console.log(...),
    onHandoff: ({ toAgentName }) => console.log(...),
  });
}
```

**Step 5: Run the focused dev-terminal tests**

Run:

```bash
pnpm test -- src/__tests__/agents/utils/devTerminal.spec.ts
```

Expected: PASS.

**Step 6: Commit**

```bash
git add src/agents/utils/lifecycleInstrumentation.ts src/agents/utils/tracing.ts src/agents/utils/devTerminal.ts src/__tests__/agents/utils/devTerminal.spec.ts
git commit -m "refactor: unify agent lifecycle observability registration"
```

### Task 3: Register local lifecycle observers for all portfolio and expertise agents

**Files:**
- Modify: `src/agents/PortfolioAgent.ts`
- Test: `src/__tests__/PortfolioAgent.spec.ts`
- Reference: `src/agents/utils/lifecycleInstrumentation.ts`
- Reference: `src/agents/utils/tracing.ts`

**Step 1: Update the constructor to register all relevant agents**

After building the expertise agents and both portfolio variants, register shared lifecycle observers for:
- finance
- operations
- retail
- digital
- kyte support
- `portfolioManagerAgent`
- `portfolioManagerAgentWithoutKyteSupport`

```ts
const allAgents = [
  ...expertiseHandoffs.map(({ agent }) => agent as Agent),
  this.portfolioManagerAgent,
  this.portfolioManagerAgentWithoutKyteSupport,
];

allAgents.forEach((agent) => {
  instrumentAgentForLangfuse(agent, ...);
  if (config.devTerminalStream) {
    registerAgentLifecycleObservers(agent, createDevTerminalLifecycleSink(this.logger));
  }
});
```

**Step 2: Keep handoff reason logging where it already exists**

Do not remove the existing `onHandoff` logger in `PortfolioAgent`. It is the only reliable local source of handoff reason today.

**Step 3: Run the new failing portfolio test**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts
```

Expected: PASS.

**Step 4: Add one regression assertion for expertise-agent visibility**

Extend the portfolio test to prove at least one expertise agent is included in registration, not only the two portfolio variants.

```ts
expect(registeredAgentNames).toContain('finance_expertise_agent');
```

**Step 5: Re-run the portfolio test**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts
```

Expected: PASS.

**Step 6: Commit**

```bash
git add src/agents/PortfolioAgent.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "feat: register dev terminal lifecycle logging across portfolio agents"
```

### Task 4: Remove the history fallback path

**Files:**
- Modify: `src/agents/utils/devTerminal.ts`
- Test: `src/__tests__/agents/utils/devTerminal.spec.ts`

**Step 1: Delete the history fallback logger**

Remove the code that prints `[DEV][history]` entries from returned `history`.

Delete:

```ts
function logHistoryFallback(history: AgentInputItem[]): void { ... }
```

Delete the post-run fallback branch:

```ts
if (devStreamEnabled && !lifecycleState?.sawEvents && history.length > 0) {
  logHistoryFallback(history);
}
```

**Step 2: Replace the existing fallback-oriented test**

Update `src/__tests__/agents/utils/devTerminal.spec.ts` so it no longer expects `[DEV][history]`, and instead expects the shared lifecycle sink to emit logs directly.

```ts
expect(output).toContain('[DEV][hooks]');
expect(output).not.toContain('[DEV][history]');
```

**Step 3: Run the focused dev-terminal tests**

Run:

```bash
pnpm test -- src/__tests__/agents/utils/devTerminal.spec.ts
```

Expected: PASS.

**Step 4: Commit**

```bash
git add src/agents/utils/devTerminal.ts src/__tests__/agents/utils/devTerminal.spec.ts
git commit -m "refactor: remove dev terminal history fallback logging"
```

### Task 5: Tighten output behavior and protect against regressions

**Files:**
- Modify: `src/__tests__/agents/utils/devTerminal.spec.ts`
- Modify: `src/agents/utils/devTerminal.ts` (only if a tiny fix is needed)
- Reference: `src/shared/utils/logging.ts`

**Step 1: Add a regression test for streamed output plus lifecycle lines**

Add a test that proves lifecycle lines still appear when `toTextStream().pipe(stdout)` is used.

```ts
it('emits lifecycle lines even when streaming text is enabled', async () => {
  const pipe = vi.fn();
  // fake runner emits hooks and a text stream
  expect(pipe).toHaveBeenCalledOnce();
  expect(output).toContain('connect_kyte_account');
});
```

**Step 2: Add a regression test for tool errors if the SDK emits them**

If the shared helper supports error sinks, add one test that directly invokes the registered error callback and verifies the local line format.

```ts
expect(output).toContain('✖');
expect(output).toContain('connect_kyte_account');
```

**Step 3: Run the focused test file**

Run:

```bash
pnpm test -- src/__tests__/agents/utils/devTerminal.spec.ts
```

Expected: PASS.

**Step 4: Commit**

```bash
git add src/__tests__/agents/utils/devTerminal.spec.ts src/agents/utils/devTerminal.ts
git commit -m "test: harden dev terminal lifecycle logging coverage"
```

### Task 6: Run the final verification set

**Files:**
- Verify only

**Step 1: Run focused tests**

```bash
pnpm test -- src/__tests__/agents/utils/devTerminal.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected: PASS.

**Step 2: Run type-check**

```bash
pnpm run type-check
```

Expected: PASS with no TypeScript errors.

**Step 3: Run one manual smoke**

Run:

```bash
pnpm run dev:terminal:trace
```

In the terminal, send a prompt that triggers one direct tool and one handoff-capable flow.

Example prompts:

```text
Quero ativar pagamento online na minha loja.
```

```text
Preciso de ajuda com meu fluxo de caixa desta semana.
```

Expected:
- local tool lines appear without relying on `[DEV][history]`
- handoff lines still appear
- no false claim of skill-level logs unless a separate skill signal is implemented

**Step 4: Commit final verification-only checkpoint**

```bash
git add src/agents/utils/lifecycleInstrumentation.ts src/agents/utils/tracing.ts src/agents/utils/devTerminal.ts src/agents/PortfolioAgent.ts src/__tests__/agents/utils/devTerminal.spec.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "chore: verify dev terminal lifecycle observability cleanup"
```

### Notes for the Implementer

- Do not touch unrelated docs changes already in the worktree.
- Do not add a new “skill log” abstraction in this task. There is no reliable runtime signal for that yet.
- Do not keep the current history fallback once the shared lifecycle path is working.
- Prefer the existing structured logger and existing handoff reason logging where useful; do not create a third observability path.
- Keep the changes DRY. The point of this task is to remove parallel observability implementations, not add another one.
