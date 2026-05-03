# Parallel Code Audit — Routing Authority Verified Fixes

**Audited:** `src/agents/runtime/` + related files
**Plan:** `docs/plans/2026-04-01-routing-authority-verified-fixes.md`
**Date:** 2026-04-01
**Subagents:** reuse · quality · efficiency (3-way parallel)

---

## Part 1: Implementation Status

### Task 1: Feed recent conversation context into semantic routing
**Status: DONE** (all steps complete)

| Step | Description | Status |
|------|-------------|--------|
| 1 | `RecentContextExtractor.spec.ts` — 5 tests | ✓ Written |
| 2 | Run to confirm failure (module missing) | ✓ Confirmed |
| 3 | `RecentContextExtractor.ts` implementation | ✓ Written |
| 4 | Run to confirm pass | ✓ Passes (5/5) |
| 5 | Commit | ✓ |
| 6 | `TurnAnalysis.spec.ts` — `recentContext` wiring test | ✓ Written |
| 7 | Run to verify wiring | ✓ Passes |
| 8 | Wire `recentContext` into `ensureRuntimeArtifacts` | ✓ Done (line 1803–1815) |
| 9 | Full test suite | ✓ Passes |
| 10 | Commit | ✓ |

The wiring in `PortfolioAgent.ts` is correct: `conversationHistory` is seeded at line 1176 and extracted at line 1803 using `extractRecentContext`, then passed to `analyzeTurn` at line 1815. All pieces match the plan.

---

### Task 2: Remove dead deterministic renderer paths
**Status: PARTIAL — evidence committed, removal NOT done**

The plan requires removing `login_link` and `post_connect` from `DETERMINISTIC_RENDERERS`, stripping the dead branches from `resolveDeterministicRenderer`, removing `detectedPostConnect` from `RuntimeSelection`, and deleting `PostConnectRenderer.ts`.

**Current state:**

- `DETERMINISTIC_RENDERERS` in `types.ts` — **clean** (already only has `none`, `capability_report`, `mixed_intent_clarification`)
- `RuntimeSelection.ts` — **still has dead code**:
  - `resolveDeterministicRenderer` (line 157) still accepts `detectedPostConnect?: PostConnectRenderInput | null` param
  - Lines 165–171 still have the `login_link` and `post_connect` branches
  - `resolveRuntimeSelection` (line 232) still has `detectedPostConnect` in the input type
  - Line 265 still declares `const detectedPostConnect = input.detectedPostConnect ?? null;`
  - Line 276 still returns `detectedPostConnect` in the result object
  - Line 10 still imports `PostConnectRenderInput` (unused after removal)
- `PostConnectRenderer.ts` — **still exists** (not deleted)
- `PostConnectRenderer.spec.ts` — **still exists** (not deleted)
- Evidence test at `RuntimeSelection.spec.ts:820` — **written and passes**

The plan is half-done: the evidence test proves the paths are unreachable, but the actual removal was never committed.

---

### Task 3: Align prompt precedence model
**Status: NOT DONE — design doc not updated**

The plan requires updating `docs/plans/2026-04-01-routing-authority-contract-ownership-design.md` to reflect `SOUL > everything`. This file does not exist in the repository. No alternative path was substituted.

---

### Task 4: Update architecture doc to match live runtime
**Status: NOT DONE**

`docs/architecture/portfolio-contract-runtime.md:25` still reads:
```
- deterministic exact-reply overrides for login links and post-connect guidance
```

This is stale. The actual live code uses model-assisted post-connect via `POST_CONNECT` contract directives. The doc was not updated.

---

### Task 5: Add regression test for `capability_report` renderer behavior
**Status: NOT DONE**

The plan calls for a test documenting that `capability_report` enriches model input (not a model bypass). The existing test at `RuntimeSelection.spec.ts:103` covers the renderer kind but does not explicitly document the model-enriching vs. bypass distinction.

---

### Task 6: Add error observability to semantic routing path
**Status: PARTIALLY DONE**

| File | Planned Change | Status |
|------|---------------|--------|
| `SemanticIntentClassifier.ts` — hoist `buildSystemPrompt` | Replace function with module-level template | ✗ Not done — `buildSystemPrompt` is still a function rebuilt on every call |
| `SemanticIntentClassifier.ts` — add `logger.warn` to 3 fallback paths | Add logging on catch, empty response, parse failure | ✓ Done |
| `suggestKyte.tool.ts` — add `logger.warn` to 3 fallback paths | Same pattern | ✓ Done (already had logging on all 3 paths before this plan) |
| `SemanticIntentClassifier.spec.ts` — verify warn is called on failure | New test | ✓ Written (lines 174–187, 210–222) |

`suggestKyte.tool.ts` had logging before the plan was written — it was already correct.

---

## Part 2: Code Audit Findings

### Code Reuse Issues

