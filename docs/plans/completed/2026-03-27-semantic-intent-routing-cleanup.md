# Semantic Intent Routing Cleanup Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Replace brittle keyword-overlap mixed-intent arbitration with targeted semantic arbitration, keep deterministic routing only where latency-sensitive protocol turns justify it, and remove leftover keyword-matching logic that is no longer the source of truth.

**Architecture:** Keep the current fast deterministic layer for explicit protocol-style turns such as capability listing, auth continuation, heartbeat flows, and clear single-feature Kyte gates. Add a narrow semantic arbitration pass for competing-signal content turns, especially `kyteFeatureGate + specialist trigger`, and make runtime selection depend on the semantic result instead of keyword-overlap heuristics. After that path is stable, delete the obsolete overlap-based logic and update fixtures so the codebase has one clear ownership boundary for mixed-intent decisions.

**Tech Stack:** TypeScript ESM, Vitest, OpenAI Agents SDK for JS/TS, Zod, existing Kai runtime selection and acceptance-fixture suite.

---

## Background: Execute This In a Dedicated Worktree

Recommended setup:

```bash
git worktree add ../kai-semantic-intent-cleanup -b codex/semantic-intent-cleanup
cd ../kai-semantic-intent-cleanup
pnpm install
```

Expected:
- new worktree created successfully
- branch `codex/semantic-intent-cleanup` checked out
- dependencies installed or already satisfied

---

## Background: Verified Constraints You Must Preserve

1. Deterministic routing is still valid for explicit protocol turns. Do not add an LLM call to every message.
2. The current structural problem is specific: semantic classification is single-domain and only runs after deterministic routing leaves the turn as `general`.
3. The current mixed-intent clarification renderer is already good enough. The weak point is the upstream decision that sets `crossDomainSpecialist`.
4. The cleanup must include deleting leftover keyword-overlap code once semantic arbitration owns the decision. Do not leave dead heuristics behind “just in case.”
5. Context7-verified OpenAI Agents SDK primitives to prefer where applicable: `instructions`, typed `RunContext`, `tools`, `guardrails`, and `handoffs`. Do not invent custom machinery where a native primitive already covers the same need.

---

## Background: Key File Map

| File | Role |
|---|---|
| `src/agents/runtime/TurnAnalysis.ts` | Current deterministic routing, builtin/user trigger matching, and mixed-intent heuristic |
| `src/agents/runtime/SemanticIntentClassifier.ts` | Current single-domain semantic fallback classifier |
| `src/agents/runtime/types.ts` | `TurnAnalysis` and `RuntimeSelection` shape |
| `src/agents/runtime/RuntimeSelection.ts` | Converts analysis into deterministic renderer + policy flags |
| `src/agents/kyte/KyteFeatureIntentResolver.ts` | Fast Kyte taxonomy matcher that should remain deterministic for clear cases |
| `src/agents/skills/builtinSkillMatching.ts` | Runtime-conditioned skill resolution; should not own mixed-intent arbitration |
| `src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts` | Semantic classifier contract tests |
| `src/__tests__/agents/runtime/TurnAnalysis.spec.ts` | Best place for competing-signal arbitration tests |
| `src/__tests__/agents/runtime/RuntimeSelection.spec.ts` | Best place for deterministic renderer decisions |
| `src/__tests__/PortfolioAgent.spec.ts` | Verifies model bypass on deterministic clarification branches |
| `src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts` | Fixture-level runtime artifact approvals |
| `src/__tests__/fixtures/approved/mixed-intent-kyte-digital-turn.json` | Must continue to approve the no-account clarification branch after refactor |

---

### Task 1: Lock The New Semantic Arbitration Contract In Tests

**Files:**
- Modify: `src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts`
- Modify: `src/__tests__/agents/runtime/TurnAnalysis.spec.ts`
- Modify: `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`

**Step 1: Write the failing tests**

Add tests that define the new contract:
- semantic classification can express a Kyte signal plus a specialist advisory signal in one result
- `analyzeTurn()` invokes semantic arbitration for competing-signal turns instead of trusting keyword overlap
- `resolveRuntimeSelection()` uses the semantic relationship to decide `mixed_intent_clarification`

