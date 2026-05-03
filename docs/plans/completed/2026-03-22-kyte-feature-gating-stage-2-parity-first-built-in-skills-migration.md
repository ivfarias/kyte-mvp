# Kyte Feature Gating Stage 2 Parity-First Built-In Skills Migration Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Migrate Stage 1 Kyte gating into a reusable built-in skill runtime without changing proven runtime behavior, then remove the legacy Kyte support agent path once parity is locked.

**Architecture:** Stage 2 is a selector migration first. `PortfolioAgent` remains the owner of replay, pending-intent cache mutation, login-link override, and deterministic post-connect replies; the new built-in skill runtime only resolves and exposes skill rules from existing `kyteFeatureGate` facts. After parity tests prove no behavioral drift, delete the live Kyte support agent path so the portfolio runtime becomes one orchestrator plus first-party skills.

**Tech Stack:** TypeScript, Vitest, Zod, OpenAI Agents SDK, existing `PortfolioAgent`, existing Stage 1 Kyte gate/post-connect runtime.

---

## Preconditions

- Start from a clean worktree. The current workspace has uncommitted Stage 1 review fixes in `src/agents/PortfolioAgent.ts` and `src/__tests__/PortfolioAgent.spec.ts`; commit or stash them before beginning Stage 2.
- Do not redesign Stage 1 semantics. Reuse the current `KYTE_GATE`, pending-intent cache, replay behavior, login-link override, upgrade/connect tools, and deterministic post-connect reply logic.
- Do not move ownership of side effects into the new skill runtime. The skill runtime should choose behavior, not mutate cache or synthesize reply precedence.

### Task 1: Lock Stage 1 Parity Before Migrating Anything

**Files:**
- Modify: `src/__tests__/PortfolioAgent.spec.ts`
- Test: `src/__tests__/PortfolioAgent.spec.ts`

**Step 1: Confirm the baseline is clean**

Run:
```bash
git status --short
```

Expected:
- no modified files related to Stage 1 remain uncommitted

**Step 2: Add characterization coverage for the Stage 1 parity matrix**

Extend `src/__tests__/PortfolioAgent.spec.ts` with an explicit `describe('Stage 2 parity matrix', ...)` block that locks these already-working behaviors:

- denied `no_account` action turn resolves the direct connect path
- denied `plan_too_low` action turn resolves upgrade/reactivation behavior
- denied `subscription_expired` action turn resolves upgrade/reactivation behavior
- denied `incomplete_profile` turn resolves recovery guidance without pretending Kai changed the account
- ambiguous denied turn asks one clarifying question and does not act
- allowed turn still routes to Kyte-support-style behavior without gating copy
- `connect_kyte_account` `{ action: 'send_login_link', link }` reply takes precedence over generic post-connect copy
- direct post-connect replies for `new_user`, `existing_user`, and `login_completed` stay deterministic
- `kyte_connected` replay continues the cached blocked goal and clears the cache only after successful replay

Use compact helper-driven tests rather than duplicating long setup. A representative structure is:

```ts
it.each([
  {
    name: 'send_login_link precedence',
    message: 'quero ativar pagamento online com pdv',
    toolOutput: { action: 'send_login_link', link: exactLink, connected: true, connection_kind: 'new_user' },
    expected: (reply: string) => {
      expect(reply).toBe(`Abra este link para finalizar a conexão: ${exactLink}`);
    },
  },
])('$name', async ({ message, toolOutput, expected }) => {
  // arrange cache/profile/runAgentSpy
  // assert exact reply behavior
});
```

**Step 3: Run the parity suite**

