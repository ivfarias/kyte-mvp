# Parallel Code Audit — Kai v2

**Date:** 2026-04-08
**Scope:** `Documents/Development/kyte/kai-v2/kai/src/` — 50+ TypeScript source files
**Method:** Three parallel subagents reviewing reuse, quality, and efficiency dimensions independently

---

## Overview

The audit surfaced **52 distinct findings** across reuse (15), quality (23), and efficiency (14) dimensions. Several patterns are systemic — fixing them once would resolve dozens of individual issues. The most impactful fixes are clustered in shared utilities, logging infrastructure, and a few large files that need decomposition.

---

## I. Code Reuse Issues

### Critical duplication (3+ copies)

| File | Issue | Suggestion |
|------|-------|------------|
| `src/presentation/cli/LocalMediaHarness.ts` + `src/infrastructure/persistence/services/MediaProcessingService.ts` | `extractResponseText` — nearly identical OpenAI response text extraction in two files | Extract to `src/shared/utils/openaiResponse.ts` |
| All 14+ files using `process.env.NODE_ENV !== 'test'` guard | Manual conditional guard repeated across ~14 files around logging calls | Create a shared logger wrapper (e.g., `createLogger(suppressInTest: true)`) |
| `src/presentation/cli/LocalMediaHarness.ts` + `src/infrastructure/persistence/services/MediaProcessingService.ts` | `EXTENSION_TO_MIME` map in one, `mimeToExt` reverse map in the other — mirror images | Create `src/shared/constants/mimeTypes.ts` with bidirectional mapping |

### Other reuse issues

| File | Issue | Suggestion |
|------|-------|------------|
| `src/presentation/cli/dev-terminal.ts` | `generateRandomDigits` standalone local function | Move to `src/shared/utils/id.ts` alongside `generateOperationalId` |
| `src/presentation/cli/devTerminalContext.ts` | `toOptionalString` duplicates `asString` from `src/shared/utils/stringHelpers.ts` | Use `asString` directly, or extend it to accept optional defaults |
| `src/presentation/api/heartbeat/tick.ts` + `src/server.ts` | Bearer auth pattern (extract header, `timingSafeBearerMatch`, 401) duplicated in both files | Extract to `src/shared/utils/cronAuth.ts` helper: `requireCronAuth(request, reply, secret)` |

---

## II. Code Quality Issues

### High-priority structural

| File | Issue | Suggestion |
|------|-------|------------|
| `src/presentation/api/heartbeat/tick.ts` | Module-level `cachedRuntime` singleton captures services and config as closures — hidden global mutable state, untestable without deep mocking | Pass `HeartbeatOrchestrator` and secret as constructor-injected dependencies |
| `src/presentation/cli/dev-terminal.ts` | **God class — 1098 lines.** Handles CLI loop, command routing, user management, scenario execution, media handling, DB cleanup. `runLoop` alone is 60-line `while(true)` with 10+ branches | Extract command handlers (`handleUserCommand`, `handleMediaCommand`, etc.) into dedicated classes |
| `src/server.ts` | `collectRegisteredToolSchemas` uses `(tool as any)?.parameters` — unsafe cast bypassing type system | Use a typed `ToolLike` interface with known `parameters` shape |
| `src/server.ts` | `timingSafeBearerMatch` silently passes if `config.cron.secret` is falsy (empty string), defeating auth entirely | Validate secret is non-empty at startup, return 401 immediately if missing |
| `src/tools/skills/index.ts` | `asUnknownTool<TContext>(tool: Tool<TContext>): Tool` uses double cast (`as unknown as Tool`) — structural type incompatibility workaround | Investigate and fix the root type mismatch rather than silencing it |

### Medium-priority code smells

