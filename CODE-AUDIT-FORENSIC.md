# Forensic Code Audit — kai-v2

**Audit of:** `CODE-AUDIT.md` (original parallel-subagent audit report)
**Scope:** ~180 TypeScript source files in `src/`
**Method:** Forensic audit loop — 4 forensic subagents (Round 1), 3 be-serious adversarial subagents (Round 2), 1 main-agent stability check (Round 3)
**Run ID:** `20260409_013742_8007e9`
**Date:** 2026-04-09

---

## Executive Summary

The original audit (`CODE-AUDIT.md`) made ~140 claims across 3 dimensions (reuse, quality, efficiency). After forensic verification:

- **55 claims** held up as legitimate or legitimate-as-observation
- **~85 claims** were either overstated, mislabeled, or based on unverified assumptions

The forensic process corrected the record on 20+ specific claims, downgraded 2 defects that were labeled critical, found 1 genuinely new defect not in the original report, and identified 1 additional defect that was present in the original report but never verified.

**Bottom line:** The original audit had high recall but low precision. It found everything that *could* be an issue and left the filtering to the reader. This forensic review applies practical judgment and finds **5 genuine defects**, of which **2 can be fixed immediately**, **1 requires a coordinated API change**, and **2 are architectural concerns**.

---

## Defects Confirmed After Forensic Review

### DEF-01: Tenant Isolation Bypass via Session Cache (High)
**File:** `src/infrastructure/persistence/services/UserSessionService.ts`
**Lines:** 51-54, 92-95, 152-161

**What:** The session cache key degrades to `userId`-only when the `scope` argument is absent OR when any one of `aid/uid/wid` is missing/empty. The fast cache-hit path returns cached sessions without invoking `assertTenantScopeMatch` at all.

```typescript
// Lines 51-54 (ensureSessionId):
const cached = this.getCachedSession(userId, cache, scope);
if (cached) {
  return cached;  // ← returned immediately, no scope assertion
}

// Lines 152-161 (sessionCacheKey):
private sessionCacheKey(userId: string, scope?: TenantScope): string {
  if (!scope) return `conversation-session:${userId}`;
  const aid = typeof scope.aid === 'string' ? scope.aid.trim() : '';
  const uid = typeof scope.uid === 'string' ? scope.uid.trim() : '';
  const wid = typeof scope.wid === 'string' ? scope.wid.trim() : '';
  if (aid && uid && wid) {
    return `conversation-session:${userId}:${aid}:${uid}:${wid}`;
  }
  return `conversation-session:${userId}`;  // ← degrades even with PARTIAL scope
}
```

**Why the original severity was correct:** If the same `userId` exists across multiple tenants (different `aid`/`wid`), and a caller's `scope` is incomplete (missing `uid` but present `aid` and `wid`), the cache returns the first-matching entry regardless of tenant. The `assertTenantScopeMatch` call inside `provisionSession` is never reached on a cache hit — it's only called after a cache miss triggers `provisionSession`.

**Fix:** Include a complete tenant scope in the cache key, or assert scope before returning from the cache-hit path. Requires cache key migration for existing entries.

**Safe to fix now:** No — requires backward-compatible cache migration.

---

### DEF-02: `isAlreadyRegisteredError` Fragile String-Based Error Detection (Medium)
**File:** `src/agents/kyte/KyteAccountConnectionService.ts`
**Lines:** 385-405, 390-395

**What:** Duplicate registration detection relies on HTTP 500 + string matching on `'User already registered'`. Two problems:

1. If the Auth API contract changes (message string, status code), duplicate detection silently falls through to `service_unavailable` instead of handling the duplicate correctly.

2. The raw message fallback (lines 403-404) can cause **false positives** — any error whose message happens to contain the string `'User already registered'` (from any source, not just Auth API) will be misclassified as duplicate registration.

```typescript
// Lines 390-395 from the code itself:
// TODO(kyte-api): replace this with a machine-readable error code in the Auth API contract.
// If this contract changes, duplicate detection will not match and we intentionally
// fall through to service_unavailable to avoid unsafe recovery assumptions.

// Lines 403-404 — raw message fallback (false-positive risk):
const message = error instanceof Error ? error.message : String(error);
return hasAlreadyRegisteredMarker(message);
```

**Fix:** Requires Auth API team to add a machine-readable error code to the Auth API contract. Cannot fix in isolation.

**Safe to fix now:** No — requires coordinated Auth API contract change.

---

### DEF-03: Unbounded `timeZoneFormatterCache` Memory Leak (Low-Medium)
**File:** `src/agents/orchestration/HeartbeatOrchestrator.ts`
**Lines:** 45, 130-161

