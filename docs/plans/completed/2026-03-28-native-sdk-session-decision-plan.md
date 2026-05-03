# Native SDK Session Decision Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Replace the repo’s manual history replay strategy with the OpenAI Agents SDK’s native session-managed continuity model, without breaking the product invariant of one session per user.

**Architecture:** Repo history shows `previousResponseId` was actively used and then deliberately removed in favor of app-managed replay on March 27, 2026. Context7 confirms the SDK’s native continuity options are `Session`, `OpenAIConversationsSession`, `MemorySession`, and `OpenAIResponsesCompactionSession`; `previousResponseId` is not the preferred continuity mechanism when `session` is available. The decisive path is to migrate to SDK `session` ownership of history and avoid manual `history` stitching, while choosing the least custom backend needed to satisfy the single-session-per-user constraint.

**Tech Stack:** TypeScript, OpenAI Agents JS SDK, existing Conversation API client, MongoDB-backed persistence layer, Vitest, dev-terminal.

---

### Task 1: Lock the Historical Decision in Tests and Notes

**Files:**
- Modify: `src/__tests__/PortfolioAgent.spec.ts`
- Create: `docs/qa/reports/2026-03-28-history-continuity-decision.md`

**Step 1: Write a decision note with verified history**

Document these verified facts:
- [`5310908`](../commit/5310908) added stale `previousResponseId` retry handling
- [`dc2ee56`](../commit/dc2ee56) replaced that continuity strategy with app-managed history
- current test [`src/__tests__/PortfolioAgent.spec.ts:503`](../../src/__tests__/PortfolioAgent.spec.ts#L503) explicitly enforces app-managed history instead of `previousResponseId`
- Context7 says if using `history`, `session`, or `conversationId`, you usually do not also use `lastResponseId`

**Step 2: Add a failing test that rejects manual history replay in favor of SDK session**

```ts
it('passes SDK session to the runner instead of prepending persisted history', async () => {
  (userProfileServiceMock.loadConversationThread as Mock).mockResolvedValue([
    { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'prior' }] },
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'prior response' }] },
  ]);

  runAgentSpy.mockResolvedValue({ finalText: 'new', history: [] });
  const agent = new PortfolioAgent(userProfileServiceMock);
  await agent.processMessage('new input', { userId: '551199999999' });

  const passedInput = runAgentSpy.mock.calls[0][0];
  expect(passedInput.session).toBeDefined();           // SDK session is passed
  expect(Array.isArray(passedInput.input)).toBe(false); // input is NOT serialized history
});
```

**Step 3: Run test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts -t "documents continuity ownership"
```

Expected:
- FAIL because the test does not exist yet

**Step 4: Add the test and verify it passes**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts -t "documents continuity ownership"
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/__tests__/PortfolioAgent.spec.ts docs/qa/reports/2026-03-28-history-continuity-decision.md
git commit -m "docs: record continuity decision against previousResponseId rollback"
```

### Task 2: Compare Native SDK Options Against Current Product Constraints

**Files:**
- Create: `docs/qa/reports/2026-03-28-sdk-session-options-matrix.md`
- Reference: Context7 `/openai/openai-agents-js`
- Reference: `src/infrastructure/external/clients/conversation/ConversationHistoryApiClient.ts`
- Reference: `src/shared/mappers/conversation.ts`

**Step 1: Build the options matrix**

Write a short matrix with three options:

1. `previousResponseId`
2. `OpenAIConversationsSession`
3. SDK `Session` interface with app backend

For each option, verify:
- native SDK support
- whether it owns continuity without manual replay
- whether it fits one-session-per-user
- whether it fits the current external Conversation API

**Step 2: Encode the verified constraints**

Use exact evidence:
- Context7: `Session` is the native persistent memory layer
- Context7: if `session` is present, the runner fetches prior items and persists new items automatically
- [`ConversationHistoryApiClient.ts:135`](../../src/infrastructure/external/clients/conversation/ConversationHistoryApiClient.ts#L135) only appends transcript messages
- [`conversation.ts:109`](../../src/shared/mappers/conversation.ts#L109) rebuilds only plain user/assistant messages
- no clear/pop/compaction operation exists in current app conversation API client

**Step 3: State the decision rule**

The matrix must conclude:
- do **not** revive `previousResponseId` as primary continuity
- prefer native `Session`
- use `OpenAIConversationsSession` only if willing to adopt OpenAI Conversations API directly
- otherwise implement the SDK `Session` contract over app-owned storage

**Step 4: Commit**

```bash
git add docs/qa/reports/2026-03-28-sdk-session-options-matrix.md
git commit -m "docs: compare native sdk continuity options"
```

### Task 3: Write the Failing Session-First Runner Tests

**Files:**
- Modify: `src/__tests__/integration/agent-runtime.spec.ts`
- Modify: `src/__tests__/agents/utils/devTerminal.spec.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`

**Step 1: Add a failing runner test for `session`**

```ts
it('passes session to the SDK runner', async () => {
  const runFn = vi.fn().mockResolvedValue({ finalOutput: 'ok', history: [] });
  const session = { getItems: vi.fn() } as any;

  await runWithPolicies({
    agent: dummyAgent,
    input: 'hello',
    runFn,
    session,
  });

  expect(runFn).toHaveBeenCalledWith(
    expect.anything(),
    'hello',
    expect.objectContaining({ session })
  );
});
```

**Step 2: Add a failing dev-terminal forwarding test**

```ts
it('forwards session to Runner.run in streaming mode', async () => {
  const session = { getItems: vi.fn() } as any;
  const runSpy = vi.spyOn(Runner.prototype, 'run').mockResolvedValue({
    completed: Promise.resolve(undefined),
    finalOutput: 'ok',
    history: [],
    lastResponseId: 'resp_next',
    toTextStream: () => ({ pipe: vi.fn() }),
  } as any);

  await runAgentWithDevTerminalSupport({
    agent: { on: vi.fn() } as any,
    input: 'hello',
    agentContext: { requestId: 'req-1', sessionId: 'sid-1' },
    maxTurns: 3,
    session,
    devStreamEnabled: true,
    logger: {},
    originalMessage: 'hello',
  });

  expect(runSpy).toHaveBeenCalledWith(
    expect.anything(),
    'hello',
    expect.objectContaining({ session })
  );
});
```

**Step 3: Replace the old PortfolioAgent continuity assertion with a failing session-first expectation**

```ts
it('uses SDK session continuity instead of manually prepending persisted history', async () => {
  (userProfileServiceMock.loadConversationThread as Mock).mockResolvedValue([
    { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'pergunta anterior' }] },
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Resposta anterior.' }] },
  ]);

  runAgentSpy.mockResolvedValue({ finalText: 'nova resposta', history: [] });

  const agent = new PortfolioAgent(userProfileServiceMock);
  await agent.processMessage('nova pergunta', { userId: '551199999999' });

  const passedRunInput = runAgentSpy.mock.calls[0][0];
  expect(passedRunInput.session).toBeDefined();
  expect(passedRunInput.input).toBe('nova pergunta');
});
```

**Step 4: Run tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/integration/agent-runtime.spec.ts src/__tests__/agents/utils/devTerminal.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- FAIL because the runner path does not accept `session`
- FAIL because the current PortfolioAgent still manually assembles replay input

**Step 5: Commit**

```bash
git add src/__tests__/integration/agent-runtime.spec.ts src/__tests__/agents/utils/devTerminal.spec.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "test: lock native sdk session continuity behavior"
```

### Task 4: Add Native Session Support to the Runner Path

**Files:**
- Modify: `src/agents/core/runWithPolicies.ts`
- Modify: `src/agents/utils/devTerminal.ts`
- Modify: `src/__tests__/integration/agent-runtime.spec.ts`
- Modify: `src/__tests__/agents/utils/devTerminal.spec.ts`

> **Note:** Both `runWithPolicies.ts` and `devTerminal.ts` must be updated. The runner call chain is `PortfolioAgent → runWithPolicies → Runner.run` (non-streaming) and `PortfolioAgent → runAgentWithDevTerminalSupport → Runner.run` (streaming). `session` must be forwarded in both paths.

**Step 1: Add `session` to `runWithPolicies`**

```ts
import type { Session } from '@openai/agents';

export interface RunWithPoliciesInput {
  // ...
  session?: Session;
}
```

**Step 2: Forward `session` into `run(...)`**

```ts
runner(input.agent as any, input.input as any, {
  context,
  maxTurns: input.maxTurns,
  previousResponseId: input.previousResponseId,
  session: input.session,
  signal: runController.signal,
} as any)
```

**Step 3: Extend `runAgentWithDevTerminalSupport` to accept and pass `session`**

```ts
type RunWithDevTerminalOptions = {
  // ...
  session?: Session;
};
```

And forward it in both streaming and non-streaming paths.

**Step 4: Run tests**

Run:

```bash
pnpm test -- src/__tests__/integration/agent-runtime.spec.ts src/__tests__/agents/utils/devTerminal.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/core/runWithPolicies.ts src/agents/utils/devTerminal.ts src/__tests__/integration/agent-runtime.spec.ts src/__tests__/agents/utils/devTerminal.spec.ts
git commit -m "feat: add sdk session support to runner path"
```

### Task 5: Choose the Session Backend

**Files:**
- Create: `docs/qa/reports/2026-03-28-session-backend-decision.md`
- Reference: Context7 `/openai/openai-agents-js`
- Reference: `src/infrastructure/external/clients/conversation/ConversationHistoryApiClient.ts`

**Step 1: Build the explicit option matrix**

The report must document both paths with verified evidence and choose one:

- **Path A — `OpenAIConversationsSession`**: backed by OpenAI Conversations API directly. The SDK accepts an app-supplied `conversationId` in the constructor; if absent it creates a new conversation on demand. It **can** support one-session-per-user if the app stores and reuses one `conversationId` per user — it does **not** enforce that invariant by itself. Requires replacing the current app Conversation API with OpenAI's.

- **Path B — Custom `Session` adapter**: implements the SDK `Session` interface over existing `ConversationHistoryApiClient` storage. Installed SDK `Session` interface requires exactly 5 methods: `getSessionId`, `getItems`, `addItems`, `popItem`, `clearSession`. The existing client does not currently expose this interface; an adapter layer is needed.

**No hybrid path is valid.** Per SDK docs: `previousResponseId` and `conversationId` are mutually exclusive; mixing `session` with server-managed state for the same continuity purpose is warned against.

**Step 4: Commit**

```bash
git add docs/qa/reports/2026-03-28-session-backend-decision.md
git commit -m "docs: decide native session backend strategy"
```

### Task 6: If OpenAIConversationsSession Is Rejected, Implement a Thin SDK Session Adapter

**Files:**
- Create: `src/agents/core/KaiAgentSession.ts`
- Create: `src/infrastructure/persistence/services/AgentSessionRepository.ts`
- Create: `src/__tests__/agents/core/KaiAgentSession.spec.ts`
- Create: `src/__tests__/infrastructure/persistence/services/AgentSessionRepository.spec.ts`

**Step 1: Write the failing repository roundtrip test**

```ts
it('round-trips full-fidelity AgentInputItems for a single session', async () => {
  const repo = new AgentSessionRepository(fakeCollection as any);
  const items = [
    { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Olá' }] },
    { type: 'reasoning', id: 'rs_1' },
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Oi' }] },
  ] as any[];

  await repo.replaceItems('uid-1', 'sid-1', items);
  await expect(repo.getItems('uid-1', 'sid-1')).resolves.toEqual(items);
});
```

**Step 2: Write the failing Session adapter test**

```ts
it('implements the SDK Session interface over app storage', async () => {
  const repo = {
    getItems: vi.fn().mockResolvedValue([]),
    replaceItems: vi.fn().mockResolvedValue(undefined),
  };
  const session = new KaiAgentSession({
    userId: 'uid-1',
    sessionId: 'sid-1',
    repository: repo as any,
  });

  await session.addItems([{ type: 'message', role: 'user', content: 'hi' } as any]);
  await expect(session.getItems()).resolves.toHaveLength(1);
  await session.clearSession();
  await expect(session.getItems()).resolves.toEqual([]);
});
```

**Step 3: Implement the thinnest adapter possible**

The adapter must implement the installed SDK `Session` interface (5 methods):
- `getSessionId() // Promise<string>`
- `getItems(limit?: number) // Promise<AgentInputItem[]>`
- `addItems(items) // Promise<void>`
- `popItem() // Promise<AgentInputItem | undefined>`
- `clearSession() // Promise<void>`

No manual replay logic belongs here. `popItem` is an app/session-management hook (used for undo/history editing); the normal runner persistence path uses `getItems` and `addItems` only.

**Step 4: Run tests**

Run:

```bash
pnpm test -- src/__tests__/agents/core/KaiAgentSession.spec.ts src/__tests__/infrastructure/persistence/services/AgentSessionRepository.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/core/KaiAgentSession.ts src/infrastructure/persistence/services/AgentSessionRepository.ts src/__tests__/agents/core/KaiAgentSession.spec.ts src/__tests__/infrastructure/persistence/services/AgentSessionRepository.spec.ts
git commit -m "feat: add app-backed sdk session adapter"
```

### Task 7: Remove Manual History Replay From PortfolioAgent

**Files:**
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/shared/utils/history.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`
- Modify: `src/__tests__/shared/utils/history.spec.ts`

**Step 1: Remove `loadConversationThread` as continuity input**

Stop using loaded thread items as `input` to the next model run.

```ts
const sdkSession = new KaiAgentSession({
  userId: input.userId,
  sessionId: sid,
  repository: this.agentSessionRepository,
});
```

**Step 2: Pass only the new user turn plus `session`**

```ts
({ history, finalText } = await runAgentWithDevTerminalSupport({
  agent: runtimeAgent,
  input: message,
  session: prepared.sdkSession,
  // ...
}));
```

**Step 3: Conditionally clean up `history.ts`**

Only remove or deprecate helpers that exist solely to prepare replay-ready input arrays for the model run. Keep `filterHistoryForModel` if it is still used for runtime history filtering (currently used at `PortfolioAgent.ts:991` for replay sanitization and `devTerminal.ts:142` for dev-terminal preview). Verify which functions remain after migration before deleting anything.

**Step 4: Run tests**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/shared/utils/history.spec.ts
```

Expected:
- PASS
- no test still expects manual replay as the continuity source

**Step 5: Commit**

```bash
git add src/agents/PortfolioAgent.ts src/shared/utils/history.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/shared/utils/history.spec.ts
git commit -m "refactor: move portfolio continuity to sdk session"
```

### Task 8: Demote the Existing Conversation API to Transcript/Audit Only

**Files:**
- Modify: `src/infrastructure/persistence/services/ConversationThreadManager.ts`
- Modify: `src/shared/mappers/conversation.ts`
- Modify: `src/infrastructure/persistence/services/UserProfileService.ts`
- Modify: `src/__tests__/infrastructure/persistence/services/ConversationThreadManager.spec.ts`

**Step 1: Add a failing test for transcript-only semantics**

```ts
it('stores transcript messages only and is not the replay authority', async () => {
  const messages = [
    { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Olá' }] },
    { type: 'reasoning', id: 'rs_1' },
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Oi' }] },
  ] as any[];

  const turns = agentItemsToApiTurns(messages);
  expect(turns).toHaveLength(2);
  expect(turns.every((t) => t.type === 'message')).toBe(true);
});
```

**Step 2: Update comments and service semantics**

Make it explicit in code that this store is transcript/audit only and not replay-safe continuity.

**Step 3: Run tests**

Run:

```bash
pnpm test -- src/__tests__/infrastructure/persistence/services/ConversationThreadManager.spec.ts
```

Expected:
- PASS

**Step 4: Commit**

```bash
git add src/infrastructure/persistence/services/ConversationThreadManager.ts src/shared/mappers/conversation.ts src/infrastructure/persistence/services/UserProfileService.ts src/__tests__/infrastructure/persistence/services/ConversationThreadManager.spec.ts
git commit -m "refactor: demote conversation api to transcript sink"
```

### Task 9: Verify Against the Logged Failure Shapes

**Files:**
- Create: `src/__tests__/acceptance/session-continuity-regression.spec.ts`
- Reference: `logs/dev-session-20260328-194337/errors.json`
- Reference: `logs/dev-session-20260328-194702/errors.json`

**Step 1: Encode the two known failure classes**

Add two reproductions:
- stale/malformed replay causing missing reasoning `400` — verified root cause: `apiSessionToAgentItems` drops reasoning items when reconstructing from app storage
- transient `500` error — verified: current code at `PortfolioAgent.ts:470-518` retries 500s using app-managed continuity (rebuilds `input` via `buildRunInput()` and reruns without `session`). Migration must replace that retry path with session-backed continuity so the SDK owns the retry with session intact.

**Step 2: Write the acceptance assertions**

```ts
it('does not replay orphaned provider-native assistant items from persisted history', async () => {
  // build persisted single-session state matching logged failure shape
  // assert next run input does not contain server-linked assistant item without its reasoning
});

it('retries 500 errors using SDK session continuity instead of app-managed replay', async () => {
  // Verify that on 500, the SDK retry path uses the same session object
  // (SDK's getResponseWithRetry retries; the app does not rebuild input via buildRunInput)
});
```

**Step 3: Run tests**

Run:

```bash
pnpm test -- src/__tests__/acceptance/session-continuity-regression.spec.ts
```

Expected:
- PASS

**Step 4: Final verification**

Run:

```bash
pnpm test -- src/__tests__/integration/agent-runtime.spec.ts src/__tests__/agents/utils/devTerminal.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/core/KaiAgentSession.spec.ts src/__tests__/infrastructure/persistence/services/AgentSessionRepository.spec.ts src/__tests__/infrastructure/persistence/services/ConversationThreadManager.spec.ts src/__tests__/acceptance/session-continuity-regression.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/__tests__/acceptance/session-continuity-regression.spec.ts
git commit -m "test: verify native session continuity against logged failures"
```
