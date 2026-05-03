# SDK Session + RunItem Migration Design

**Date:** 2026-03-29
**Status:** Approved for implementation
**Driven by:** custom-methods.md findings 1-3; 2026-03-28-native-sdk-session-decision-plan.md

---

## Overview

Two related migrations:

1. **Migration 1 — SdkSessionAdapter Integration** (custom-methods.md Finding 1)
   Replace `new MemorySession({ initialItems: filteredPrior })` with `SdkSessionAdapter` in `preparePortfolioSession`. The SDK session owns continuity; Kyte becomes a pure persistence backend.

2. **Migration 2 — RunItem Migration** (custom-methods.md Findings 2 & 3)
   Refactor `classifyTurnHistory` and `findLatestConnectKyteResult` to accept `RunItem[]` (the SDK discriminated union returned by `result.newItems`) instead of `AgentInputItem[]` with string-set type checks.

---

## Current State

```
loadConversationThread()
    ↓
filterHistoryForModel(prior) → filteredPrior  ← loses reasoning items
    ↓
new MemorySession({ initialItems: filteredPrior })  ← in-memory only, dead code SdkSessionAdapter unused
    ↓
buildPreInputItems()
    ├─ session.getItems() → filteredPrior
    └─ build contract from filteredPrior
    ↓
runAgentWithDevTerminalSupport(input, session)
    └─ result.newItems → RunItem[] (then cast to AgentInputItem[])
    ↓
result.history → AgentInputItem[] (not persisted by MemorySession)
persistPortfolioExecution()
    └─ userProfileService.updateUserProfile()  ← double-write to Kyte API
```

---

## Target State

```
loadConversationThread() → prior (full history, reasoning intact)
    ↓
new SdkSessionAdapter({ sessionId: sid, identity, initialHistory: prior })
    ↓
buildPreInputItems()
    ├─ session.getItems() → prior (from initialHistory cache, no API round-trip)
    └─ build contract from prior
    ↓
runAgentWithDevTerminalSupport(input, session)
    ├─ session.getItems() → prior (from initialHistory cache)
    └─ result.newItems → RunItem[]
    ↓
SdkSessionAdapter.addItems(result.newItems)  ← persists to Kyte API
    ↓
persistPortfolioExecution()
    └─ userProfileService.updateUserProfile(session metadata only)
```

---

## Migration 1 — SdkSessionAdapter Integration

### Change 1.1 — Replace MemorySession with SdkSessionAdapter

**File:** `src/agents/PortfolioAgent.ts`

**Line 9** — Remove:
```ts
import { MemorySession } from '@openai/agents';
```

**Add:**
```ts
import { SdkSessionAdapter } from '../../infrastructure/persistence/services/SdkSessionAdapter.js';
```

**Line 1008** — Replace:
```ts
const session = new MemorySession({ initialItems: filteredPrior });
```

With:
```ts
const session = new SdkSessionAdapter({
  sessionId: sid,
  identity: { aid: tenantScope.aid, uid: tenantScope.uid, wid: tenantScope.wid },
  initialHistory: prior,  // full thread; SdkSessionAdapter.getItems() returns this on first call
});
```

**Line 980** — Remove:
```ts
const filteredPrior = filterHistoryForModel(prior);
```

`initialHistory` is the unfiltered `prior`. `filterHistoryForModel` was a workaround for `MemorySession` not persisting. With `SdkSessionAdapter`, the full history goes in and `addItems` writes to Kyte API via `agentItemsToApiTurns`, which already filters to message-type items only.

### Change 1.2 — SdkSessionAdapter Initial History Behavior

`SdkSessionAdapter.getItems()` behavior with `initialHistory`:
- First call: returns `initialHistory`, sets `_cachedItems`, clears `_initialHistory`
- Subsequent calls within same instance: returns `_cachedItems` (no API call)
- If `initialHistory` is exhausted and `_cachedItems` is undefined: calls API via `_client.getSession()`

This is correct for the single-turn model: `preparePortfolioSession` creates one adapter per request, `buildPreInputItems` calls `getItems()` once, and `runAgentWithDevTerminalSupport` calls `getItems()` internally within the SDK runner.

### Change 1.3 — Update type annotation

**PreparedSession type (line 114):** `session: Session` — no change needed, `SdkSessionAdapter implements Session`.

---

## Migration 2 — RunItem Migration

### Change 2.1 — Refactor classifyTurnHistory

**File:** `src/agents/PortfolioAgent.ts`
**Lines 122-134** — Remove the hardcoded string sets:
```ts
const TOOL_CALL_TYPES = new Set([
  'function_call',
  'hosted_tool_call',
  'computer_call',
  'shell_call',
  'tool_search_call',
]);
const TOOL_RESULT_TYPES = new Set([
  'function_call_result',
  'tool_result',
]);
```

**Lines 204-210** — Remove:
```ts
private isToolCallItem(item: AgentInputItem): boolean {
  return TOOL_CALL_TYPES.has((item as { type?: string }).type ?? '');
}

private isToolResultItem(item: AgentInputItem): boolean {
  return TOOL_RESULT_TYPES.has((item as { type?: string }).type ?? '');
}
```

