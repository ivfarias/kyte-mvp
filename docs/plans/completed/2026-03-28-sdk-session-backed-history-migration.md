# SDK Session-Backed History Migration Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Replace manual `AgentInputItem[]` replay with an SDK-managed `Session` backed by a full-fidelity single-session-per-user store, so continuity is replay-safe and the missing-reasoning `400` cannot be reintroduced by persistence.

**Architecture:** The current runtime manually loads history, filters it, prepends it to the next run, and persists raw `history` while the external Conversation API stores only transcript-style user/assistant messages. That representation mismatch is the root architectural problem. The fix is to introduce an app-owned persistent session store for full-fidelity agent items, wrap it in a custom OpenAI Agents `Session` implementation, pass that `session` into SDK runs, and demote the Conversation API to transcript/audit only.

**Tech Stack:** TypeScript, OpenAI Agents JS SDK, MongoDB persistence layer, Vitest, existing Conversation API client.

---

### Task 1: Lock the Broken Continuity Behavior With Regression Tests

**Files:**
- Modify: `src/__tests__/PortfolioAgent.spec.ts`
- Modify: `src/__tests__/integration/agent-runtime.spec.ts`
- Modify: `src/__tests__/agents/utils/devTerminal.spec.ts`

**Step 1: Write the failing PortfolioAgent regression**

Add a test that flips the current continuity expectation from “manual replay” to “session-backed continuity”.

```ts
it('uses an SDK session for continuity instead of prepending persisted history into run input', async () => {
  (userProfileServiceMock.loadConversationThread as Mock).mockResolvedValue([
    {
      id: 'msg_orphaned',
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'old reply' }],
      providerData: { phase: 'final_answer' },
    },
  ]);

  runAgentSpy.mockResolvedValue({
    finalText: 'nova resposta',
    history: [],
  });

  const agent = new PortfolioAgent(userProfileServiceMock);
  await agent.processMessage('nova pergunta', { userId: '551199999999' });

  const passedRunInput = runAgentSpy.mock.calls[0][0];
  expect(passedRunInput.input).toEqual('nova pergunta');
  expect(passedRunInput.session).toBeDefined();
});
```

**Step 2: Write the failing runner-policy regression**

Add a test proving `runWithPolicies` can forward `session` to the SDK runner.

