# Kyte Consult-First Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Replace Kyte's gate-first routing with consult-first behavior, while keeping store-data queries hard-gated behind connected Prime or trial access.

**Architecture:** Split `query_kyte_store` into a new `kyte_data` bundle, simplify builtin Kyte routing to support/data/auth-continuation only, and collapse mandate selection to connected vs unconnected branches plus a mixed-intent override. Update focused unit tests first, then refresh acceptance fixtures against the new contracts.

**Tech Stack:** TypeScript, Vitest, runtime contract compilation, portfolio tool bundles.

---

### Task 1: Lock bundle and skill behavior with failing tests

**Files:**
- Modify: `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`
- Modify: `src/__tests__/agents/contracts/kyteGate.contract.spec.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`
- Modify: `src/__tests__/tools/portfolio-tools.spec.ts`

**Step 1: Write the failing tests**

Add assertions for:
- `kyte_data` only when `kyte_user=true` and subscription is `prime` or `trial`
- consult-first no-account turns using `kyte_feature_support`, not forced connect/clarify/discovery skills
- new `kyte_data_query` runtime skill for connected store-data turns
- connected mandate selection for allowed, plan-too-low, expired, and incomplete-profile cases
- facts block exposing `plan_required` and `subscription_status`

**Step 2: Run targeted tests to verify they fail**

Run: `npx vitest run src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/agents/contracts/kyteGate.contract.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/tools/portfolio-tools.spec.ts`

### Task 2: Implement consult-first runtime changes

**Files:**
- Modify: `src/tools/portfolio/constants.ts`
- Modify: `src/tools/portfolio/index.ts`
- Modify: `src/agents/runtime/RuntimeSelection.ts`
- Modify: `src/agents/runtime/CapabilityRenderer.ts`
- Modify: `src/agents/skills/builtin/kyte.ts`
- Modify: `src/agents/contracts/kyteGate.contract.ts`
- Create: `src/agents/contracts/content/kyte-unconnected.mandate.md`
- Create: `src/agents/contracts/content/kyte-connected.mandate.md`
- Delete: legacy Kyte mandate files no longer referenced

**Step 1: Implement the minimal runtime changes**

Move `query_kyte_store` into `kyte_data`, thread subscription-aware bundle activation through runtime selection, replace old built-in Kyte skills with support/data/auth-continuation, and simplify mandate lookup to connected vs unconnected plus optional mixed-intent append.

**Step 2: Run targeted tests to verify they pass**

Run: `npx vitest run src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/agents/contracts/kyteGate.contract.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/tools/portfolio-tools.spec.ts`

### Task 3: Refresh acceptance coverage and verify the branch

**Files:**
- Modify: `src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts`
- Modify: `src/__tests__/acceptance/forensic-audit-fixes.acceptance.spec.ts`
- Update: `src/__tests__/fixtures/approved/*`

**Step 1: Add or adjust acceptance assertions for consult-first behavior**

Cover:
- unconnected discovery turns staying consultative without an email ask
- explicit consent turns prompting for email
- plan-too-low turns discussing the feature without forced upgrade flow
- store-data runtime exposure only on Prime or trial

**Step 2: Re-approve fixtures and run full verification**

Run:
- `UPDATE_FIXTURES=1 npx vitest run src/__tests__/acceptance/`
- `npx vitest run -v`
- `npx tsc --noEmit`

**Step 3: Commit**

Run:
- `git add .`
- `git commit -m "refactor(kyte): consult-first architecture — remove premature gates, add kyte_data bundle, consolidate mandates"`