Use target assertions like:

```ts
expect(result).toEqual(
  expect.objectContaining({
    primaryDomain: 'kyte_feature',
    secondaryDomains: expect.arrayContaining(['expertise_digital']),
    relationship: 'mixed_goal',
  })
);
```

```ts
expect(analysis.mixedIntent).toEqual({
  specialistPlusKyte: true,
  crossDomainSpecialist: true,
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts src/__tests__/agents/runtime/TurnAnalysis.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts
```

Expected:
- FAIL
- schema does not support multi-signal output
- `analyzeTurn()` still relies on keyword overlap

**Step 3: Write minimal implementation sketch**

Target shape to implement in later tasks:

```ts
type SemanticIntent = {
  primaryDomain: 'kyte_feature' | 'specialist' | 'capability_query' | 'general';
  secondaryDomains: string[];
  kyteFeatureKey: KyteFeatureKey | null;
  specialistSkillId: string | null;
  relationship: 'single_topic' | 'mixed_goal' | 'unclear';
  intentMode: 'action' | 'informational' | 'discovery' | null;
  confidence: number;
};
```

**Step 4: Run the tests again after implementing later tasks**

Run the same command after Tasks 2 and 3.

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts src/__tests__/agents/runtime/TurnAnalysis.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts
git commit -m "test: lock semantic arbitration contract"
```

---

### Task 2: Upgrade The Semantic Classifier From Single-Domain Fallback To Multi-Signal Arbitration

**Files:**
- Modify: `src/agents/runtime/SemanticIntentClassifier.ts`
- Modify: `src/agents/runtime/types.ts`
- Modify: `src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts`

**Step 1: Write the failing test**

Extend classifier tests so mocked model JSON with two signals parses successfully, and malformed single-domain-only legacy payloads fail if they omit the new required relationship fields.

Example payload:

```ts
const payload = {
  primaryDomain: 'kyte_feature',
  secondaryDomains: ['expertise_digital'],
  kyteFeatureKey: 'online_catalog_orders',
  specialistSkillId: 'expertise_digital_advisor',
  relationship: 'mixed_goal',
  intentMode: 'action',
  confidence: 0.84,
};
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts
```

Expected:
- FAIL
- parser still expects `domain`

**Step 3: Write minimal implementation**

1. Replace the old `domain` schema with:
   - `primaryDomain`
   - `secondaryDomains`
   - `specialistSkillId`
   - `relationship`
2. Update the classifier system prompt so it explicitly distinguishes:
   - one topic expressed with multiple overlapping words
   - two independent goals in the same message
3. Keep the 3-second timeout and conservative confidence fallback.
4. Keep output small and structured; do not turn this into a reasoning prompt.

Minimal prompt fragment:

```ts
'If the message contains both a Kyte product/store request and a separate advisory request, set relationship=mixed_goal.'
'If both signals refer to the same underlying topic, set relationship=single_topic.'
```

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm test -- src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/runtime/SemanticIntentClassifier.ts src/agents/runtime/types.ts src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts
git commit -m "feat: add multi-signal semantic intent schema"
```

---

### Task 3: Route Only Competing-Signal Content Turns Through Semantic Arbitration

**Files:**
- Modify: `src/agents/runtime/TurnAnalysis.ts`
- Modify: `src/__tests__/agents/runtime/TurnAnalysis.spec.ts`
- Modify: `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`

**Step 1: Write the failing test**

Add tests proving:
- clear protocol turns still return before semantic classification
- `kyteFeatureGate + specialist trigger` invokes semantic arbitration
- `general` still invokes semantic classification as fallback

Use a spy or mock around `classifyIntent()`:

```ts
expect(classifyIntentMock).toHaveBeenCalledTimes(1);
expect(classifyIntentMock).toHaveBeenCalledWith(
  expect.objectContaining({ message: 'quero ativar pagamento online e vender pelo whatsapp' })
);
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/agents/runtime/TurnAnalysis.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts
```

Expected:
- FAIL
- competing-signal turns still short-circuit before semantic arbitration

**Step 3: Write minimal implementation**