| File | Issue | Suggestion |
|------|-------|------------|
| `RuntimeSelection.ts:163–167, 199–203` | `kyteReason` extraction (`analysis.kyteFeatureGate?.capability?.reason`) is written identically in `resolveDeterministicRenderer` and `resolvePolicyFlags` | Extract to `getKyteGateReason(analysis: TurnAnalysis): string \| undefined` |
| `TurnAnalysis.ts:88–106` | `hasStoreDataQueryIntent()` uses inline `normalized.includes()` chains that mirror `countTriggerMatches` logic | Extract `matchesAny(normalized: string, terms: string[])` utility |
| `TurnAnalysis.ts:22–27` | `countTriggerMatches()` is a reusable text matcher that may duplicate logic elsewhere | Verify if `normalizeMatchingText` (from `shared/utils/text.ts`) covers this, or move to shared |
| `TurnAnalysis.ts:47–76` | `resolveBuiltinTextCandidates` and `resolveUserSkillCandidates` use identical sort/dedup patterns | Extract `sortAndDeduplicateSkills(skills, candidateIds)` |
| `ToolProofPolicy.ts` | `normalizeMatchingText` is called inside each exported function; could be normalized once per function and reused | Call once at top, pass normalized through |
| `CapabilityRenderer.ts` | `TOOL_FRIENDLY_NAMES`, `KYTE_FEATURE_DESCRIPTIONS`, `EXPERTISE_DOMAINS` are hardcoded inline — may duplicate values from portfolio constants | Import from centralized constants file |

### Code Quality Issues

| File | Issue | Suggestion |
|------|-------|------------|
| `RuntimeSelection.ts:157–183` | Dead `login_link`/`post_connect` branches still present (see Task 2 partial status) | Remove per plan |
| `RuntimeSelection.ts:232, 265, 276` | `detectedPostConnect` param and return field still present (orphaned after Task 2) | Remove per plan |
| `RuntimeSelection.ts:265` | `const detectedPostConnect = input.detectedPostConnect ?? null` — unused local after removing the branches | Remove |
| `PostConnectRenderer.ts` | Orphaned file — exists on disk, imported nowhere in production code | Delete per plan |
| `PostConnectRenderer.spec.ts` | Orphaned test file for the above | Delete per plan |
| `CapabilityRenderer.ts:51` | `console.warn` at module initialization — side effect at import time, uses raw console | Replace with `createLogger` |
| `TurnAnalysis.ts:155–162` | `intentMode` resolution is a 4-level ternary chain | Replace with switch or lookup map |
| `SemanticIntentClassifier.ts:57–76` | `buildSystemPrompt` is a function rebuilt every call — should be a module-level constant | Replace with `SYSTEM_PROMPT_TEMPLATE` constant + `replace('{{locale}}', locale)` |

### Efficiency Issues

| File | Issue | Suggestion |
|------|-------|------------|
| `SemanticIntentClassifier.ts:57–76` | `buildSystemPrompt` allocates a 15-element array and joins strings on every `classifyIntent` call. The prompt is entirely static except for `Locale: ${locale}` | Pre-compute as `const SYSTEM_PROMPT_TEMPLATE = '...'`, inject locale via `replace('{{locale}}', locale)` |
| `RuntimeSelection.ts:20–44` | `serializeConditions` allocates O(n) strings per builtin skill per turn inside a `flatMap` | Pre-serialize `activationConditions` at skill registration time in `BuiltinSkillRegistry`; hot path should only read a cached string |
| `RuntimeSelection.ts:163–167, 199–203` | `kyteReason` extracted twice in the same call chain (once per renderer, once per policy) | Compute once in `resolveRuntimeSelection` and pass to both functions |

---

## Part 3: Recommendations

**Immediate (zero doubt):**
1. Complete Task 2 removal — the evidence test is already committed, the dead code is still present, and leaving it creates confusion about what is live
2. Update `portfolio-contract-runtime.md:25` to match live post-connect behavior (Task 4)
3. Delete `PostConnectRenderer.ts` and `PostConnectRenderer.spec.ts` (orphaned, confirmed unreachable)
4. Hoist `buildSystemPrompt` to a module constant in `SemanticIntentClassifier.ts` — hot path on every classification

**High priority:**
5. Extract `kyteReason` helper to eliminate duplicate extraction in `RuntimeSelection.ts`
6. Pre-serialize `activationConditions` in `BuiltinSkillRegistry` — `serializeConditions` is O(n×skills) per turn
7. Run `npx tsc --noEmit` after Task 2 removal to catch any missed references

**Medium priority:**
8. Replace `console.warn` in `CapabilityRenderer.ts` with `createLogger`
9. Consider whether `docs/plans/2026-04-01-routing-authority-contract-ownership-design.md` should be created or the precedence alignment merged into an existing design doc
10. Add the `capability_report` model-enriching documentation test (Task 5)

---

## Summary

| | Done | Partial | Not Done |
|-|------|---------|---------|
| Task 1 (recentContext) | ✓ | | |
| Task 2 (dead renderer removal) | | Evidence committed; code still present | |
| Task 3 (precedence alignment) | | | ✗ Design doc missing |
| Task 4 (architecture doc) | | | ✗ Not updated |
| Task 5 (capability_report test) | | | ✗ Not done |
| Task 6 (error observability) | | SemanticIntentClassifier missing prompt hoisting | |

The most impactful remaining issue is **Task 2** — the dead renderer code creates a false architecture claim that the live code contradicts. Every `resolveRuntimeSelection` call allocates a `detectedPostConnect` variable that is never meaningfully used. Completing the removal closes a verified gap between documented and actual behavior.