```ts
it('passes session through to the runner', async () => {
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

**Step 3: Write the failing dev-terminal regression**

Add a test proving `runAgentWithDevTerminalSupport` forwards `session`, not only `previousResponseId`.

```ts
it('forwards session in streaming mode', async () => {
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

**Step 4: Run tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/integration/agent-runtime.spec.ts src/__tests__/agents/utils/devTerminal.spec.ts
```

Expected:
- FAIL because `runWithPolicies` does not accept `session`
- FAIL because `PortfolioAgent` still manually prepends history
- FAIL because `runAgentWithDevTerminalSupport` has no `session` option

**Step 5: Commit**

```bash
git add src/__tests__/PortfolioAgent.spec.ts src/__tests__/integration/agent-runtime.spec.ts src/__tests__/agents/utils/devTerminal.spec.ts
git commit -m "test: lock session-backed continuity regressions"
```

### Task 2: Introduce a Full-Fidelity Agent Session Store

**Files:**
- Create: `src/shared/types/agent/AgentSessionRecord.ts`
- Create: `src/infrastructure/persistence/services/AgentSessionRepository.ts`
- Create: `src/__tests__/infrastructure/persistence/services/AgentSessionRepository.spec.ts`
- Reference: `src/infrastructure/persistence/services/UserProfileRepository.ts`
- Reference: `src/shared/config/config.ts`

**Step 1: Write the failing repository test**

Add a repository roundtrip test that stores full-fidelity `AgentInputItem[]`, including reasoning and provider-native metadata.

```ts
it('round-trips full-fidelity agent items without transcript loss', async () => {
  const repo = new AgentSessionRepository(fakeCollection as any);
  const items = [
    { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Olá' }] },
    { type: 'reasoning', id: 'rs_1' },
    {
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'Oi' }],
      providerData: { phase: 'final_answer' },
    },
  ] as any[];

  await repo.replaceItems('uid-1', 'sid-1', items);
  await expect(repo.getItems('uid-1', 'sid-1')).resolves.toEqual(items);
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/infrastructure/persistence/services/AgentSessionRepository.spec.ts
```

Expected:
- FAIL because `AgentSessionRepository` does not exist

**Step 3: Write minimal repository implementation**

Create a record shape backed by the existing `threadCollection` config and implement explicit full-replacement semantics.

```ts
export interface AgentSessionRecord {
  userId: string;
  sessionId: string;
  items: AgentInputItem[];
  updatedAt: Date;
}

export class AgentSessionRepository {
  async getItems(userId: string, sessionId: string): Promise<AgentInputItem[]> {
    const doc = await this.collection.findOne({ userId, sessionId });
    return Array.isArray(doc?.items) ? (doc.items as AgentInputItem[]) : [];
  }

  async replaceItems(userId: string, sessionId: string, items: AgentInputItem[]): Promise<void> {
    await this.collection.updateOne(
      { userId, sessionId },
      { $set: { userId, sessionId, items, updatedAt: new Date() } },
      { upsert: true }
    );
  }
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm test -- src/__tests__/infrastructure/persistence/services/AgentSessionRepository.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/shared/types/agent/AgentSessionRecord.ts src/infrastructure/persistence/services/AgentSessionRepository.ts src/__tests__/infrastructure/persistence/services/AgentSessionRepository.spec.ts
git commit -m "feat: add full-fidelity agent session repository"
```

### Task 3: Implement a Custom OpenAI Agents Session Adapter

**Files:**
- Create: `src/agents/core/KaiAgentSession.ts`
- Create: `src/__tests__/agents/core/KaiAgentSession.spec.ts`
- Reference: Context7 `/openai/openai-agents-js` sessions guide

**Step 1: Write the failing adapter test**

Add a test for the required `Session` behavior: `addItems`, `getItems`, `popItem`, `clear`, `getOrCreateSessionId`.

```ts
it('implements the Session contract over the repository', async () => {
  const repo = {
    getItems: vi.fn().mockResolvedValue([]),
    replaceItems: vi.fn().mockResolvedValue(undefined),
  };
  const session = new KaiAgentSession({
    userId: 'uid-1',
    sessionId: 'sid-1',
    repository: repo as any,
  });

  await session.addItems([{ type: 'message', role: 'user', content: 'hello' } as any]);
  await expect(session.getItems()).resolves.toHaveLength(1);
  await session.popItem();
  await expect(session.getItems()).resolves.toHaveLength(0);
  await expect(session.getOrCreateSessionId()).resolves.toBe('sid-1');
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/agents/core/KaiAgentSession.spec.ts
```

Expected:
- FAIL because `KaiAgentSession` does not exist

**Step 3: Write minimal adapter implementation**

```ts
export class KaiAgentSession implements Session {
  constructor(private readonly input: {
    userId: string;
    sessionId: string;
    repository: AgentSessionRepository;
  }) {}

  async addItems(items: AgentInputItem[]): Promise<void> {
    const existing = await this.getItems();
    await this.input.repository.replaceItems(this.input.userId, this.input.sessionId, [...existing, ...items]);
  }

  async getItems(): Promise<AgentInputItem[]> {
    return await this.input.repository.getItems(this.input.userId, this.input.sessionId);
  }

  async popItem(): Promise<AgentInputItem | undefined> {
    const existing = await this.getItems();
    const next = existing.slice(0, -1);
    const popped = existing.at(-1);
    await this.input.repository.replaceItems(this.input.userId, this.input.sessionId, next);
    return popped;
  }

  async clear(): Promise<void> {
    await this.input.repository.replaceItems(this.input.userId, this.input.sessionId, []);
  }

  async getOrCreateSessionId(): Promise<string> {
    return this.input.sessionId;
  }
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm test -- src/__tests__/agents/core/KaiAgentSession.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/core/KaiAgentSession.ts src/__tests__/agents/core/KaiAgentSession.spec.ts
git commit -m "feat: add sdk session adapter for kai history"
```

### Task 4: Wire the SDK Session Into the Runner Path

**Files:**
- Modify: `src/agents/core/runWithPolicies.ts`
- Modify: `src/agents/utils/devTerminal.ts`
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/__tests__/integration/agent-runtime.spec.ts`
- Modify: `src/__tests__/agents/utils/devTerminal.spec.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`

**Step 1: Make the runner wrapper accept `session`**

Add a `session` field to `RunWithPoliciesInput` and forward it to `run(...)`.

```ts
import type { Session } from '@openai/agents';

export interface RunWithPoliciesInput {
  // ...
  session?: Session;
}

runner(input.agent as any, input.input as any, {
  context,
  maxTurns: input.maxTurns,
  previousResponseId: input.previousResponseId,
  session: input.session,
  signal: runController.signal,
} as any)
```

**Step 2: Run runner-policy tests**

Run:

```bash
pnpm test -- src/__tests__/integration/agent-runtime.spec.ts
```

Expected:
- PASS for the new `session` forwarding test

**Step 3: Build the session in PortfolioAgent and stop prepending loaded history**

In `preparePortfolioSession`, create `KaiAgentSession` from `userId + sid`, stop loading thread items for replay, and stop putting `sanitizedPriorWindow` into `items`.

```ts
const sdkSession = new KaiAgentSession({
  userId: input.userId,
  sessionId: sid,
  repository: this.agentSessionRepository,
});

return {
  // ...
  sdkSession,
};
```

And in the run call:

```ts
({ history, finalText } = await runAgentWithDevTerminalSupport({
  agent,
  input: message,
  session: prepared.sdkSession,
  // ...
}));
```

**Step 4: Update dev-terminal support to forward `session`**

```ts
type RunWithDevTerminalOptions = {
  // ...
  session?: Session;
};

runner.run(agent, input, {
  context: runContext,
  stream: true,
  maxTurns,
  previousResponseId,
  session,
  signal: runController.signal,
});
```

**Step 5: Run focused tests and make them pass**

Run:

```bash
pnpm test -- src/__tests__/integration/agent-runtime.spec.ts src/__tests__/agents/utils/devTerminal.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- PASS
- old assertions about app-managed history / `previousResponseId` being undefined are updated to session-backed continuity

**Step 6: Commit**

```bash
git add src/agents/core/runWithPolicies.ts src/agents/utils/devTerminal.ts src/agents/PortfolioAgent.ts src/__tests__/integration/agent-runtime.spec.ts src/__tests__/agents/utils/devTerminal.spec.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "feat: wire sdk sessions into kai runner path"
```

### Task 5: Demote the Conversation API to Transcript Sink Only

**Files:**
- Modify: `src/infrastructure/persistence/services/UserProfileService.ts`
- Modify: `src/infrastructure/persistence/services/ConversationThreadManager.ts`
- Modify: `src/shared/mappers/conversation.ts`
- Create: `src/__tests__/infrastructure/persistence/services/ConversationThreadManager.spec.ts` additions

**Step 1: Write the failing persistence-shape test**

Add a test proving the transcript sink no longer serves as the replay source and only stores transcript-safe user/assistant messages.

```ts
it('stores transcript messages for audit without being used as replay-ready agent history', async () => {
  const messages = [
    { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Olá' }] },
    { type: 'reasoning', id: 'rs_1' },
    { id: 'msg_1', type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Oi' }] },
  ] as any[];

  const turns = agentItemsToApiTurns(messages);
  expect(turns).toEqual([
    { role: 'user', message: 'Olá', content: 'Olá', type: 'message', timestamp: expect.any(String), metadata: undefined },
    { role: 'assistant', message: 'Oi', content: 'Oi', type: 'message', timestamp: expect.any(String), metadata: undefined },
  ]);
});
```

**Step 2: Stop using `loadConversationThread` for replay**

Remove the call from `PortfolioAgent.preparePortfolioSession` and keep `ConversationThreadManager` only for transcript/audit write paths.

```ts
const [ltmEntries] = await Promise.all([
  this.fetchRecentProfileLtm(tenantScope),
]);
```

**Step 3: Rename or document the semantics in code**

Rename methods or add comments so `ConversationThreadManager` is clearly transcript-oriented.

```ts
/**
 * Transcript sink only.
 * Not replay-safe for OpenAI Responses continuity because it stores user/assistant text only.
 */
```

**Step 4: Run persistence tests**

Run:

```bash
pnpm test -- src/__tests__/infrastructure/persistence/services/ConversationThreadManager.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/infrastructure/persistence/services/UserProfileService.ts src/infrastructure/persistence/services/ConversationThreadManager.ts src/shared/mappers/conversation.ts src/__tests__/infrastructure/persistence/services/ConversationThreadManager.spec.ts
git commit -m "refactor: demote conversation api to transcript sink"
```

### Task 6: Add Reproduction Coverage for the Logged Failure Shape

**Files:**
- Create: `src/__tests__/acceptance/session-history-replay.acceptance.spec.ts`
- Reference: `logs/dev-session-20260328-194702/runtime-turns.json`
- Reference: `logs/dev-session-20260328-194702/errors.json`

**Step 1: Write the failing acceptance test**

Encode the real broken shape from `194702`: provider-native assistant message ID, no reasoning item, resumed single-session conversation.

```ts
it('does not replay persisted provider-native assistant items without reasoning into the next run', async () => {
  const repository = new InMemoryAgentSessionRepository([
    {
      type: 'message',
      role: 'user',
      content: [{ type: 'input_text', text: 'Oi? Parece que desconectamos' }],
    },
    {
      id: 'msg_03e647b48252d5230069c85a4048fc819d966cdd10e6adcf8d',
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'Sim, voltou. Pode mandar.' }],
      providerData: { phase: 'final_answer' },
    },
  ]);

  const session = new KaiAgentSession({ userId: '5572991604758', sessionId: '1774737679553_e1ec', repository });
  const items = await session.getItems();

  expect(JSON.stringify(items)).not.toContain('msg_03e647b48252d5230069c85a4048fc819d966cdd10e6adcf8d');
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/acceptance/session-history-replay.acceptance.spec.ts
```

Expected:
- FAIL until persisted items are normalized for session storage

**Step 3: Add normalization at the session-store boundary**

Before `replaceItems`, persist only replay-safe `AgentInputItem[]`:
- keep reasoning items when present
- strip provider-native assistant IDs/metadata that would imply server-linked replay if their dependencies are absent
- keep plain user/assistant messages

```ts
function normalizeItemsForSession(items: AgentInputItem[]): AgentInputItem[] {
  return items.map((item) => {
    if (item.type === 'message' && item.role === 'assistant') {
      const { id, providerData, status, ...rest } = item as any;
      return rest as AgentInputItem;
    }
    return item;
  });
}
```

**Step 4: Run the acceptance test**

Run:

```bash
pnpm test -- src/__tests__/acceptance/session-history-replay.acceptance.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/__tests__/acceptance/session-history-replay.acceptance.spec.ts src/infrastructure/persistence/services/AgentSessionRepository.ts
git commit -m "test: cover logged missing-reasoning replay failure"
```

### Task 7: Update Dev-Terminal Messaging and Remove Dead Manual Replay Paths

**Files:**
- Modify: `src/presentation/cli/dev-terminal.ts`
- Modify: `src/shared/utils/history.ts`
- Modify: `src/__tests__/shared/utils/history.spec.ts`
- Modify: `src/__tests__/dev-terminal.spec.ts`

**Step 1: Update the dev-terminal banner text**

Change the misleading statement:

```ts
DevTerminal.text("Talk directly to agents using the production routing/session stack (no WhatsApp network transport).")
```

**Step 2: Delete dead manual replay helpers**

After the SDK session migration, remove history helpers that only existed to assemble manual replay windows.

```ts
// Remove or reduce filterHistoryForModel to transcript-only debug utilities if no longer used for run input.
```

**Step 3: Run targeted tests**

Run:

```bash
pnpm test -- src/__tests__/shared/utils/history.spec.ts src/__tests__/dev-terminal.spec.ts
```

Expected:
- PASS

**Step 4: Run the full focused verification set**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/integration/agent-runtime.spec.ts src/__tests__/agents/utils/devTerminal.spec.ts src/__tests__/infrastructure/persistence/services/AgentSessionRepository.spec.ts src/__tests__/agents/core/KaiAgentSession.spec.ts src/__tests__/infrastructure/persistence/services/ConversationThreadManager.spec.ts src/__tests__/acceptance/session-history-replay.acceptance.spec.ts
```

Expected:
- PASS
- no test still asserts “app-managed history instead of previousResponseId”

**Step 5: Commit**

```bash
git add src/presentation/cli/dev-terminal.ts src/shared/utils/history.ts src/__tests__/shared/utils/history.spec.ts src/__tests__/dev-terminal.spec.ts
git commit -m "refactor: remove dead manual replay assumptions"
```

### Task 8: Final Verification Against the Production Invariant

**Files:**
- No code changes expected
- Reference: `logs/dev-session-20260328-194702/errors.json`
- Reference: `logs/dev-session-20260328-194702/runtime-turns.json`

**Step 1: Run the full test slice**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/integration/agent-runtime.spec.ts src/__tests__/agents/utils/devTerminal.spec.ts src/__tests__/infrastructure/persistence/services/AgentSessionRepository.spec.ts src/__tests__/agents/core/KaiAgentSession.spec.ts src/__tests__/infrastructure/persistence/services/ConversationThreadManager.spec.ts src/__tests__/acceptance/session-history-replay.acceptance.spec.ts src/__tests__/shared/utils/history.spec.ts src/__tests__/dev-terminal.spec.ts
```

Expected:
- PASS

**Step 2: Reproduce the reconnect scenario in dev-terminal**

Run:

```bash
pnpm run dev:terminal
```

Then send:

```text
Oi? Parece que desconectamos
Sim, era sobre o Kyte
```

Expected:
- no `400 Item 'msg_...' ... without its required 'reasoning' item`
- the new turn uses the same single session ID
- no manual replay of orphaned provider-native assistant items appears in the runtime log

**Step 3: Commit**

```bash
git add .
git commit -m "chore: verify sdk session-backed continuity migration"
```