1. Add a helper such as:

```ts
function shouldRunSemanticArbitration(input: {
  deterministicResult: TurnAnalysis;
}): boolean {
  return (
    input.deterministicResult.primaryIntent === 'general' ||
    (Boolean(input.deterministicResult.kyteFeatureGate) &&
      input.deterministicResult.specialistSkillCandidateIds.length > 0)
  );
}
```

2. Call `classifyIntent()` when `shouldRunSemanticArbitration()` is true.
3. Let semantic output decide whether the competing-signal turn is:
   - `single_topic` and should stay Kyte-only
   - `mixed_goal` and should set `crossDomainSpecialist=true`
4. Preserve deterministic behavior for:
   - capability listing
   - auth continuation
   - heartbeat flows
   - operator skill management

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm test -- src/__tests__/agents/runtime/TurnAnalysis.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts
```

Expected:
- PASS
- competing-signal turns no longer depend on pure keyword overlap

**Step 5: Commit**

```bash
git add src/agents/runtime/TurnAnalysis.ts src/__tests__/agents/runtime/TurnAnalysis.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts
git commit -m "refactor: semantically arbitrate competing intent signals"
```

---

### Task 4: Rewire Runtime Selection To Depend On Semantic Relationship, Not Overlap Heuristics

**Files:**
- Modify: `src/agents/runtime/types.ts`
- Modify: `src/agents/runtime/RuntimeSelection.ts`
- Modify: `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`

**Step 1: Write the failing test**

Add tests that assert:
- `mixed_intent_clarification` depends on semantic `relationship === 'mixed_goal'`
- `single_topic` competing-signal turns do not trigger clarification even if both deterministic matchers fired
- `PortfolioAgent` still bypasses the model on the no-account mixed-goal branch

Example assertion:

```ts
expect(selection.deterministicRenderer).toBe('mixed_intent_clarification');
expect(runAgentSpy).not.toHaveBeenCalled();
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- FAIL
- current logic still uses `crossDomainSpecialist` derived from overlap heuristics

**Step 3: Write minimal implementation**

1. Add explicit semantic mixed-intent metadata to `TurnAnalysis`, for example:

```ts
semanticArbitration: {
  relationship: 'single_topic' | 'mixed_goal' | 'unclear';
  specialistSkillId: string | null;
} | null;
```

2. In `RuntimeSelection.ts`, derive `requiresMixedIntentClarification` from:
   - `relationship === 'mixed_goal'`
   - Kyte gate capability reason `no_account`
3. Keep `specialistPlusKyte` as a useful coarse signal, but stop treating keyword-overlap-derived `crossDomainSpecialist` as the source of truth.

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm test -- src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- PASS
- deterministic clarification still works, now for the right reason

**Step 5: Commit**

```bash
git add src/agents/runtime/types.ts src/agents/runtime/RuntimeSelection.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "refactor: use semantic relationship for mixed intent routing"
```

---

### Task 5: Delete Obsolete Keyword-Overlap Logic And Other Leftover Matching Paths We No Longer Use

**Files:**
- Modify: `src/agents/runtime/TurnAnalysis.ts`
- Modify: `src/__tests__/agents/runtime/TurnAnalysis.spec.ts`
- Modify: `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`
- Modify: `src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts`
- Modify: `src/__tests__/fixtures/approved/mixed-intent-kyte-digital-turn.json`
- Modify: `src/__tests__/fixtures/approved/kyte-data-not-available-turn.json`
- Modify: any other approved fixture touched by `TurnAnalysis` shape changes

**Step 1: Write the failing test**

Add cleanup assertions:
- `hasCrossDomainSpecialistTrigger` no longer exists
- tests do not assert “same keyword overlap means not mixed” as the production decision rule
- fixtures approve the new semantic arbitration fields instead of legacy overlap-derived meaning

Minimal assertions:

```ts
expect('semanticArbitration' in analysis).toBe(true);
expect(analysis.semanticArbitration?.relationship).toBe('mixed_goal');
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/agents/runtime/TurnAnalysis.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
```

Expected:
- FAIL
- fixtures and tests still reference the legacy heuristic path

