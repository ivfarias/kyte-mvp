# Kyte Feature Gating Stage 2 Built-In Skills Migration Plan

**Arc Position:** Stage 2 of the three-stage Kyte skill-native arc.
This stage is the architecture consolidation. It assumes Stage 1 is already working and migrates that proven behavior into the reusable built-in skill runtime before any user-authored skills are added.

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Migrate the proven Stage 1 Kyte gating behavior into reusable built-in skill primitives, then remove the Kyte expertise-agent path so the portfolio runtime becomes the single orchestrator plus first-party skills.

**Architecture:** This stage assumes Stage 1 already ships and works. Reuse the existing `KYTE_GATE`, deterministic gate resolver, upgrade/connect tools, and replay semantics. Introduce a built-in skill runtime that can later host user-authored skills on the same path, move Kyte behavior into built-in skills, and then remove `KyteSupportAgent` from the live runtime.

**Tech Stack:** TypeScript, Vitest, Zod, OpenAI Agents SDK, existing `PortfolioAgent`, existing Stage 1 Kyte gate modules.

---

### Task 1: Add Built-In Skill Runtime Primitives

**Files:**
- Create: `src/agents/skills/types.ts`
- Create: `src/agents/skills/BuiltinSkillRegistry.ts`
- Create: `src/agents/skills/SkillResolver.ts`
- Create: `src/agents/skills/index.ts`
- Create: `src/agents/contracts/skills.contract.ts`
- Test: `src/__tests__/agents/skills/SkillResolver.spec.ts`
- Test: `src/__tests__/agents/contracts/skills.contract.spec.ts`

**Step 1: Write the failing tests**

Add coverage for:
- runtime-conditioned built-in skill activation
- text-triggered built-in skill activation
- ranking and tie-breaking
- empty vs non-empty `SKILLS_CONTRACT`

**Step 2: Run tests to verify they fail**

Run:
```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts
```

Expected:
- FAIL because the runtime primitives do not exist

**Step 3: Implement the built-in skill runtime**

Create a minimal runtime shape for built-in skills with:
- `id`
- `name`
- `source`
- `priority`
- `allowedTools`
- optional text triggers
- optional runtime conditions
- behavior rules

Implement `SkillResolver.ts` to:
- normalize message text
- match runtime conditions against `kyteFeatureGate`
- sort deterministically
- return at most `3` skills

Implement `skills.contract.ts` to emit compact `SKILLS_CONTRACT` fragments.

Do not add user-profile-backed skills yet. The only goal here is the built-in runtime.

**Step 4: Re-run the tests**

Run:
```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/skills src/agents/contracts/skills.contract.ts src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts
git commit -m "feat: add built-in skill runtime"
```

### Task 2: Move Kyte Behavior Into Built-In Skills

**Files:**
- Modify: `src/agents/skills/BuiltinSkillRegistry.ts`
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/agents/contracts/ContractCompiler.ts`
- Modify: `src/__tests__/agents/skills/SkillResolver.spec.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`
- Modify: `src/__tests__/agents/contracts/ContractCompiler.spec.ts`

**Step 1: Write the failing tests**

Add coverage for these built-in skill IDs:
- `kyte_feature_access_connect`
- `kyte_feature_access_upgrade`
- `kyte_feature_support`
- `kyte_feature_intent_clarify`
- `kyte_feature_recovery_fallback`

Assert:
- denied action turns resolve connect/upgrade skills
- allowed turns resolve support skill
- ambiguous denied turns resolve clarify skill
- incomplete-profile turns resolve recovery skill

**Step 2: Run tests to verify they fail**

Run:
```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
```

Expected:
- FAIL because Kyte behavior is still portfolio-prompt-native

**Step 3: Implement the built-in Kyte skills**

Populate the built-in registry with Kyte skills that consume Stage 1 `KYTE_GATE` facts:
- connect skill for `no_account`
- upgrade/reactivation skill for `plan_too_low` / `subscription_expired`
- support skill for allowed turns
- clarify skill for ambiguous denied turns
- recovery skill for `incomplete_profile` and gate-aware failure recovery

Modify `PortfolioAgent`:
- resolve built-in skills after computing `kyteFeatureGate`
- compile `SKILLS_CONTRACT`
- keep `KYTE_GATE` and `SKILLS` together in the same run

Modify `ContractCompiler.ts`:
- add optional `skills?: string | null`
- insert `SKILLS` between `TOOLS` and `KYTE_GATE`, or between `TOOLS` and `METHOD` if that is what the Stage 1 compiler already expects
- keep section ordering stable and documented

Important note:
- Stage 2 is a migration, not a redesign
- do not change Stage 1 gate semantics, offer-plan policy, or replay/cache behavior unless tests prove a real incompatibility

**Step 4: Re-run the tests**

Run:
```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/skills/BuiltinSkillRegistry.ts src/agents/PortfolioAgent.ts src/agents/contracts/ContractCompiler.ts src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
git commit -m "feat: migrate kyte behavior into built-in skills"
```

### Task 3: Remove `KyteSupportAgent` From the Live Runtime

**Files:**
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/agents/prompts/portfolio.ts`
- Modify: `src/tools/expertise/index.ts`
- Modify: `src/agents/utils/tracing.ts`
- Modify: `src/agents/contracts/toolRegistry.ts`
- Modify: `src/__tests__/agents/expertise/tool-availability.spec.ts`
- Modify: `src/__tests__/agents/prompts/fallbackBody.xml.spec.ts`
- Delete: `src/agents/expertise/KyteSupportAgent.ts`
- Delete: `src/agents/prompts/kyte_support.ts`