Run:
```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- PASS, because these are characterization tests for already-shipped Stage 1 behavior

**Step 4: Commit the parity lock**

```bash
git add src/__tests__/PortfolioAgent.spec.ts
git commit -m "test: lock kyte stage 1 parity matrix"
```

### Task 2: Add Built-In Skill Runtime Primitives

**Files:**
- Create: `src/agents/skills/types.ts`
- Create: `src/agents/skills/BuiltinSkillRegistry.ts`
- Create: `src/agents/skills/SkillResolver.ts`
- Create: `src/agents/skills/index.ts`
- Create: `src/agents/contracts/skills.contract.ts`
- Test: `src/__tests__/agents/skills/SkillResolver.spec.ts`
- Test: `src/__tests__/agents/contracts/skills.contract.spec.ts`

**Step 1: Write the failing resolver and contract tests**

Create `src/__tests__/agents/skills/SkillResolver.spec.ts` with coverage for:

- runtime-conditioned built-in skill activation using `kyteFeatureGate`
- text triggers as a secondary ranking signal only
- deterministic ranking and tie-breaking by `priority`, then `id`
- result cap of at most `3` skills
- empty result when no skills match

Create `src/__tests__/agents/contracts/skills.contract.spec.ts` with coverage for:

- empty `SKILLS_CONTRACT` output when no skills are resolved
- compact non-empty output when skills are resolved
- stable section formatting for `id`, `allowed_tools`, and rules

Use an explicit target runtime shape:

```ts
export interface BuiltinSkillDefinition {
  id: string;
  name: string;
  source: 'builtin';
  priority: number;
  allowedTools: string[];
  textTriggers?: string[];
  when?: {
    kyteGateAllowed?: boolean;
    kyteGateReasons?: Array<'no_account' | 'plan_too_low' | 'subscription_expired' | 'incomplete_profile'>;
    intentModes?: Array<'action' | 'informational' | 'ambiguous'>;
  };
  rules: string[];
}
```

**Step 2: Run tests to verify they fail**

Run:
```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts
```

Expected:
- FAIL because the runtime primitives do not exist yet

**Step 3: Implement the minimal built-in skill runtime**

Implement:

- `types.ts`: `BuiltinSkillDefinition`, `ResolvedBuiltinSkill`, and a small resolver context type
- `BuiltinSkillRegistry.ts`: registry access only; no Kyte behavior yet beyond empty/minimal wiring
- `SkillResolver.ts`: normalize message text, evaluate runtime predicates against `kyteFeatureGate`, score text triggers secondarily, sort deterministically, return at most `3` skills
- `skills.contract.ts`: emit a compact fragment like:

```ts
SKILLS_CONTRACT
skill=id:kyte_feature_access_connect|tools:connect_kyte_account|get_kyte_upgrade_link
rules:
- give one short positive sentence before asking for email
- never claim Kai activated anything inside Kyte
```

Keep this runtime deliberately small. No persistence, no user-authored skills, no separate execution path.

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

### Task 3: Resolve Kyte Built-In Skills But Keep Runtime Side Effects In PortfolioAgent

**Files:**
- Modify: `src/agents/skills/BuiltinSkillRegistry.ts`
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/agents/contracts/ContractCompiler.ts`
- Modify: `src/__tests__/agents/skills/SkillResolver.spec.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`
- Modify: `src/__tests__/agents/contracts/ContractCompiler.spec.ts`

**Step 1: Write the failing migration tests**

Add coverage for the built-in skill IDs:

- `kyte_feature_access_connect`
- `kyte_feature_access_upgrade`
- `kyte_feature_support`
- `kyte_feature_intent_clarify`
- `kyte_feature_recovery_fallback`

Assertions to add:

- denied `no_account` action turns resolve `kyte_feature_access_connect`
- denied `plan_too_low` and `subscription_expired` turns resolve `kyte_feature_access_upgrade`
- allowed turns resolve `kyte_feature_support`
- ambiguous denied turns resolve `kyte_feature_intent_clarify`
- `incomplete_profile` turns resolve `kyte_feature_recovery_fallback`
- `ContractCompiler` includes `SKILLS` between `TOOLS` and `KYTE_GATE`
- portfolio-compiled system prompts include `SKILLS` and still include `KYTE_GATE` on the same turn

**Step 2: Run tests to verify they fail**

Run:
```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
```

Expected:
- FAIL because Kyte behavior is still prompt-native and `SKILLS` does not exist in the compiled contract yet

**Step 3: Implement the migration without moving Stage 1 side effects**

Populate `BuiltinSkillRegistry.ts` with Kyte skills that consume existing `kyteFeatureGate` facts:

```ts
{
  id: 'kyte_feature_access_connect',
  name: 'Kyte feature access connect',
  source: 'builtin',
  priority: 300,
  allowedTools: ['connect_kyte_account'],
  when: { kyteGateAllowed: false, kyteGateReasons: ['no_account'], intentModes: ['action'] },
  rules: [
    'give one short positive sentence explaining Kyte can do the requested feature',
    'ask only for the email needed to create or connect the account',
    'never claim Kai activated anything inside Kyte',
  ],
}
```

Add the other four skill definitions in the same style.

Modify `PortfolioAgent.ts` so it:

- computes `resolvedSkills` after `kyteFeatureGate` is known
- builds `SKILLS_CONTRACT` from those resolved skills
- passes `skills` into `ContractCompiler`
- keeps replay, pending-intent persistence/clearing, login-link precedence, and deterministic post-connect replies in `PortfolioAgent`

Modify `ContractCompiler.ts` so it:

- accepts `skills?: string | null`
- emits `SKILLS` between `TOOLS` and `KYTE_GATE`
- omits the section cleanly when empty, just like `POST_CONNECT`

Important:

- runtime-conditioned matching is primary
- text-triggered matching is secondary
- do not change Stage 1 offer-plan policy or replay semantics unless a failing test proves incompatibility

**Step 4: Re-run the migration suite**

Run:
```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/skills/BuiltinSkillRegistry.ts src/agents/PortfolioAgent.ts src/agents/contracts/ContractCompiler.ts src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
git commit -m "feat: resolve kyte behavior through built-in skills"
```

### Task 4: Trim Prompt-Native Kyte Rules Only After SKILLS Parity Is Green

**Files:**
- Modify: `src/agents/prompts/portfolio.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`

**Step 1: Write the failing prompt-parity tests**

Update the portfolio prompt assertions so they stop depending on the long Stage 1 Kyte prose block and instead verify:

- the prompt still states that Kai must not claim to activate/configure/write inside Kyte
- the prompt prefers direct resolution for gated turns
- the prompt no longer needs detailed connect/upgrade/recovery scripts duplicated in prose when `SKILLS` provides them

Keep existing prompt assertions that still represent global portfolio behavior; delete only the ones that are now supposed to live in `SKILLS_CONTRACT`.

**Step 2: Run tests to verify they fail**

Run:
```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- FAIL because the prompt still duplicates Stage 1 Kyte scripting

**Step 3: Reduce prompt duplication**

Replace the long `KYTE GATE DIRECT HANDLING` prose block in `src/agents/prompts/portfolio.ts` with a shorter rule set such as:

```ts
- when `KYTE_GATE` is present, treat it as the source of truth for access state
- when `SKILLS` is present, follow the matching skill rules before improvising
- never claim that Kai activated, configured, enabled, or wrote data inside Kyte
- keep tool and handoff mechanics invisible to the user
```

Do not remove generic portfolio orchestration rules that still apply outside Kyte.

**Step 4: Re-run the prompt suite**

Run:
```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/prompts/portfolio.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "refactor: move kyte prompt scripting into skills contract"
```

### Task 5: Remove `KyteSupportAgent` From The Live Runtime Only After Portfolio Parity Holds

**Files:**
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/agents/prompts/portfolio.ts`
- Modify: `src/tools/expertise/index.ts`
- Modify: `src/agents/utils/tracing.ts`
- Modify: `src/agents/contracts/toolRegistry.ts`
- Modify: `src/server.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`
- Modify: `src/__tests__/agents/expertise/tool-availability.spec.ts`
- Modify: `src/__tests__/agents/prompts/fallbackBody.xml.spec.ts`
- Modify: `src/__tests__/server/startup-schema-validation.spec.ts`
- Delete: `src/agents/expertise/KyteSupportAgent.ts`
- Delete: `src/agents/prompts/kyte_support.ts`

**Step 1: Enumerate every remaining live reference**

Run:
```bash
rg -n "KyteSupportAgent|kyte_support|transfer_to_kyte_support_expertise|buildKyteSupportExpertiseTools" src
```

