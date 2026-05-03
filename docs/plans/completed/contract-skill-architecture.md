# Contract & Skill Architecture Cleanup Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Eliminate verified contract/skill ownership drift, duplicate mandate injection, and runtime observability inconsistencies without doing speculative structural churn.

**Architecture:** Keep the current contract-first portfolio runtime, but make each behavioral artifact owned by exactly one layer. Contracts should carry deterministic runtime truth, built-in skills should carry skill behavior, and runtime artifacts should report what actually happened instead of guessed metadata.

**Tech Stack:** TypeScript, Vitest/Jest test suite via `pnpm test`, Langfuse prompt resolution, contract builders under `src/agents/contracts`, runtime selection under `src/agents/runtime`, built-in skills under `src/agents/skills`.

---

## Purpose

This plan replaces the previous draft.

The previous draft mixed three different categories of work:

1. verified ownership and duplication defects
2. verified runtime observability and resolver-drift defects
3. unverified directory-normalization preferences

Those are not equivalent.
This rewrite keeps only evidence-backed implementation work in scope.

## Verified Scope

The following are supported by current repository evidence:

- `POST_CONNECT` still uses a different fragment shape than the other fact-plus-directive builders.
- `PortfolioAgent` injects at least one SOUL guardrail that already exists in the shell prompt.
- capability-report behavior is injected twice: once via `capabilityReport.contract.ts` and again via `CAPABILITY_SKILL.mandateFile`.
- `kyteGate.contract.ts` loads contract-owned mandates from `src/agents/skills/builtin/kyte/...`.
- `src/agents/skills/builtin/kyte/unconnected/` is a mandate-only directory.
- `heartbeat.contract.ts` still owns behavioral text even though the architecture document says heartbeat behavior belongs in built-in skills.
- `src/agents/contracts/content/README.md` does not match the actual loaders.
- `src/agents/contracts/content/user-skill-policy.mandate.md` is a real policy artifact but is not wired into the runtime.
- `RuntimeSelection.ts` hardcodes `promptSource: 'local_shell'` even though the portfolio prompt can come from Langfuse.
- `RuntimeSelection.ts` and `SkillResolver.ts` duplicate core builtin-skill resolution logic.

## Non-Goals

This cleanup does not include:

- rewriting `PortfolioAgent` into a reducer or state machine
- changing tool bundle policy or Kyte product scope
- introducing a Langfuse-backed mandate loader for all contract and skill content
- broad renaming of built-in skill directories to match skill IDs
- changing the WhatsApp continuity model

This plan does not treat `RuntimeSelection.ts` as part of the capability-mandate ownership fix by itself.
`RuntimeSelection` remains in scope only for separately verified defects:

- hardcoded `promptSource` metadata that can be false at runtime
- duplicated skill-resolution logic shared with `SkillResolver.ts`

## Task 1: Lock In Ownership and Drift With Tests First

**Files:**
- Modify: `src/__tests__/agents/contracts/postConnect.contract.spec.ts`
- Modify: `src/__tests__/agents/contracts/heartbeat.contract.spec.ts`
- Modify: `src/__tests__/agents/contracts/kyteGate.contract.spec.ts`
- Modify: `src/__tests__/agents/contracts/skills.contract.spec.ts`
- Modify: `src/__tests__/agents/contracts/contract-ownership.spec.ts`
- Modify: `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`
- Create or modify: a focused parity test for runtime selection vs shared skill resolution if needed

**Step 1: Add failing assertions for the verified defects**

- `POST_CONNECT` must render `<facts>` and `<directives>`, not `---`.
- capability-report turns must not inject the same mandate twice.
- no directory under `src/agents/skills/builtin/` may contain only `mandate.md`.
- `HEARTBEAT_CONTRACT` must be facts-only after cleanup.
- `promptSource` must reflect the actual prompt source.
- runtime and reusable skill-resolution helpers must agree on builtin matching and ordering semantics.

