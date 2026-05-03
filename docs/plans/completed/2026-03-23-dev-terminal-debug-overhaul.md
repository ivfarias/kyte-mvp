# Dev Terminal Debug Overhaul

**Date:** 2026-03-23
**Scope:** `src/agents/utils/devTerminal.ts`, `src/presentation/cli/dev-terminal.ts`, new `src/agents/utils/DevSessionCollector.ts`

---

## Goals

1. **Clean up** dead code from `devTerminal.ts` (utils).
2. **Visibility** — show what the agent sees (prompt, tools, args, results) gated by `AGENTS_TRACING=1`.
3. **Session reports** — human-readable terminal summary + structured JSON files on `quit`/`exit`.

---

## Section 1 — Cleanup (`src/agents/utils/devTerminal.ts`)

### Remove

- `logKyteDebugBoundary` — kyte-specific relic using `console.error` with `KYTE_TRACE` prefix.
- `summarizeHistoryItem`, `previewDiagnosticValue` — only served `logKyteDebugBoundary`.
- `LifecycleLogState` type, `agentLoggingState` WeakMap, `markLifecycleEvent` — `sawEvents` is set but never read. Double-registration prevention replaced by a plain `Set<Agent>`.
- `preCount` field in `RunWithDevTerminalOptions` — declared and passed in, never used.

### Keep and tighten

- `toPreview`, `toFinalText` — useful utilities, unchanged.
- `ensureLifecycleLogging` — refactored to use `Set<Agent>` for deduplication instead of the WeakMap/state machinery.
- `previewHistoryForDevTerminal` — stays, but writes to `console.log` (not `logger.debug`) so it's always visible in dev.
- `runAgentWithDevTerminalSupport` — core orchestration, stays. Gains an optional `collector?: DevSessionCollector` param.

---

## Section 2 — Session Telemetry Collector

**New file:** `src/agents/utils/DevSessionCollector.ts`

```
DevSessionCollector
  ├── recordMessage(role, text, durationMs)
  ├── recordToolCall(name, args, result, durationMs, success)
  ├── recordError(source, error)              ← deduplicates by message string
  ├── recordAgentSetup(setup)                 ← called once at agent init
  ├── buildTerminalSummary() → string         ← chalk-formatted human summary
  └── writeReports(dir: string) → Promise<void>  ← writes 4 JSON files
```

### Error deduplication

Errors are keyed by message string. First occurrence is stored with `count: 1`. Subsequent identical errors increment `count` and update `lastSeenAt`. Live output fires once per unique error; repeats are silently counted.

### Wiring

- Created once in `dev-terminal.ts` at startup.
- Passed as optional `collector` into `runAgentWithDevTerminalSupport`.
- Lifecycle hooks (`onToolEnd`, `onToolError`, `onHandoff`) forward events to collector alongside existing `console.log` output.
- No collector = current behavior unchanged (nothing breaks outside dev terminal).

### Agent setup capture

Recorded once when `ensureLifecycleLogging` is called:
- model name, maxTurns, tool names list
- system prompt preview (first 400 chars)
- userId, sessionId, startedAt

---

## Section 3 — Live Visibility Layer

**Gate:** `AGENTS_TRACING=1`

When enabled, each turn prints a structured header before the agent response:

```
[DEV] ─── Turn 3 ──────────────────────────────
[DEV] Model:     gpt-5-mini  maxTurns=6
[DEV] Tools:     get_user_profile, connect_kyte_account, get_sales_summary (+4)
[DEV] Prompt:    "You are Kai, Kyte's AI business assistant. Your goal is to..."
[DEV] ────────────────────────────────────────────
```

Lifecycle hook output gains args + result previews (currently only name is shown):

```
[DEV][hooks] Tool → connect_kyte_account  args={"userId":"55999..."}
[DEV][hooks] Tool ← connect_kyte_account  result={"status":"connected"} [112ms]
[DEV][hooks] Tool ✖ get_sales_summary  Error: timeout after 35000ms
[DEV][hooks] Handoff ↪ FinanceAgent
```