**Lines 255-284** — Replace signature and implementation:
```ts
private classifyTurnHistory(items: readonly RunItem[]): {
  toolCalls: RunItem[];
  toolResults: RunItem[];
  hasSuccessfulToolProof: boolean;
} {
  const toolCalls: RunItem[] = [];
  const toolResults: RunItem[] = [];
  let hasSuccessfulToolProof = false;

  for (const item of items) {
    if (item.type === 'tool_call') {
      toolCalls.push(item);
    }

    if (item.type !== 'tool_call_output') {
      continue;
    }

    toolResults.push(item);
    if (!hasSuccessfulToolProof && this.isSuccessfulToolCallOutput(item)) {
      hasSuccessfulToolProof = true;
    }
  }

  return { toolCalls, toolResults, hasSuccessfulToolProof };
}
```

**Add new helper (after classifyTurnHistory):**
```ts
private isSuccessfulToolCallOutput(item: ToolCallOutputItem): boolean {
  const payload = item.output;
  if (!this.isPlainObject(payload)) return false;
  const candidate = payload;
  if (candidate.success === true) return true;
  if (candidate.success === false) return false;
  if (candidate.connected === true) return true;
  if (candidate.action === 'send_login_link' && typeof candidate.link === 'string') return true;
  if (typeof candidate.error === 'string') return false;
  return false;
}
```

**Remove:** `private isSuccessfulToolResultItem(item: AgentInputItem)` (lines 238-253) — replaced by `isSuccessfulToolCallOutput` above.

### Change 2.2 — Refactor findLatestConnectKyteResult

**Line 826** — Replace:
```ts
private findLatestConnectKyteResult(
  items: AgentInputItem[]
): { item: Record<string, unknown>; payload: ConnectKytePayload } | null {
```

With:
```ts
private findLatestConnectKyteResult(
  items: RunItem[]
): { item: ToolCallOutputItem; payload: ConnectKytePayload } | null {
```

**Lines 829-841** — Replace implementation:
```ts
for (let index = items.length - 1; index >= 0; index -= 1) {
  const item = items[index];
  if (item.type !== 'tool_call') continue;
  if (this.extractToolName(item) !== CONNECT_KYTE_ACCOUNT_TOOL_NAME) continue;

  // Walk forward to find the corresponding output item
  const outputItem = items[index + 1];
  if (!outputItem || outputItem.type !== 'tool_call_output') continue;

  const payload = this.extractConnectKytePayloadFromOutput(outputItem);
  if (!payload) continue;

  return { item: outputItem, payload };
}
```

**Add new method:**
```ts
private extractConnectKytePayloadFromOutput(item: ToolCallOutputItem): ConnectKytePayload | null {
  return this.parseToolPayload(item.output);
}
```

**Lines 708-721** — Update `extractConnectKytePayload`:
```ts
private extractConnectKytePayload(
  item: Record<string, unknown> | undefined
): ConnectKytePayload | null {
  if (!item) return null;
  const payload = this.readParsedToolPayload(item);
  return this.parseToolPayload(payload);
}
```

Change `readParsedToolPayload` at **line 212-218** to accept the `RunItem` output type:
```ts
private readParsedToolPayload(item: unknown): unknown {
  return (
    this.parseUnknownToolPayload(item) ??
    this.parseUnknownToolPayload((item as { output?: unknown }).output)
  );
}
```

This collapses the multi-field fallback — `RunItem` has a single `output` field, not multiple candidates.

### Change 2.3 — Update call sites

**Line 568:**
```ts
const historyClassification = this.classifyTurnHistory(historyItems as RunItem[]);
```

**Line 569:**
```ts
const latestNewConnectResult = this.findLatestConnectKyteResult(turnItems as RunItem[]);
```

Where `turnItems = newItems as unknown as AgentInputItem[]` (line 567).

**Line 616** — Remove mutation:
```ts
// REMOVE: updateLastAssistantMessage(newItems as unknown as AgentInputItem[], finalOutput);
```

`finalOutput` is already the composed string. No downstream consumer reads from the mutated array.

### Change 2.4 — Update buildContractSystemItem call site

**Line 1149:**
```ts
const latestConnectResult = this.findLatestConnectKyteResult(input.assembledHistory as RunItem[]);
```

`assembledHistory` is still `AgentInputItem[]` from `session.getItems()`. Cast is safe here — `findLatestConnectKyteResult` now accepts `RunItem[]` and does discriminated union narrowing. The cast tells TypeScript the items are `RunItem`-like, which they are.

---

## Data Flow After Migration

### Turn N — SDK Session Lifecycle

1. `preparePortfolioSession` creates `SdkSessionAdapter` with `initialHistory: prior`
2. `buildPreInputItems` calls `session.getItems()` → returns `prior` from cache, no API call
3. Contract system item built from `prior`
4. `runAgentWithDevTerminalSupport(input, session)`:
   - SDK runner calls `session.getItems()` → returns `prior` from cache
   - Runner processes turn, generates `result.newItems`
   - Runner calls `session.addItems(result.newItems)` → `SdkSessionAdapter.addItems` writes to Kyte API