| File | Issue | Suggestion |
|------|-------|------------|
| `src/tools/skills/shared.ts` | `DraftSkillInputSchema` uses `.passthrough()` — undermines schema validation guarantees | Remove `.passthrough()`, use `.strict()`, or document why it's intentional |
| `src/tools/skills/shared.ts` | `upsertSkill` and `removeSkill` call `cloneSkillDefinition` on every call — pure GC overhead with no benefit (only primitives in `HeartbeatRule`) | Remove clones; caller's responsibility to clone if needed |
| `src/tools/skills/shared.ts` | `getSkillToolContext` returns `{ctx, userId} | {error}` — error typed as `ReturnType<typeof createErrorResponse>` not a literal discriminated union | Use proper discriminated union: `{ok: true; ctx: AppRunContext; userId: string} \| {ok: false; error: ToolErrorResponse}` |
| `src/presentation/web/controllers/WhatsAppController.ts` | `scheduleBackgroundTask` swallows `waitUntil` failure silently with no logging or retry | Log error before falling back to `setImmediate`, at minimum for debugging |
| `src/presentation/web/controllers/WhatsAppController.ts` | `enqueueMessageProcessing` returns immediately-invoked async IIFE — obscures async nature, makes error handling hard to trace | Define a named private async method and call it directly |
| `src/infrastructure/messaging/WhatsAppRouter.ts` | `buildIngress` uses spread with conditional keys: `...(base.flags && {flags: base.flags})` — makes it impossible to distinguish missing vs explicitly undefined | Use explicit object builder with clear type narrowing |
| `src/infrastructure/messaging/WhatsAppRouter.ts` | `RouterResult.thread?: any` — `any` typed field defeats TypeScript's type safety | Define a proper `RouterThread` type, or remove `thread` from `RouterResult` |
| `src/infrastructure/cron/PostInactivityMemoryCron.ts` | `extractBusinessSignals` embeds `JSON.stringify(currentBusiness)` directly in a prompt string — fragile, no size limit | Pass `currentBusiness` as a structured field in the messages array |
| `src/infrastructure/cron/PostInactivityMemoryCron.ts` | `normalizeBusinessPayload` uses manual entries array with 9 hardcoded field mappings — verbose and error-prone | Define `BusinessProfileFieldConfig` type; use `Object.entries` with config map |
| `src/tools/utilities/responseUtils.ts` | `createSuccessResponse` uses conditional spreading: `options?.data && {data: options.data}` — verbose, depends on falsy/truthy evaluation | Explicit conditional: `const data = options?.data ? {data: options.data} : {}` |
| `src/presentation/web/controllers/KaiController.ts` | `createConversationSession` hardcodes `_id: \`mb_${session.sessionId}_0001\`` — magic values `_0001` and `mb_` with no explanation | Extract to named constants, document why specific values are required |
| `src/tools/validation/schemaValidator.ts` | `findOpenAiSchemaCompatibilityIssues` uses duck-typing (`isRecordLike`, `'properties' in schemaNode`) instead of proper Zod type narrowing | Use `safeParse` result to get typed JSON schema, then use typed walk function |
| `src/presentation/web/routes/KaiRoutes.ts` | `KaiRouteDeps.smartAssistantClient` is optional but `KaiController` has a default — implicit optionality not in type contract | Make `smartAssistantClient` required in `KaiRouteDeps` or make default explicit |

---

## III. Efficiency Issues

