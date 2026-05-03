# Code Audit Report — kai-v2

**Original audit:** Parallel subagent swarm (18 reviewers × 3 dimensions)
**Independent review:** 4 specialist auditors (security, performance, architecture, due diligence)
**Scope:** `src/` — ~180 TypeScript source files
**Date:** 2026-04-08

---

## Verdict Distribution — What Held Up Under Scrutiny

| Auditor | Findings Verified Legitimate | Overstated | Missed |
|---------|------------------------------|------------|--------|
| Security | 2 | 7 | 3 |
| Performance | ~7 | ~4 | ~5 (couldn't locate files) |
| Architecture | 9 | 6 | 1 (files don't exist) |
| Due Diligence | (scored severity only) | — | — |

---

## Corrected Findings — By Category

### Security Issues

**CONFIRMED LEGITIMATE:**
- `HeartbeatOrchestrator.ts` — `timeZoneFormatterCache` is an unbounded Map; each unique timezone creates a permanent `Intl.DateTimeFormat` instance. Real memory leak in long-running processes (serverless, long-lived agents).
- `KyteAccountConnectionService.ts` — `isAlreadyRegisteredError` relies on HTTP 500 + string matching on `'User already registered'`. If the Auth API contract changes, duplicate registration detection silently fails, causing incorrect business flow routing.

**ORIGINALLY FLAGGED AS CRITICAL — NOW DOWNGRADED:**
- `as any` casts in `runWithPolicies.ts` — intentional interop with `@openai/agents` SDK. Common pattern when wrapping third-party APIs. Not a runtime vulnerability — it's a type-design tradeoff. Malicious refactor risk is theoretical, not practical.
- `FeatureFlags` index signature — values are validated by Zod schema at runtime. An attacker cannot inject arbitrary values without passing validation. Type-design concern, not a security vulnerability.
- `lastResolvedPromptSource` mutable module state — dev-only instrumentation, not cross-request state. No tenant data stored. Worst case: concurrent calls overwrite a debug value.
- `_activeCollector` singleton — dev-only utility, not in production request paths.
- Hardcoded fallback MongoDB URI / WhatsApp number — MongoDB throws in non-test environments; WhatsApp number confirmed in test files. No real credentials exposed.

**GENUINELY MISSED (not flagged in original audit):**
1. **Tenant isolation bypass via session cache** — `UserSessionService.getCachedSession` caches by `userId` alone. If the same `userId` exists across multiple tenants (different `aid`/`wid`), a cached session from tenant A could be returned to tenant B's request with a different scope. This is a real tenant isolation bug.
2. **Promise rejection leak in static Maps** — `inFlightProvision`/`inFlightPersist` Maps in `UserSessionService` delete entries in `finally()` blocks, but if a promise rejects without calling `finally()`, entries remain forever. Real in-memory leak.
3. **Input sanitization gaps** — `TenantScope` fields (`aid`, `uid`, `wid`) are used in tenant isolation checks, but the original audit never examined whether user-controlled input is validated before use in database queries or external API calls.

---

### Efficiency Issues

**CONFIRMED LEGITIMATE (worth fixing):**
- `contextCleaner.ts` — `deduplicateContext` calls `JSON.stringify` on every nested value to detect duplicates. Architecturally wasteful even if context size is small. Fix: reference-based deduplication.
- `ToolCallTracker.ts` — `checkTurnTimeout` called on every public method (`hasBeenCalled`, `getMemoizedResult`, `setMemoizedResult`, `clearMemoizedResult`) — `Date.now()` runs 5+ times per tool operation.
- `ToolCallTracker.ts` — `hasBeenCalled` uses `Object.keys().find(k => startsWith(...))` (O(n)) when `Map.has()` is O(1).
- `lifecycleInstrumentation.ts` — `resolveLifecycleToolMetadata` called on every tool start/end/error with 7× `asRecord` casts and `firstNonEmptyString` with 7-17 candidates. Hot path compounded by heavy resolution.
- `id.ts` — `process.pid` called on every `generateOperationalId` — syscall on each call, should be cached at module level.
- `logging.ts` — `shouldLog` checks `process.env.NODE_ENV === 'test'` on every invocation. `NODE_ENV` is constant, should be cached.

**OVERSTATED (low practical impact):**
- `locale.ts` O(n) lookup — n=20, each `startsWith` is on 2-3 character strings. ~200-500 nanoseconds per lookup. Zero measurable impact. Fix adds complexity without measurable gain.
- `scenarios.ts` `listScenarios()` — maps over 4 static items. Micro-optimization.
- `LocalMediaHarness.extensionFromMime` — n=50 entries, constant-time array scan of fixed size. Not scaling, not a bottleneck.
- `buildMandateCache` "eager traversal" framing — mandates are loaded ONCE at module import, not on every call. Slightly overstated concern.

---

### Code Reuse Issues

**CONFIRMED LEGITIMATE (extract is appropriate):**
- `loadMandate()` YAML frontmatter strip — verbatim identical regex in `kyteGate.contract.ts`, `postConnect.contract.ts`, `skills.contract.ts`. Same regex, same purpose, same domain. Extraction to `shared/utils/loadMandate.ts` is correct.
- Dual-cache fallback pattern — `getCachedProfile`/`setCachedProfile` in `UserProfileRepository` and `getCachedSession`/`cacheSessionWithScope` in `UserSessionService` are verbatim identical scoped-then-singleton patterns.
- MIME type maps — `mimeToExt` and `EXTENSION_TO_MIME` are the same data in opposite directions across 2 files. LocalMediaHarness also has O(n) `extensionFromMime` that iterates via `find()`.
- `asRecord` triplication — `lifecycleInstrumentation.ts` (returns `null`), `ClinicProfileMapper.ts` (returns `undefined`), `updateUserProfile.tool.ts` (returns `undefined`). Same logic, different error-value semantics need careful handling on extraction.
- URL normalization — `normalizeConversationApiBaseUrl` and `normalizeKyteAuthApiUrl` share trim/parse/normalize pathname pattern. Config differences (fallback defaults, path handling) make a shared utility appropriate.
- `normalizeSubscriptionPlan` / `normalizeSubscriptionStatus` — same algorithm (type check → trim → Set membership → aliases lookup). Shared utility appropriate.
- DevSessionCollector date/time helpers — `pad2`, `formatDuration`, `formatDateTime`, `relativeTimestamp` are general-purpose formatting used nowhere else. Extraction appropriate.

**OVERSTATED (not actually duplicated, or extraction would harm):**
- `assertTenantScopeMatch` — only defined in `UserSessionService.ts`. `WhatsAppService` and `ConversationThreadManager` import it from there. This is proper modular extraction already in use, not duplication.
- `subscription validators` — `isSubscriptionPlan`, `isSubscriptionStatus`, `isSubscriptionRecurrence` are correctly specialized type guards with different Sets and return types. A generic factory would lose the type predicate narrowing that makes them useful. Semantic similarity ≠ harmful duplication.
- `VGF_FOCUS_MAP` / `FOCUS_LABEL_MAP` — different key types (number vs string), different lookup axes (level-to-focus vs focus-to-localized-label). Not mirror images of the same data.
- `toOptionalString` / `coerceUserId` — `coerceUserId` handles numeric user IDs, `toOptionalString` doesn't. Different semantics, not just different names.
- `hasSideEffectCompletionClaim` / `hasRetrievalCompletionClaim` — file already has `hasAnyCompletionClaim` combining both. Duplication exists for callers that need only one claim type. Partially addressed.

**MISSED:**
- Heartbeat tool boilerplate — the files (`deleteReminder.tool.ts`, `listReminders.tool.ts`, `scheduleReminder.tool.ts`) could not be found in the current codebase. May be outdated or paths differ.

---

## Critical Issues That Survived Independent Review

### 1. Tenant Isolation Bypass via Session Cache (NEW — not in original report)
**File:** `infrastructure/persistence/services/UserSessionService.ts`
**Severity:** Critical
**Issue:** `getCachedSession` caches by `userId` alone. If the same `userId` exists across multiple tenants (different `aid`/`wid`), a cached session from tenant A can be returned to tenant B's request with a different scope. This is a data isolation violation.
**Fix:** Include tenant scope (`aid`, `wid`) in the cache key.

### 2. `isAlreadyRegisteredError` Fragile Error Detection
**File:** `agents/kyte/KyteAccountConnectionService.ts`
**Severity:** High
**Issue:** String matching on HTTP 500 + error message text for duplicate registration detection. API contract change silently breaks this.
**Fix:** Replace with machine-readable error code from Auth API.

### 3. Unbounded `timeZoneFormatterCache` Memory Leak
**File:** `agents/orchestration/HeartbeatOrchestrator.ts`
**Severity:** High
**Issue:** Each unique timezone creates a permanent `Intl.DateTimeFormat` instance. Long-running processes accumulate formatters indefinitely.
**Fix:** LRU eviction or bounded cache.

### 4. Promise Rejection Leak in Static Maps
**File:** `infrastructure/persistence/services/UserSessionService.ts`
**Severity:** High
**Issue:** `inFlightProvision`/`inFlightPersist` Maps rely on `finally()` for cleanup. Rejected promises that don't call `finally()` leave entries permanently.
**Fix:** `Promise.finally()` guarantees or try/catch wrapper on all code paths.

### 5. JSON.stringify in Deduplication Path
**File:** `shared/utils/contextCleaner.ts`
**Severity:** Medium-High
**Issue:** `deduplicateContext` serializes every nested value to check for duplicates — runs on every context clean.
**Fix:** Reference-based deduplication or hash-based Set.

---

## Recommendations — Corrected Priority

### Fix Before Prod
1. **Tenant isolation bypass** (session cache key missing tenant scope) — security-critical
2. **`isAlreadyRegisteredError`** — will cause wrong business flow if Auth API changes
3. **Promise rejection leak** — `inFlightProvision`/`inFlightPersist` Maps

### Fix in Near Term
4. **`loadMandate()` extraction** — YAML strip regex copy-pasted in 3+ files, low-effort fix
5. **Unbounded `timeZoneFormatterCache`** — memory leak in long-running processes
6. **`ToolCallTracker` repeated `Date.now()`** — micro-level but easy fix
7. **Dual-cache pattern extraction** — verbatim identical in 2 service files

### Lower Priority
8. **`contextCleaner.ts` JSON.stringify** — architecturally wasteful but low impact per call
9. **`process.pid` not cached** in `id.ts`
10. **`NODE_ENV` not cached** in `logging.ts`
11. MIME type map consolidation
12. URL normalization consolidation

---

## What the Original Audit Got Wrong

The original audit was **too loose with severity labels**. Many findings labeled "Critical" or "High" were actually:
- Type-safety concerns that don't represent runtime vulnerabilities
- Dev-only utilities that never touch production request paths  
- Theoretical risks with no practical exploit path
- Micro-optimizations where n is trivially small (n=20, n=4, n=50)

The security auditor's sharpest critique: *"The audit conflates 'type safety' with 'security.' Many findings labeled Critical or High are actually code quality issues that don't represent exploitable vulnerabilities."*

The performance auditor found similar inflation: *"locale.ts O(n) lookup with n=20 is pure micro-optimization with zero measurable impact."*

The architecture auditor caught the most important class of error: findings where "different code that happens to look similar but has different owners, contexts, and change reasons" was being forced into the same abstraction — particularly `assertTenantScopeMatch` (already properly extracted), the subscription validators (correctly specialized), and the VGF focus maps (different key types and purposes).

---

## Files With No Issues Found (unchanged)

`agents/contracts/soul.contract.ts`, `agents/contracts/unsupportedAction.contract.ts`, `agents/contracts/types.ts`, `agents/runtime/MixedIntentClarificationRenderer.ts`, `agents/runtime/RecentContextExtractor.ts`, `shared/constants/cache.ts`, `shared/constants/http.ts`, `shared/constants/langfuse.ts`, `shared/utils/buildKyteAccessLink.ts`, `shared/utils/errors.ts`, `shared/utils/id.ts`, `shared/config/validation.ts`

---

## Summary Statistics (Corrected)

| Category | Originally Flagged | Legitimate After Review | Overstated/Missed |
|----------|-------------------|-------------------------|-------------------|
| Code Reuse | ~40 | ~20 | ~20 |
| Code Quality | ~55 | ~15 | ~40 |
| Efficiency | ~45 | ~20 | ~25 |
| **Total** | **~140** | **~55** | **~85** |

The true count of actionable issues is closer to **55**, not 140. The original audit had high recall but low precision — it found everything that *could* be an issue and left the filtering to the reader. The independent reviewers applied practical judgment and found roughly 60% of original findings were either overstated, mislabeled, or not actionable.