**Step 3: Write minimal cleanup**

1. Delete `hasCrossDomainSpecialistTrigger(...)`.
2. Remove any tests whose only purpose was proving the overlap heuristic.
3. Remove dead comments and variable names that still imply keyword overlap is authoritative.
4. Keep deterministic text matching only for:
   - candidate discovery
   - protocol-style routing
   - clear single-feature Kyte matching
5. Do not leave compatibility aliases unless a separate migration truly requires them.

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm test -- src/__tests__/agents/runtime/TurnAnalysis.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
```

Expected:
- PASS
- no leftover overlap heuristic in runtime routing

**Step 5: Commit**

```bash
git add src/agents/runtime/TurnAnalysis.ts src/__tests__/agents/runtime/TurnAnalysis.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts src/__tests__/fixtures/approved
git commit -m "refactor: remove obsolete keyword overlap mixed-intent logic"
```

---

### Task 6: Audit Custom Routing Against Native OpenAI Agents SDK Primitives

**Files:**
- Create: `docs/plans/notes/semantic-intent-sdk-audit.md`
- Modify: `src/agents/runtime/TurnAnalysis.ts` only if the audit reveals dead custom logic
- Modify: `src/agents/runtime/RuntimeSelection.ts` only if the audit reveals dead custom logic

**Step 1: Write the audit note**

Capture a short keep/replace table:

```md
| Concern | Current Kai logic | Native SDK primitive | Decision |
|---|---|---|---|
| Runtime user/app state | custom context threading | RunContext | Keep custom shape, pass through RunContext |
| Mixed-intent classification | custom | none | Keep custom |
| Tool invocation policy | custom flags | tool guardrails | Migrate where behavior is truly tool-scoped |
| Specialist takeover | custom prompt composition | handoffs / agents-as-tools | Evaluate later, not in this refactor |
```

**Step 2: Verify against Context7 before changing code**

No code changes until the audit note is written and checked against `/openai/openai-agents-js`.

**Step 3: Apply only small cleanup justified by the audit**

Allowed examples:
- remove a now-redundant custom tool-policy branch if SDK guardrails already cover it
- keep a custom branch if the SDK primitive does not actually replace it

**Step 4: Run focused verification**

Run:

```bash
pnpm test -- src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts src/__tests__/agents/runtime/TurnAnalysis.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
```

Expected:
- PASS
- audit note exists
- no speculative SDK-driven rewrites

**Step 5: Commit**

```bash
git add docs/plans/notes/semantic-intent-sdk-audit.md src/agents/runtime/TurnAnalysis.ts src/agents/runtime/RuntimeSelection.ts
git commit -m "docs: audit semantic routing against agents sdk primitives"
```

---

### Task 7: Final Verification And Fixture Approval

**Files:**
- Modify: `src/__tests__/fixtures/approved/*.json` only where test output changed

**Step 1: Run the focused suite**

Run:

```bash
pnpm test -- src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts src/__tests__/agents/runtime/TurnAnalysis.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
```

Expected:
- PASS

**Step 2: Run the broader safety sweep**

Run:

```bash
pnpm test -- src/__tests__/agents/runtime src/__tests__/PortfolioAgent.spec.ts src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
```

Expected:
- PASS
- no regressions in other deterministic routing branches

**Step 3: Sanity-check the intended branch manually**

Use the local dev terminal flow or a targeted test fixture with:

```text
Tô precisando criar um catálogo online pra vender por whatsapp
```

Expected:
- deterministic clarification response
- no model call
- runtime artifacts show semantic mixed-goal ownership rather than keyword-overlap ownership

**Step 4: Commit**

```bash
git add src/__tests__/fixtures/approved
git commit -m "test: approve semantic intent routing fixtures"
```

---

## Implementation Notes

- Do not run semantic arbitration on every message.
- Do not keep both the new semantic relationship field and the old overlap heuristic as parallel sources of truth.
- Do not “temporarily” preserve dead helper code after Task 5 unless a failing test proves it is still required.
- Favor small commits exactly as listed above.
- If any acceptance fixture changes unexpectedly outside mixed-intent routing, stop and inspect before approving.