Without `AGENTS_TRACING=1`: no output, but collector still records everything silently.

### console.log rule

All dev terminal output uses `console.log`. No `logger.debug` (invisible in terminal). `console.error` reserved for actual fatal errors only (correct stream).

Prompt preview truncated to 120 chars in terminal (full version in `agent-setup.json`). Tool list shows first 4 names then `(+N)`.

---

## Section 4 — Exit Report: Terminal

Printed immediately before the goodbye message on `quit`/`exit`:

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  SESSION SUMMARY  2026-03-23 15:42:01  (4m 32s)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  User:     55999123456  |  Session: sess-1742740921
  Model:    gpt-5-mini   |  Turns:   6 max

  CONVERSATION  (6 exchanges)
  • [00:04]  You: oi
  • [00:04]  Kai: Olá! Como posso ajudar?  [1.2s]
  • [01:12]  You: conecta minha conta
  • [01:15]  Kai: Claro! Aqui está o link...  [3.1s]

  TOOL CALLS  (8 total)
  • get_user_profile        [45ms]  ✓
  • connect_kyte_account    [120ms] ✓  ×3
  • get_sales_summary       [89ms]  ✓
  • fetch_ltm_entries       [34ms]  ✓

  ERRORS  (2 unique)
  ✖ RunPolicyError: Run timeout after 35000ms   ×1
  ✖ Container is expired                         ×1

  Reports → ./logs/dev-session-20260323-154201/
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

**Format rules:**
- Timestamps relative to session start (`[01:12]`).
- Repeated tool calls collapsed with `×N`.
- Errors show count, no stack (stack is in file).
- Conversation messages truncated to 80 chars.
- Uses existing `palette` colors from `dev-terminal.ts`.

---

## Section 5 — Exit Report: Files

**Output directory:** `./logs/dev-session-YYYYMMDD-HHmmss/`

### `agent-setup.json`
```json
{
  "startedAt": "2026-03-23T15:42:01.000Z",
  "userId": "55999123456",
  "sessionId": "sess-1742740921",
  "model": "gpt-5-mini",
  "maxTurns": 6,
  "tools": ["get_user_profile", "connect_kyte_account", "get_sales_summary"],
  "systemPrompt": "You are Kai, Kyte's AI business assistant..."
}
```

### `conversation.json`
Array of message entries:
```json
[
  { "role": "user", "text": "conecta minha conta", "at": "2026-03-23T15:43:12.000Z" },
  { "role": "agent", "text": "Claro! Aqui está...", "at": "2026-03-23T15:43:15.000Z", "durationMs": 3100 }
]
```

### `tools.json`
Array of tool call entries:
```json
[
  {
    "name": "connect_kyte_account",
    "args": { "userId": "55999..." },
    "result": { "status": "connected" },
    "durationMs": 120,
    "success": true,
    "at": "2026-03-23T15:43:13.000Z"
  }
]
```

### `errors.json`
Array of deduplicated error entries:
```json
[
  {
    "source": "runAgentWithDevTerminalSupport",
    "message": "Run timeout after 35000ms",
    "stack": "RunPolicyError: Run timeout...\n    at ...",
    "count": 1,
    "firstSeenAt": "2026-03-23T15:43:20.000Z",
    "lastSeenAt": "2026-03-23T15:43:20.000Z"
  }
]
```

**File format rules:** No chalk, no truncation, full stacks, full system prompt. Optimized for agent consumption.

---

## Files Touched

| File | Change |
|---|---|
| `src/agents/utils/devTerminal.ts` | Remove dead code, refactor `ensureLifecycleLogging`, add collector wiring, enhance hook output |
| `src/agents/utils/DevSessionCollector.ts` | New file |
| `src/presentation/cli/dev-terminal.ts` | Instantiate collector, wire to `processMessage`, print terminal summary + write files on exit |