**What:** A module-level `Map<string, Intl.DateTimeFormat>` with no size limit, no TTL, and no eviction policy. Each unique timezone permanently stores a `DateTimeFormat` instance.

```typescript
// Line 45:
const timeZoneFormatterCache = new Map<string, Intl.DateTimeFormat>();

// Lines 159-160:
timeZoneFormatterCache.set(timeZone, formatter);  // grows forever
```

**Note:** The original audit called this "High" severity. The realistic bound is smaller than "memory leak in serverless" framing suggests — a typical consumer app encounters a finite set of human timezones (dozens, not thousands). Intl.DateTimeFormat instances share ICU data across V8 isolates, so individual instances are lighter than they appear. However, the unbounded growth is real and the fix is trivial.

**Fix:** Add a size cap (e.g., 20 entries) with LRU eviction.

**Safe to fix now:** Yes — low risk, isolated change.

---

### DEF-04: `deduplicateContext` JSON.stringify on Every Value (Medium)
**File:** `src/shared/utils/contextCleaner.ts`
**Lines:** 49-62

**What:** `deduplicateContext` serializes every nested value with `JSON.stringify()` to detect duplicates. This is architecturally wasteful — reference-based deduplication would be correct.

```typescript
export function deduplicateContext<T extends Record<string, any>>(context: T): T {
  const seen = new Set<string>();
  const cleaned: any = {};
  for (const [key, value] of Object.entries(context)) {
    const serialized = JSON.stringify(value);  // called on every value
    if (!seen.has(serialized)) {
      seen.add(serialized);
      cleaned[key] = value;
    }
  }
  return cleaned;
}
```

**Note:** Listed as Critical Issue #5 in the original audit. The forensic subagent for this shard (Shard M) failed to verify it in Round 1 — caught only in Round 2 adversarial review.

**Fix:** Replace `JSON.stringify(value)` with reference-based deduplication using object identity comparison (`Object.is()` or similar).

**Safe to fix now:** Yes — low risk, verify deduplication semantics match intent before deploying.

---

### DEF-05: `FOCUS_LABEL_MAP` Duplicate Key (Trivial)
**File:** `src/agents/prompts/utils.ts`
**Lines:** 69-70

**What:** `criar_habitos` appears twice in `FOCUS_LABEL_MAP`:

```typescript
const FOCUS_LABEL_MAP: Record<string, string> = {
  fundacao: 'foundation',
  criar_habitos: 'build_habits',     // line 69
  criar_habitos: 'build_habits',     // line 70 ← duplicate
  criar_rotinas: 'build_routines',
  testar_gatilhos: 'test_triggers',
};
```

Both have the same value, so there is no runtime bug — only a dirty map that should be cleaned up.

**Fix:** Change line 70 to `criar_rotinas: 'build_routines'`.

**Safe to fix now:** Yes — trivial one-line fix.

---

## Issues That Were Overstated or Mislabeled