**Step 1: Write the failing tests**

Add or update assertions so they verify:
- portfolio no longer reports `transfer_to_kyte_support_expertise`
- total `agentCount` becomes `5` including `PortfolioAgent`
- no remaining prompt XML test expects `kyte_support.ts`
- no expertise tool availability test instantiates `KyteSupportAgent`

**Step 2: Run tests to verify they fail**

Run:
```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/agents/prompts/fallbackBody.xml.spec.ts
```

Expected:
- FAIL because the legacy Kyte support path still exists

**Step 3: Remove the live Kyte support path safely**

Before deleting files, run:
```bash
rg -n "KyteSupportAgent|kyte_support|transfer_to_kyte_support_expertise" src
```

Expected:
- every reference is enumerated before removal

Then:
- remove the Kyte handoff from `PortfolioAgent`
- update `getStatus()` so `agentCount: 5` means portfolio + 4 remaining expertise agents
- remove Kyte support references from tracing and tool registry
- remove unused expertise-builder helpers
- delete `KyteSupportAgent.ts` and `kyte_support.ts`

**Step 4: Re-run the tests**

Run:
```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/agents/prompts/fallbackBody.xml.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/PortfolioAgent.ts src/agents/prompts/portfolio.ts src/tools/expertise/index.ts src/agents/utils/tracing.ts src/agents/contracts/toolRegistry.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/agents/prompts/fallbackBody.xml.spec.ts
git rm src/agents/expertise/KyteSupportAgent.ts src/agents/prompts/kyte_support.ts
git commit -m "refactor: remove kyte support agent from live runtime"
```

### Task 4: Final Verification and Migration Documentation

**Files:**
- Create: `docs/architecture/kyte-built-in-skills-migration.md`
- Modify: `README.md`

**Step 1: Write the migration doc**

Document:
- why Stage 1 shipped portfolio-native gating first
- why Stage 2 introduces built-in skill primitives afterward
- how Stage 2 reuses `KYTE_GATE` instead of changing gate semantics
- why Kyte support was the first expertise path migrated
- how this sets up the later user-authored skills feature

**Step 2: Run full verification**

Run:
```bash
pnpm run type-check
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/agents/prompts/fallbackBody.xml.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
```

Expected:
- type-check exits `0`
- built-in skill tests pass
- no live runtime path depends on `KyteSupportAgent`

**Step 3: Commit**

```bash
git add docs/architecture/kyte-built-in-skills-migration.md README.md
git commit -m "docs: describe kyte built-in skills migration"
```

## Assumptions
- Stage 1 is already implemented and stable.
- This stage must preserve Stage 1 behavior while improving the architecture.
- User-authored skills are still out of scope; the only purpose here is to land the reusable built-in path first.

## Hand-Off Note
- This stage is architectural consolidation.
- Do not use it to broaden Phase 1 rollout or change offer policy.
- Treat any change in user-facing Kyte behavior as a regression unless explicitly intended and tested.