| File | Issue | Suggestion |
|------|-------|------------|
| `src/infrastructure/persistence/services/ConversationThreadManager.ts` | `syncMetaFromServer` closure fetches full session via `client.getSession(sessionId)` just to read `serverCount` and `lastHash` — expensive round-trip defeating delta-saving | Refetch just count/lastHash in a lightweight query, or parallelize with other async work |
| `src/infrastructure/persistence/services/HeartbeatRuleService.ts` | `cloneRule()` called on every return path — `HeartbeatRule` contains only primitives, pure overhead with zero safety benefit | Remove all `cloneRule` calls, return repository results directly |
| `src/infrastructure/persistence/repositories/HeartbeatRuleRepository.ts` | `ensureIndexes` awaits the same promise on every `getCollection` call after first resolve — still a no-op await on each request after resolution | Cache the result (not just the promise): `if (ensureIndexComplete) return; else await` |
| `src/infrastructure/persistence/services/CacheService.ts` | `set()` eviction condition `cache.size >= maxEntries && !cache.has(key)` — if cache has exactly `maxEntries` and key already exists, no eviction and size grows beyond `maxEntries` | Use `cache.size > this.maxEntries`; evict enough entries (e.g., 10%) in one pass |
| `src/presentation/web/controllers/WhatsAppController.ts` | `scheduleBackgroundTask` called in sequential `for` loop — independent tasks awaited one-by-one with no concurrency | Use `Promise.all` over mapped tasks; preserve error isolation |
| `src/presentation/web/controllers/WhatsAppController.ts` | Full `WhatsAppInboundPipeline` constructed in every `enqueueMessageProcessing` call — new instance per message even though handlers are static | Move pipeline instantiation outside closure, cache per instance |
| `src/infrastructure/persistence/services/UserProfileService.ts` | `normalizeConversationThread` does `[...items]` shallow spread just to return the same array — unnecessary copy on every load path | Return `items` directly; clone only on write path (`saveConversationThread`) |
| `src/shared/mappers/conversation.ts` | `agentItemsToConversationMessages` and `agentItemsToApiTurns` each iterate full history with `filter`/`map` — two full passes over same data | Combine into single pass producing both outputs |
| `src/infrastructure/langfuse/cxTelemetry.ts` | `emitCxAuthAlert` does all destructuring, masking, and payload building before `startEventObservation` / `endObservation` return early as noops | Return early at top if `!config.langfuse.enabled` before any construction |
| `src/tools/heartbeat/scheduleReminder.tool.ts` | `getLocaleInfoByUserId` called synchronously inside `execute` for every reminder — redundant if already cached elsewhere | Pass locale/timezone via `runContext`; cache per `userId` within tool execution |
| `src/tools/profile/updateUserProfile.tool.ts` | `normalizeCompletedSteps` builds two intermediate arrays + `Set` just to deduplicate; identical pattern in `normalizeBoundedArray` | Extract shared `deduplicateAndSlice(arr, max)` helper |
| `src/agents/skills/SkillResolver.ts` | `hasTextTriggeredSkills` / `hasRuntimeOnlySkills` checked separately, iterating twice before early return | Compute both in a single pass before the early return |
| `src/tools/skills/shared.ts` | `buildDraftPreview` calls `resolveSkills` then `buildSkillsContract` every time — non-hot path but still constructs synthetic objects each call | Memoize results or lazy-load `SkillResolver` dependencies only when draft preview needed |

---

## Recommendations (by priority)

### P0 — Fix before next sprint

1. **Shared logger wrapper** — the `NODE_ENV !== 'test'` guard appears in 14 files. One utility (`src/shared/utils/logger.ts`) eliminates 14+ code smell instances.
2. **Bearer auth helper** — `tick.ts` and `server.ts` duplicate the same cron auth pattern. One `requireCronAuth()` utility with startup validation closes the security gap.
3. **`extractResponseText` deduplication** — two files, identical logic.
4. **Mime type bidirectional constant** — `EXTENSION_TO_MIME` / `mimeToExt` in two files should be one constant.

### P1 — Structural improvements

5. **`dev-terminal.ts` decomposition** — 1098-line god class with branching `runLoop`. Refactor to command map pattern with extracted handler classes.
6. **`cachedRuntime` singleton in `tick.ts`** — hidden global mutable state couples config to runtime. Fix the testability problem at the source.
7. **Remove all `cloneRule` calls** from `HeartbeatRuleService.ts` — pure overhead, zero benefit.
8. **Fix `CacheService` eviction boundary bug** — `cache.size >= maxEntries` lets cache grow beyond limit.

### P2 — Quality cleanup

9. **`as any` in `server.ts`** — unsafe cast on `tool.parameters`. Use proper typed interface.
10. **`as unknown as Tool` double cast** in `tools/skills/index.ts` — fix root type incompatibility.
11. **`waitUntil` errors silently swallowed** in `WhatsAppController.ts` — add logging before fallback.
12. **`DraftSkillInputSchema.passthrough()`** — remove or document intentionality.
13. **Discriminated union for `getSkillToolContext` return type** — enable exhaustive narrowing.

---

## Next Steps

1. Create `src/shared/utils/` for: `logger.ts`, `cronAuth.ts`, `openaiResponse.ts`
2. Create `src/shared/constants/mimeTypes.ts` with bidirectional extension/mime mapping
3. File issues for the P0 items with reproduction steps
4. Schedule P1 items for next sprint; P2 can be addressed in drive-by cleanup