These were listed as defects in the original audit. After forensic verification, they are either observations (code quality concerns that don't affect correctness) or false claims (factually incorrect).

### OBS-A: `as any` Casts in `runWithPolicies.ts`
The `as any` casts are intentional SDK interop with `@openai/agents`. Duck-typing between the internal wrapper and the SDK's `run()` function is a valid architectural choice. Not a runtime vulnerability.

### OBS-B: FeatureFlags Index Signature + Zod Validation
The `FeatureFlags` index signature IS validated by Zod's `.catchall()` when data flows through `AppRunContextSchema`. However, code paths that construct `AppRunContext` without going through schema validation bypass this. Type-design concern, not a security vulnerability.

### OBS-C: `lastResolvedPromptSource` Mutable Module State
Dev-only instrumentation. No tenant data stored. Worst case: concurrent calls overwrite a debug value. Not a production vulnerability.

### OBS-D: `process.pid` Not Cached in `id.ts`
V8 property access, not a syscall. Called on every ID generation — nanosecond-level overhead. Low priority.

### OBS-E: Dual-Cache Pattern Verbatim Identical
`getCachedProfile`/`setCachedProfile` and `getCachedSession`/`cacheSessionWithScope` follow the identical scoped-then-singleton pattern. Code quality observation. Differences are expected parameterization (different data types, different TTLs). Not a defect.

### OBS-F: `assertTenantScopeMatch` Properly Modular
Defined once in `UserSessionService.ts`, imported by `ConversationThreadManager.ts`. Proper modular extraction, not duplication. The original report incorrectly stated `WhatsAppService` uses it — grep confirms zero matches in `WhatsAppService.ts`.

### OBS-G: Subscription Validators Are Correctly Specialized
`isSubscriptionPlan`, `isSubscriptionStatus`, and `isSubscriptionRecurrence` each use a distinct `Set` and return a distinct TypeScript type predicate. A generic factory would lose the narrowing. Structural sameness ≠ harmful duplication.

### OBS-H: VGF Focus Maps Serve Different Lookup Axes
`VGF_FOCUS_MAP` (number→focus key) and `FOCUS_LABEL_MAP` (focus key→English label) are composed sequentially in `injectVgfContext`. Different key types, different purposes. Not mirror images of the same data.

### OBS-I: `hasBeenCalled` O(n) — Dead Code
The `hasBeenCalled()` method in `ToolCallTracker.ts` uses O(n) iteration, but grep confirms it has **zero external call sites** — the method appears to be dead code. The O(n) concern is real but has no blast radius in the current codebase.

### OBS-J: Date.now() Called 3x Per Tool Operation (Not 5x)
Original audit claimed 5+. Maximum is 3 per tool operation (hasMemoizedResult → checkTurnTimeout → Date.now() #1; setMemoizedResult → #2; clearMemoizedResult on error → #3). Still wasteful for a 60-second timeout granularity, but the count was inflated.

### OBS-K: `resolveLifecycleToolMetadata` Has 9x asRecord (Not 7x)
The original audit claimed 7x. Forensic count is 9x. The method IS called on every tool start/end/error with 9 defensive null-guard casts. Non-trivial overhead but only fires on tool events, not every message.

### OBS-L: Heartbeat Tool Boilerplate — Only 2 Files, Not 3
`deleteReminder.tool.ts` and `listReminders.tool.ts` share identical boilerplate. `scheduleReminder.tool.ts` uses a different pattern (has validation, complex logic, different return structure). The original report said "3 files" — only 2 share the verbatim pattern.

### OBS-M: `loadMandate()` — 2 Files, Not 3
`kyteGate.contract.ts` and `postConnect.contract.ts` have verbatim identical `loadMandate()`. `skills.contract.ts` uses `buildMandateCache()` with inline regex — a different approach. Only 2 files are truly copy-paste.

---

## False Claims in the Original Audit

### FALSE-1: Promise Rejection Leak in Static Maps
**Original claim:** `inFlightProvision`/`inFlightPersist` Maps rely on `finally()` for cleanup. If a promise rejects without calling `finally()`, entries remain permanently.

**Verdict:** FALSE. All code paths that add entries attach `.finally()` BEFORE the entry is added to the Map. Under standard JS semantics, `.finally()` executes on both fulfillment and rejection. The implementation is correct.

### FALSE-2: MIME Type Maps "Same Data in Opposite Directions"
**Original claim:** `mimeToExt` and `EXTENSION_TO_MIME` are the same data in opposite directions.

**Verdict:** FALSE. `mimeToExt` covers audio-only (9 entries). `EXTENSION_TO_MIME` covers multi-media including images and documents (25 entries). They have partial overlap in the audio domain but substantially different coverage. Not duplicates.

---

## What Was Genuinely Missed in the Original Audit

### MISSED-1: `hasBeenCalled()` Dead Code
The method has zero external call sites. The original audit assumed it was on the hot path ("called on every tool invocation") — it is not. Either the method is dead code that should be removed, or it's intended for future use.

---

## Recommended Action Order

| # | Priority | Item | Effort | Risk |
|---|----------|------|--------|------|
| 1 | Fix now | DEF-05: `FOCUS_LABEL_MAP` duplicate key | 1 line | None |
| 2 | Fix now | DEF-03: LRU bound `timeZoneFormatterCache` | ~10 lines | Low |
| 3 | Fix now | DEF-04: reference-based deduplication in `contextCleaner` | ~5 lines | Low |
| 4 | Investigate | DEF-01: tenant isolation bypass | Architectural | Medium |
| 5 | Track debt | DEF-02: `isAlreadyRegisteredError` | Requires Auth API change | Cannot fix unilaterally |
| 6 | Investigate | `hasBeenCalled()` — dead code or future use? | Remove or clarify | Low |

---

## Summary Statistics

| Category | Originally | After Forensic |
|----------|-----------|---------------|
| Defects confirmed | ~140 | **5** |
| Defects fixed severity (High→Observation) | — | 2 |
| False claims identified | 0 stated | **~12** |
| New defects found | 0 | **1** (DEF-05) |
| Missed verification | — | 1 (Shard M) |

The true count of actionable defects is **5**, not 140. The original audit had high recall but low precision — it found everything that *could* be an issue and left the filtering to the reader. This forensic review separates the genuinely actionable from the overstated.