**Step 2: Run the focused test set and confirm the new assertions fail**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/postConnect.contract.spec.ts src/__tests__/agents/contracts/heartbeat.contract.spec.ts src/__tests__/agents/contracts/kyteGate.contract.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/contracts/contract-ownership.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts
```

**Expected:** failures that correspond to the new assertions, not unrelated regressions.

**Step 3: Do not continue until the failures are specific**

- If the failures are noisy or ambiguous, tighten the assertions first.
- The purpose of this task is to make the later refactor measurable.

## Task 2: Normalize `POST_CONNECT` and Remove Only the Proven SOUL Duplication

**Files:**
- Modify: `src/agents/contracts/postConnect.contract.ts`
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/__tests__/agents/contracts/postConnect.contract.spec.ts`
- Modify: `src/__tests__/agents/contracts/ContractCompiler.spec.ts`

**Step 1: Fix `POST_CONNECT` fragment shape**

- Change `buildPostConnectContract()` to emit:
  - `<facts>`
  - fact lines
  - `</facts>`
  - `<directives>`
  - post-connect mandate
  - `</directives>`

**Step 2: Narrow the SOUL cleanup to the exact duplicated rule**

- Remove only the runtime SOUL guardrail that duplicates the shell instruction about internal implementation details.
- Do not flatten SOUL to `guardrails: none` unless the code proves the remaining rule is redundant.

**Step 3: Re-run focused tests**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/postConnect.contract.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
```

**Expected:** both tests pass with no `POST_CONNECT` separator drift and no exact shell/runtime duplication for the removed SOUL rule.

## Task 3: Make Capability Behavior Single-Sourced

**Files:**
- Modify: `src/agents/skills/builtin/capability/index.ts`
- Modify: `src/agents/contracts/capabilityReport.contract.ts`
- Modify: `src/__tests__/agents/contracts/skills.contract.spec.ts`
- Modify: capability-report acceptance test or fixture coverage

**Step 1: Remove the duplicate injection path**

- Remove `mandateFile` from `CAPABILITY_SKILL`.
- Keep capability-report behavior owned by `capabilityReport.contract.ts`.
- Keep capability facts deterministic and separate.

**Step 2: Verify compiled output contains the mandate once**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/skills.contract.spec.ts
```

**Expected:** capability-report turns still contain capability facts and instructions, but only one copy of the mandate text.

## Task 4: Move Kyte Gate Mandates to Contract Ownership

**Files:**
- Modify: `src/agents/contracts/kyteGate.contract.ts`
- Modify: `src/agents/contracts/content/README.md`
- Create: `src/agents/contracts/content/kyte-connected.mandate.md`
- Create: `src/agents/contracts/content/kyte-unconnected.mandate.md`
- Delete: `src/agents/skills/builtin/kyte/connected/mandate.md`
- Delete: `src/agents/skills/builtin/kyte/unconnected/mandate.md`
- Delete: `src/agents/skills/builtin/kyte/unconnected/`
- Modify: `src/__tests__/agents/contracts/kyteGate.contract.spec.ts`
- Modify: `src/__tests__/agents/contracts/contract-ownership.spec.ts`

**Step 1: Relocate the authored content**

- Move the connected and unconnected gate mandates under `src/agents/contracts/content/`.
- Update `kyteGate.contract.ts` to load them from contract content instead of `skills/builtin`.

**Step 2: Remove the mandate-only directory**

- Delete `src/agents/skills/builtin/kyte/unconnected/` once the loader no longer depends on it.
- Keep the actual auth-continuation skill code where it already lives. This task is about ownership, not about renaming the skill tree.