5. `persistPortfolioExecution` writes session metadata (sid, lastTraceId, etc.) to user profile

### Turn N+1

1. `loadConversationThread` fetches full thread from Kyte API → `prior`
2. `SdkSessionAdapter` created with `initialHistory: prior`
3. Same lifecycle as above

---

## Error Handling

### getItems failures
- API 404 → returns `[]` (handled by `ConversationHistoryApiClient.getSession`)
- Network error → `SdkSessionAdapter.getItems` catches, returns `[]` — turn starts fresh
- `initialHistory` set → returns it without calling API

### addItems failures
- Exception propagates — turn items are not persisted for this session
- Same behavior as previous `MemorySession` on crash
- `persistPortfolioExecution` still writes session metadata as fallback

### Retry path (500 errors)
- `isRetryableRunError` catches 500
- Retry re-runs with same `SdkSessionAdapter` instance
- `session.getItems()` returns `_cachedItems` (items from first run, no API call)
- Strictly better than current retry which rebuilds input without session

---

## Files Changed

| File | Changes |
|---|---|
| `src/agents/PortfolioAgent.ts` | Migration 1 + 2: SdkSessionAdapter wired, classifyTurnHistory/findLatestConnectKyteResult → RunItem |
| `src/__tests__/PortfolioAgent.spec.ts` | Update session assertions, add RunItem tests |

---

## Files NOT Changed

| File | Reason |
|---|---|
| `src/infrastructure/persistence/services/SdkSessionAdapter.ts` | Already correct; no structural change needed |
| `src/shared/utils/history.ts` | `filterHistoryForModel` kept for other callers (dev terminal preview) |
| `src/agents/utils/devTerminal.ts` | Already passes session through |
| `src/agents/core/runWithPolicies.ts` | Already forwards session |
| `src/shared/conversation/assistantOutput.ts` | Post-run mutation; removed from hot path |

---

## Testing

### Test 1 — SdkSessionAdapter initialHistory (new)
```ts
it('initialHistory is returned on first getItems() without API round-trip', async () => {
  const mockClient = { getSession: vi.fn(), addMessages: vi.fn() } as any;
  const adapter = new SdkSessionAdapter({
    sessionId: 'sid-1',
    identity,
    httpClient: mockClient,
    initialHistory: [{ type: 'message', role: 'user', content: 'hello' } as AgentInputItem],
  });

  const items = await adapter.getItems();
  expect(items).toHaveLength(1);
  expect(mockClient.getSession).not.toHaveBeenCalled();
});
```

### Test 2 — classifyTurnHistory on RunItem (new)
```ts
it('classifyTurnHistory uses RunItem discriminated union, not string sets', async () => {
  const toolCallItem = { type: 'tool_call', name: 'connect_kyte_account' } as RunItem;
  const toolOutputItem = { type: 'tool_call_output', output: '{"success": true}' } as unknown as RunItem;

  const result = agent.classifyTurnHistory([toolCallItem, toolOutputItem] as RunItem[]);
  expect(result.toolCalls).toHaveLength(1);
  expect(result.toolResults).toHaveLength(1);
  expect(result.hasSuccessfulToolProof).toBe(true);
});
```

### Test 3 — SdkSessionAdapter integration in PortfolioAgent (update existing)
```ts
// Replace MemorySession assertion
expect(session).toBeInstanceOf(SdkSessionAdapter);
expect(session.getSessionId()).toBe(sid);
```

---

## Risks and Mitigations

| Risk | Likelihood | Mitigation |
|---|---|---|
| Reasoning items still dropped on persist | Medium | `toConversationMessage` already filters non-message items. This is a pre-existing limitation, not introduced by this migration. Reasoning items do survive in the session cache for the duration of a turn. |
| `buildContractSystemItem` called after `initialHistory` consumed | Low | `buildPreInputItems` calls `getItems()` once per turn. SDK runner calls `getItems()` internally. Both happen before `addItems`. Cache is valid at both call sites. |
| `filterHistoryForModel` removed breaks other callers | Low | `devTerminal.ts` still uses `filterHistoryForModel` for preview; not changed. Only removed from session path in `PortfolioAgent.preparePortfolioSession`. |
| RunItem cast `as RunItem[]` on `result.history` | Low | `result.history` is `AgentInputItem[]` from SDK. Cast is safe — `classifyTurnHistory` now accepts `RunItem[]` and does discriminated narrowing. |

---

## Implementation Order

1. **Wire SdkSessionAdapter** — replace MemorySession, remove filterHistoryForModel call
2. **Run PortfolioAgent tests** — verify session integration works
3. **Migrate classifyTurnHistory** — RunItem discriminated union, remove string sets
4. **Migrate findLatestConnectKyteResult** — RunItem input, direct output access
5. **Remove updateLastAssistantMessage mutation** — verify no downstream consumer
6. **Update PortfolioAgent.spec.ts** — session type + RunItem tests
7. **Run full suite**