Expected:
- every live reference is listed before deletion begins

**Step 2: Write the failing cleanup tests**

Update assertions so they verify:

- `PortfolioAgent` no longer exposes `transfer_to_kyte_support_expertise`
- `PortfolioAgent.getStatus()` reports `agentCount: 5` for portfolio + four remaining expertise agents
- expertise tool availability tests no longer instantiate `KyteSupportAgent`
- fallback XML tests no longer expect `kyte_support.ts`
- server startup schema validation still passes without `buildKyteSupportExpertiseTools`

**Step 3: Run tests to verify they fail**

Run:
```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/agents/prompts/fallbackBody.xml.spec.ts src/__tests__/server/startup-schema-validation.spec.ts
```

Expected:
- FAIL because the legacy Kyte support path still exists

**Step 4: Remove the legacy path safely**

Make these changes:

- remove `KyteSupportAgent` construction and handoff wiring from `PortfolioAgent.ts`
- remove `transfer_to_kyte_support_expertise` from `portfolio.ts` transfer target copy
- delete `buildKyteSupportExpertiseTools()` and fold any still-needed tools into the portfolio/shared paths only if required by live runtime
- remove the Kyte support entry from `toolRegistry.ts`
- remove tracing metadata for `transfer_to_kyte_support_expertise`
- update `server.ts` startup tool collection to stop importing `buildKyteSupportExpertiseTools`
- delete `src/agents/expertise/KyteSupportAgent.ts`
- delete `src/agents/prompts/kyte_support.ts`

Do not remove shared tools such as `search_kyte_docs`, `get_kyte_price`, or `connect_kyte_account` from the live runtime if `PortfolioAgent` still needs them.

**Step 5: Re-run the cleanup suite**

Run:
```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/agents/prompts/fallbackBody.xml.spec.ts src/__tests__/server/startup-schema-validation.spec.ts
```

Expected:
- PASS

**Step 6: Commit**

```bash
git add src/agents/PortfolioAgent.ts src/agents/prompts/portfolio.ts src/tools/expertise/index.ts src/agents/utils/tracing.ts src/agents/contracts/toolRegistry.ts src/server.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/agents/prompts/fallbackBody.xml.spec.ts src/__tests__/server/startup-schema-validation.spec.ts
git rm src/agents/expertise/KyteSupportAgent.ts src/agents/prompts/kyte_support.ts
git commit -m "refactor: remove kyte support agent from live runtime"
```

### Task 6: Final Verification And Migration Documentation

**Files:**
- Create: `docs/architecture/kyte-built-in-skills-migration.md`
- Modify: `README.md`

**Step 1: Write the migration document**

Document:

- why Stage 1 shipped portfolio-native gating first
- why this Stage 2 plan is parity-first instead of a behavior rewrite
- which responsibilities stay in `PortfolioAgent`
- how `SKILLS` and `KYTE_GATE` work together
- why the Kyte support expertise path was removed after parity, not before
- how this prepares Stage 3 user-authored skills to target the same runtime path

**Step 2: Run full verification**

Run:
```bash
pnpm run type-check
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/agents/prompts/fallbackBody.xml.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/server/startup-schema-validation.spec.ts
```

Expected:
- `type-check` exits `0`
- built-in skill tests pass
- portfolio parity matrix still passes
- no live runtime path depends on `KyteSupportAgent`

**Step 3: Request review before closing the branch**

Use `requesting-code-review` against the final Stage 2 delta and resolve findings before merge.

**Step 4: Commit**

```bash
git add docs/architecture/kyte-built-in-skills-migration.md README.md
git commit -m "docs: describe kyte built-in skills migration"
```

## Notes For Execution

- Prefer small commits exactly as scoped above; do not batch Tasks 2 through 5 into one large changeset.
- If a migration test fails because a Stage 1 behavior was accidentally moved out of `PortfolioAgent`, revert that movement and keep the side effect local.
- If the prompt cleanup in Task 4 causes parity regressions, stop and restore the Stage 1 wording until the `SKILLS` contract is demonstrably sufficient.
- Stage 3 must build on the runtime introduced here. Do not invent a second skill-selection path.