**Step 3: Update ownership docs and tests**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/kyteGate.contract.spec.ts src/__tests__/agents/contracts/contract-ownership.spec.ts
```

**Expected:** gate behavior is unchanged, but ownership is now consistent and there are no mandate-only built-in-skill directories.

## Task 5: Make Heartbeat Facts Contract-Owned and Heartbeat Behavior Skill-Owned

**Files:**
- Modify: `src/agents/contracts/heartbeat.contract.ts`
- Modify: `src/agents/skills/builtin/heartbeat/index.ts`
- Delete or repurpose: `src/agents/contracts/content/heartbeat-proactive-followup.mandate.md`
- Delete or repurpose: `src/agents/contracts/content/heartbeat-reminder-management.mandate.md`
- Modify: `src/__tests__/agents/contracts/heartbeat.contract.spec.ts`
- Modify: heartbeat-related acceptance fixtures if compiled prompt output changes

**Step 1: Remove behavioral prose from `HEARTBEAT_CONTRACT`**

- Delete `HEARTBEAT_BEHAVIORAL_DIRECTIVE`.
- Keep only deterministic invocation facts in `buildHeartbeatContract()`.

**Step 2: Keep heartbeat behavior in the built-in heartbeat skills**

- The architecture document already says heartbeat behavior belongs in built-in skills.
- Make that true in code by keeping each heartbeat behavior source in the skill definitions, not in contract content and not in contract TypeScript prose at the same time.

**Step 3: Resolve the stale heartbeat mandate files explicitly**

- If the intent is to keep heartbeat behavior inline in `src/agents/skills/builtin/heartbeat/index.ts`, delete the unused contract-content files.
- Do not leave dead authored files that imply a second source of truth.

**Step 4: Re-run heartbeat coverage**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/heartbeat.contract.spec.ts
```

**Expected:** the contract renders facts only, and heartbeat behavior remains available through the built-in skills path.

## Task 6: Integrate `user-skill-policy.mandate.md` Through `skills.contract.ts`

**Files:**
- Modify: `src/agents/contracts/skills.contract.ts`
- Modify: `src/agents/contracts/content/README.md`
- Modify: `src/__tests__/agents/contracts/skills.contract.spec.ts`

**Step 1: Treat this file as shared user-skill policy, not operator-skill behavior**

- Load `src/agents/contracts/content/user-skill-policy.mandate.md` only when user-authored skills are present in the resolved skill set.
- Inject it once in the skills-contract path, not through any built-in operator skill.

**Step 2: Make the injection shape explicit**

- Prefer one dedicated policy block in `buildSkillsContract()` before the per-skill blocks.
- Do not duplicate the policy per user skill.

**Step 3: Re-run skills-contract coverage**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/skills.contract.spec.ts
```

**Expected:** user-skill turns include the shared user-skill policy once, and operator skill behavior does not own that file.

## Task 7: Make `promptSource` Truthful End-to-End

**Files:**
- Modify: `src/infrastructure/langfuse/prompts.ts`
- Modify: `src/agents/prompts/portfolio.ts`
- Modify: `src/agents/runtime/types.ts`
- Modify: `src/agents/runtime/RuntimeSelection.ts`
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/agents/utils/DevSessionCollector.ts`
- Modify: `src/__tests__/infrastructure/langfuse/prompts.spec.ts`
- Modify: `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`
- Modify: `src/__tests__/agents/utils/DevSessionCollector.spec.ts`
- Update: `src/__tests__/fixtures/approved/*.json` that currently hardcode `local_shell`

**Step 1: Return prompt source metadata from the portfolio prompt path**

- Extend prompt resolution so the portfolio prompt path can distinguish:
  - Langfuse-served prompt
  - local fallback prompt
- Do not infer this later from configuration flags. Capture the actual resolution result.

**Step 2: Thread the real source through runtime artifacts**

- Remove the hardcoded `promptSource: 'local_shell'` from `resolveRuntimeSelection()`.
- Have `PortfolioAgent` pass the real prompt source into the runtime-selection or runtime-artifact path.

**Step 3: Update schema and fixture coverage**

Run:

```bash
pnpm test -- src/__tests__/infrastructure/langfuse/prompts.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/agents/utils/DevSessionCollector.spec.ts
```

**Expected:** when Langfuse serves the prompt, artifacts report the Langfuse source; when fallback is used, they report the local source.

## Task 8: Collapse Duplicate Skill-Resolution Logic Into Shared Helpers

**Files:**
- Modify: `src/agents/skills/SkillResolver.ts`
- Modify: `src/agents/runtime/RuntimeSelection.ts`
- Create if needed: a small shared helper under `src/agents/skills/`
- Modify: `src/__tests__/agents/skills/SkillResolver.spec.ts`
- Modify: `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`

**Step 1: Extract the duplicated matching rules**

- Move shared pieces such as:
  - runtime-condition detection
  - builtin runtime matching
  - builtin/user resolved sorting semantics
  - `userSkillToResolved()`
- Keep text-trigger counting where it belongs, but do not maintain two independent versions of the same runtime-condition logic.
- This task is in scope because the duplicated resolver logic is itself a verified defect, not because the capability-mandate cleanup requires `RuntimeSelection` edits.

**Step 2: Make `RuntimeSelection` consume the shared logic**

- `RuntimeSelection` can still work from analysis-derived candidate IDs.
- The point is to share the matching and ordering rules, not to force both code paths to take the exact same input shape.

**Step 3: Add a parity assertion**

- For a representative set of inputs, verify that the runtime path and the reusable resolver path produce the same builtin-skill ordering and match-source semantics once candidate sets are aligned.

Run:

```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts
```

**Expected:** both entry points now share one implementation of the rules that previously drifted.

## Task 9: Reconcile `contracts/content/README.md` and Refresh Fixtures

**Files:**
- Modify: `src/agents/contracts/content/README.md`
- Modify: `src/__tests__/agents/contracts/contract-ownership.spec.ts`
- Update: `src/__tests__/fixtures/approved/*.json` only where compiled content or prompt-source metadata changed

**Step 1: Rewrite the README as an ownership ledger**

- For every `.md` file in `src/agents/contracts/content/`, document exactly one of:
  - active loader file
  - intentionally pending integration
  - intentionally removed / superseded

**Step 2: Make the ownership test enforce the ledger**

- The README should not claim a file is integrated unless a real loader exists.
- The ownership test should fail if a file exists without README coverage.

**Step 3: Refresh approved fixtures only after unit tests pass**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/contract-ownership.spec.ts
UPDATE_FIXTURES=1 pnpm test -- src/__tests__/acceptance/
```

**Expected:** fixture diffs reflect only the intended contract/skills changes and prompt-source metadata changes.

## Final Verification

Run the focused suite first:

```bash
pnpm test -- src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/agents/contracts/postConnect.contract.spec.ts src/__tests__/agents/contracts/heartbeat.contract.spec.ts src/__tests__/agents/contracts/kyteGate.contract.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/contracts/contract-ownership.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/infrastructure/langfuse/prompts.spec.ts src/__tests__/agents/utils/DevSessionCollector.spec.ts
```

Then run the acceptance sweep:

```bash
pnpm test -- src/__tests__/acceptance/
```

## Completion Criteria

This cleanup is complete only when all of the following are true:

- `POST_CONNECT` uses the same facts/directives shape as the other mixed contract fragments.
- the exact duplicated SOUL rule is removed from runtime assembly.
- capability-report behavior is injected once.
- contract-owned Kyte mandates live under `src/agents/contracts/content/`.
- no directory under `src/agents/skills/builtin/` contains only `mandate.md`.
- `HEARTBEAT_CONTRACT` contains facts only.
- heartbeat behavior has one source of truth in the built-in skill layer.
- `user-skill-policy.mandate.md` is either integrated once through `skills.contract.ts` or explicitly removed in a follow-up decision. This plan assumes integration.
- `promptSource` reports what actually served the prompt.
- runtime selection and shared skill resolution no longer duplicate the same matching rules.
- `src/agents/contracts/content/README.md` matches the real loaders in code.

## Deferred Work

The following remain explicitly out of scope for this cleanup pass:

- a generic async mandate loader backed by Langfuse
- a broad skill-tree rename to match every skill ID
- a large `PortfolioAgent` orchestration redesign
- any expansion of Kyte from the current read-only / bounded tool surface to broader account mutation flows
