# Phase 7+8: Heartbeat/User-Skill Mandate Convergence and Observability Signoff

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Close the final two behavioral contract gaps (heartbeat mandate files, user-skill-policy wiring) and make `promptSource` truthful in runtime artifacts — completing the production architecture recovery.

**Architecture:** Three targeted gaps remain after Phase 6:
1. `heartbeat_proactive_followup` and `heartbeat_reminder_management` have no `mandateFile` — their SKILLS_CONTRACT block is rules-only with no authored behavioral artifact.
2. `buildSkillsContract` never appends `user-skill-policy.mandate.md` when user-sourced skills resolve — no contract-layer sandbox guard in the compiled system prompt.
3. `PROMPT_SOURCES` only has `'local_shell'`. `portfolioInstructions` calls Langfuse with circuit-breaker+fallback but `RuntimeSelection` always emits `'local_shell'` regardless — `promptSource` in artifacts is never truthful.

After this phase: all skill families (specialist, kyte, heartbeat, operator, user) have authored mandate contracts flowing through `buildSkillsContract`. User-skill sandbox policy is enforced at the contract layer. `promptSource` reflects reality. Final acceptance signoff confirms all `PROJECT_EVOLUTION_SUMMARY.md` claims are backed by the runtime.

**Tech Stack:** TypeScript, Vitest, existing mandate/contract pattern (`skills.contract.ts`, `mandateFile` field, `PROMPT_SOURCES` union).

---

## Pre-flight

Read these files before starting:

- `src/agents/skills/builtin/heartbeat.ts` — the two heartbeat skills (no `mandateFile` set)
- `src/agents/skills/builtin/specialists.ts` — reference pattern for `mandateFile` on builtin skills
- `src/agents/contracts/skills.contract.ts` — `buildSkillsContract`, `loadMandateContent`, `mandateCache`, `isResolvedBuiltinSkill` check that gates `skill_mandate=` injection
- `src/agents/contracts/content/user-skill-policy.mandate.md` — authored, awaiting wiring
- `src/agents/contracts/content/README.md` — authoring rules and pending-integration table
- `src/agents/runtime/types.ts` — `PROMPT_SOURCES`, `PromptSource`, `RuntimeSelection.promptSource`
- `src/agents/runtime/RuntimeSelection.ts` — `resolveRuntimeSelection`, hardcoded `promptSource: 'local_shell'`
- `src/agents/prompts/portfolio.ts` — `portfolioInstructions`, `resolveLangfuseTextPrompt`, fallback pattern
- `src/agents/PortfolioAgent.ts` — `buildPreInputItems` where `portfolioInstructions` is called, `preparePortfolioSession` where `runtimeSelection` is built
- `src/__tests__/agents/contracts/skills.contract.spec.ts` — existing tests, mandate loading coverage
- `src/__tests__/agents/skills/BuiltinSkillRegistry.spec.ts` — registry assertions
- `src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts` — harness pattern
- `src/__tests__/fixtures/approved/heartbeat-invocation-turn.json` — current heartbeat fixture (no skill_mandate)
- `src/__tests__/fixtures/approved/heartbeat-reminder-clarification-turn.json` — reminder management fixture
- `src/__tests__/fixtures/approved/user-skill-trigger-turn.json` — user skill fixture (no user-skill-policy)
- `src/__tests__/fixtures/approved/operator-skill-authoring-turn.json` — operator skill fixture
- `docs/plans/PROJECT_EVOLUTION_SUMMARY.md` — the target contract for final signoff

Run `pnpm test` to confirm all tests green before touching anything.

---

## Task 1: Author heartbeat mandate files

### What

Create two mandate files for the heartbeat builtin skills. Follow the same style as `kyte-no-account.mandate.md` and specialist mandate files — branch condition, behavioral rules, stopping conditions, hard guardrails.

### Files

- Create: `src/agents/contracts/content/heartbeat-proactive-followup.mandate.md`
- Create: `src/agents/contracts/content/heartbeat-reminder-management.mandate.md`
- Modify: `src/agents/contracts/content/README.md`

### Step 1: Create `heartbeat-proactive-followup.mandate.md`

```markdown
# Heartbeat Proactive Follow-Up — Behavioral Mandate

## Branch Condition
HEARTBEAT_CONTRACT present with action_type=reminder, trigger=cron or event.

## Turn Identity
This turn was NOT initiated by the user.
It was triggered by a scheduled rule. Treat it as a proactive follow-up, not a fresh user request.

## Delivery Style
Deliver the scheduled reminder or check-in directly and briefly.
One or two sentences maximum. No preamble, no explanation of why you are reaching out.

## Repetition Rule
Do not ask the user to schedule the same reminder again during this turn.
If the scheduled context (action, payload) is present in HEARTBEAT_CONTRACT, use it — do not ask for information already provided.

## Stopping Condition
If the HEARTBEAT_CONTRACT fields are missing or malformed, acknowledge the follow-up briefly and wait for the user to respond.
Do not improvise a reminder action that was not in the scheduled rule.

## Hard Guardrail
Never claim that Kai performed a remote action as part of this heartbeat delivery.
Heartbeat turns deliver reminders and check-ins — they do not execute business operations unless the user explicitly requests it in a follow-up turn.
```

### Step 2: Create `heartbeat-reminder-management.mandate.md`

```markdown
# Heartbeat Reminder Management — Behavioral Mandate

## Branch Condition
User explicitly requests to schedule, list, or delete a reminder in the current turn.

## Tool Usage
Use `schedule_reminder` to create a new reminder after confirming the required details (action and schedule).
Use `list_reminders` before editing or deleting — never act on a reminder without an explicit rule id from the current turn's list result.
Use `delete_reminder` only after the user confirms which reminder to remove by referencing a listed id.

## Confirmation Policy
Confirm a reminder only after `schedule_reminder` succeeds and returns a rule id in this turn.
Never confirm scheduling before the tool result is returned.

## Question Policy
Ask at most one clarifying question per turn.
Missing schedule → ask for the time or recurrence before calling the tool.
Missing action → ask what the reminder should say.
Do not ask for both in the same turn.

## Repetition Rule
Do not re-confirm or re-list reminders that were already confirmed or listed in this same turn.

## Hard Guardrail
Never claim a reminder was saved, deleted, or modified unless a tool result from this turn confirms it.
Never invent rule ids or reminder details not present in a tool result from this turn.
```

### Step 3: Update `README.md`

Move `user-skill-policy.mandate.md` row to "Integrated" (it will be wired in Task 3). Add heartbeat mandate rows as "Authored — Pending Integration (Phase 7)":

```markdown
| `heartbeat-proactive-followup.mandate.md` | `skills.contract.ts` via `mandateFile` on `heartbeat_proactive_followup` | Phase 7 |
| `heartbeat-reminder-management.mandate.md` | `skills.contract.ts` via `mandateFile` on `heartbeat_reminder_management` | Phase 7 |
```

### Step 4: Commit

```bash
git add src/agents/contracts/content/heartbeat-proactive-followup.mandate.md \
        src/agents/contracts/content/heartbeat-reminder-management.mandate.md \
        src/agents/contracts/content/README.md
git commit -m "feat(contracts): author heartbeat mandate files for proactive followup and reminder management"
```

---

## Task 2: Wire mandate files onto heartbeat builtin skills

### What

Add `mandateFile` to both heartbeat skill definitions in `heartbeat.ts`. The `mandateCache` in `skills.contract.ts` already eagerly loads all `.md` files in the content directory, so no changes to `skills.contract.ts` are needed — the file just needs to exist and be referenced correctly.

### Files

- Modify: `src/agents/skills/builtin/heartbeat.ts`
- Test: `src/__tests__/agents/contracts/skills.contract.spec.ts`
- Test: `src/__tests__/agents/skills/BuiltinSkillRegistry.spec.ts`

### Step 1: Write failing tests in `skills.contract.spec.ts`

Add two tests following the exact pattern of the specialist mandate tests already in the file:

```typescript
it('includes mandate content for heartbeat_proactive_followup skill', () => {
  const contract = buildSkillsContract({
    skills: [{
      id: 'heartbeat_proactive_followup',
      source: 'builtin',
      priority: 305,
      allowedTools: [],
      matchSources: ['runtime'],
      rules: ['treat HEARTBEAT as a scheduled proactive follow-up'],
      behavior: {},
      mandateFile: 'src/agents/contracts/content/heartbeat-proactive-followup.mandate.md',
    }],
  });

  expect(contract).toContain('skill_mandate=');
  expect(contract).toContain('Heartbeat Proactive Follow-Up');
  expect(contract).toContain('was NOT initiated by the user');
});

it('includes mandate content for heartbeat_reminder_management skill', () => {
  const contract = buildSkillsContract({
    skills: [{
      id: 'heartbeat_reminder_management',
      source: 'builtin',
      priority: 250,
      allowedTools: ['schedule_reminder', 'list_reminders', 'delete_reminder'],
      matchSources: ['runtime'],
      rules: ['handle reminder requests directly'],
      behavior: {},
      mandateFile: 'src/agents/contracts/content/heartbeat-reminder-management.mandate.md',
    }],
  });

  expect(contract).toContain('skill_mandate=');
  expect(contract).toContain('Heartbeat Reminder Management');
  expect(contract).toContain('list_reminders before editing or deleting');
});
```

Run: `pnpm test src/__tests__/agents/contracts/skills.contract.spec.ts`
Expected: FAIL — `mandateFile` not set on the skills, so `skill_mandate=` never appears.

### Step 2: Add `mandateFile` to both skills in `heartbeat.ts`

```typescript
{
  id: 'heartbeat_proactive_followup',
  // ... existing fields ...
  mandateFile: 'src/agents/contracts/content/heartbeat-proactive-followup.mandate.md',
  rules: [
    // ... existing rules unchanged ...
  ],
},
{
  id: 'heartbeat_reminder_management',
  // ... existing fields ...
  mandateFile: 'src/agents/contracts/content/heartbeat-reminder-management.mandate.md',
  rules: [
    // ... existing rules unchanged ...
  ],
},
```

### Step 3: Run tests

Run: `pnpm test src/__tests__/agents/contracts/skills.contract.spec.ts`
Expected: PASS.

Run: `pnpm test`
Expected: only acceptance fixture divergences (heartbeat fixtures will change — known, fix in Task 5).

### Step 4: Add registry assertions

In `BuiltinSkillRegistry.spec.ts`, assert `mandateFile` is set on both heartbeat skills:

```typescript
it('heartbeat skills have mandateFile set', () => {
  const skills = getBuiltinSkills();
  const followup = skills.find(s => s.id === 'heartbeat_proactive_followup');
  const management = skills.find(s => s.id === 'heartbeat_reminder_management');
  expect(followup?.mandateFile).toContain('heartbeat-proactive-followup.mandate.md');
  expect(management?.mandateFile).toContain('heartbeat-reminder-management.mandate.md');
});
```

Run: `pnpm test src/__tests__/agents/skills/BuiltinSkillRegistry.spec.ts`
Expected: PASS.

### Step 5: Commit

```bash
git add src/agents/skills/builtin/heartbeat.ts \
        src/__tests__/agents/contracts/skills.contract.spec.ts \
        src/__tests__/agents/skills/BuiltinSkillRegistry.spec.ts
git commit -m "feat(skills): wire heartbeat mandate files onto builtin skill definitions"
```

---

## Task 3: Wire user-skill-policy mandate into `buildSkillsContract`

### What

When any user-sourced skill is present in the resolved skills list, append the `user-skill-policy.mandate.md` content as a contract-level block after the SKILLS section. This is a new injection point — not per-skill like `mandateFile`, but once per turn when the user-skill path is active.

The mandate content is already in the `mandateCache` (eagerly loaded from the content dir). Read the key: `user-skill-policy.mandate.md`.

### Files

- Modify: `src/agents/contracts/skills.contract.ts`
- Modify: `src/agents/contracts/content/README.md`
- Test: `src/__tests__/agents/contracts/skills.contract.spec.ts`

### Step 1: Write failing tests

```typescript
describe('user-skill-policy mandate injection', () => {
  it('appends user-skill-policy mandate when any user-sourced skill is present', () => {
    const contract = buildSkillsContract({
      skills: [{
        id: 'bundle-offer',
        source: 'user',
        priority: 80,
        allowedTools: ['get_user_profile'],
        matchSources: ['text'],
        rules: ['pursue this goal: Lead with bundles.'],
      }],
    });

    expect(contract).toContain('SKILLS_CONTRACT');
    expect(contract).toContain('skill_id=bundle-offer');
    // User skill policy mandate must appear
    expect(contract).toContain('User Skill Policy');
    expect(contract).toContain('allowedTools');
  });

  it('does NOT append user-skill-policy mandate when only builtin skills are present', () => {
    const contract = buildSkillsContract({
      skills: [{
        id: 'kyte_feature_access_connect',
        source: 'builtin',
        priority: 300,
        allowedTools: ['connect_kyte_account'],
        matchSources: ['runtime'],
        rules: ['give one short positive sentence'],
      }],
    });

    expect(contract).not.toContain('User Skill Policy');
  });

  it('appends user-skill-policy mandate once even when multiple user skills are present', () => {
    const contract = buildSkillsContract({
      skills: [
        {
          id: 'bundle-offer',
          source: 'user',
          priority: 80,
          allowedTools: ['get_user_profile'],
          matchSources: ['text'],
          rules: ['pursue this goal: Lead with bundles.'],
        },
        {
          id: 'upsell-flow',
          source: 'user',
          priority: 60,
          allowedTools: ['get_user_profile'],
          matchSources: ['text'],
          rules: ['pursue this goal: Upsell premium.'],
        },
      ],
    });

    const count = (contract.match(/User Skill Policy/g) ?? []).length;
    expect(count).toBe(1);
  });
});
```

Run: `pnpm test src/__tests__/agents/contracts/skills.contract.spec.ts`
Expected: FAIL — `User Skill Policy` never appears.

### Step 2: Implement in `skills.contract.ts`

Add a constant for the policy mandate key at module level (after the `mandateCache` is built):

```typescript
const USER_SKILL_POLICY_KEY = 'user-skill-policy.mandate.md';
const USER_SKILL_POLICY_MANDATE = mandateCache.get(USER_SKILL_POLICY_KEY) ?? '';
```

In `buildSkillsContract`, detect whether any user-sourced skill is present and append the policy mandate:

```typescript
export function buildSkillsContract(input: {
  skills: readonly ResolvedSkill[] | null | undefined;
}): string {
  if (!input.skills?.length) return '';

  const skillsBlock = [
    'SKILLS_CONTRACT',
    ...input.skills.map((skill) => {
      // ... existing per-skill rendering (unchanged) ...
    }),
  ].join('\n\n');

  const hasUserSkills = input.skills.some((skill) => skill.source === 'user');
  if (hasUserSkills && USER_SKILL_POLICY_MANDATE) {
    return `${skillsBlock}\n\nUSER_SKILL_POLICY\n${USER_SKILL_POLICY_MANDATE}`;
  }

  return skillsBlock;
}
```

### Step 3: Run tests

Run: `pnpm test src/__tests__/agents/contracts/skills.contract.spec.ts`
Expected: all tests PASS including new ones.

Run: `pnpm test`
Expected: only acceptance fixture divergences (user-skill-trigger-turn will change — known, fix in Task 5).

### Step 4: Update `README.md`

Move `user-skill-policy.mandate.md` from "Pending Integration" to "Integrated" table:

```markdown
| `user-skill-policy.mandate.md` | `skills.contract.ts` (injected as USER_SKILL_POLICY block when user skills resolve) | Phase 7 |
```

Also update the heartbeat rows from pending → integrated.

### Step 5: Commit

```bash
git add src/agents/contracts/skills.contract.ts \
        src/__tests__/agents/contracts/skills.contract.spec.ts \
        src/agents/contracts/content/README.md
git commit -m "feat(contracts): inject user-skill-policy mandate block when user skills resolve"
```

---

## Task 4: Make `promptSource` truthful

### What

`PROMPT_SOURCES` only has `'local_shell'`. `portfolioInstructions` fetches from Langfuse (falling back to local) but `RuntimeSelection` always emits `'local_shell'`. The fix: add `'langfuse_prompt'` to the union, make `portfolioInstructions` return a tagged result `{ instructions: string; source: PromptSource }`, and thread the source through to `RuntimeSelection` via a late-update path in `PortfolioAgent`.

**Important constraint:** `RuntimeSelection` is built during `preparePortfolioSession` before `portfolioInstructions` is called (which happens inside `buildPreInputItems`). Rather than restructure the call order, update `runtimeSelection.promptSource` in place after `buildPreInputItems` resolves — `MutableRunContext` already allows this pattern (see how `kyteFeatureGate` is overwritten).

### Files

- Modify: `src/agents/runtime/types.ts`
- Modify: `src/agents/prompts/portfolio.ts`
- Modify: `src/agents/PortfolioAgent.ts`
- Test: `src/__tests__/agents/runtime/TurnAnalysis.spec.ts` (no change needed — `promptSource` is a RuntimeSelection field)
- Test: `src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts` (acceptance fixtures will reflect updated `promptSource`)

### Step 1: Add `'langfuse_prompt'` to `PROMPT_SOURCES`

In `types.ts`:

```typescript
export const PROMPT_SOURCES = ['local_shell', 'langfuse_prompt'] as const;
```

No other changes to `types.ts` needed — `PromptSource` is derived from the tuple.

### Step 2: Update `portfolioInstructions` to return tagged result

Change the return type and add a source tag:

```typescript
export interface PortfolioInstructionsResult {
  instructions: string;
  source: PromptSource;
}

export async function portfolioInstructions(runContext: unknown): Promise<PortfolioInstructionsResult> {
  const localeContext = runContext as Parameters<typeof getLanguageInstructionForRunContext>[0];
  const langLine = getLanguageInstructionForRunContext(localeContext);
  let resolvedFromLangfuse = false;

  const rawInstructions = await resolveLangfuseTextPrompt({
    name: PROMPT_NAME,
    variables: { langLine, RECOMMENDED_PROMPT_PREFIX },
    fallback: () => `${langLine}\n${RECOMMENDED_PROMPT_PREFIX}\n\n${PORTFOLIO_FALLBACK_BODY}`,
    onSource: (fromLangfuse: boolean) => {
      resolvedFromLangfuse = fromLangfuse;
    },
  });

  const instructions = applyLanguageAndPrefixGuards({
    instructions: rawInstructions,
    promptName: PROMPT_NAME,
    languageInstruction: langLine,
    recommendedPromptPrefix: RECOMMENDED_PROMPT_PREFIX,
  });

  return {
    instructions,
    source: resolvedFromLangfuse ? 'langfuse_prompt' : 'local_shell',
  };
}
```

**Important:** Check whether `resolveLangfuseTextPrompt` already exposes a way to know if the fallback was used. Read `src/infrastructure/langfuse/prompts.ts` carefully before implementing.

- If `resolveLangfuseTextPrompt` returns the prompt string directly with no source signal: add an `onSource` callback parameter to it, or wrap with a try/catch where fallback path = `local_shell` and Langfuse path = `langfuse_prompt`.
- Prefer the minimal change: if `resolveLangfuseTextPrompt` uses a `fallback` function, wrap the fallback to set a flag when called.

The simplest approach that requires no changes to `prompts.ts`:

```typescript
let usedFallback = false;
const fallbackFn = () => {
  usedFallback = true;
  return `${langLine}\n${RECOMMENDED_PROMPT_PREFIX}\n\n${PORTFOLIO_FALLBACK_BODY}`;
};

const rawInstructions = await resolveLangfuseTextPrompt({
  name: PROMPT_NAME,
  variables: { langLine, RECOMMENDED_PROMPT_PREFIX },
  fallback: fallbackFn,
});

return {
  instructions: applyLanguageAndPrefixGuards({ ... }),
  source: usedFallback ? 'local_shell' : 'langfuse_prompt',
};
```

Note: this correctly identifies `'local_shell'` when the circuit is open or Langfuse is unavailable. It correctly identifies `'langfuse_prompt'` when Langfuse served the prompt.

### Step 3: Update call sites in `PortfolioAgent`

`portfolioInstructions` is used as the `instructions` field passed to `Agent.create`. There are two places:

1. Constructor: `portfolioInstructions` is passed as the `instructions` property to `Agent.create` for `portfolioManagerAgent`. This is a function reference — the agent SDK calls it per-turn, so the tagged result won't be available until after `buildPreInputItems` runs. Wrap the call to capture source.

2. `createRuntimePortfolioAgent`: same pattern.

The practical fix: in `buildPreInputItems`, call `portfolioInstructions(agentContext)` explicitly to get the tagged result, use `result.instructions` as the instructions string, and update `runtimeSelection.promptSource = result.source` in the `MutableRunContext` after the call.

Read `buildPreInputItems` and `createRuntimePortfolioAgent` carefully — the agent SDK may or may not call `instructions` as an async function vs. a static value. Adapt accordingly without breaking existing behavior.

If the SDK calls `instructions` lazily per-turn and the result can't be intercepted cleanly: a simpler approach is to expose a module-level `lastPromptSource` variable that `portfolioInstructions` sets as a side effect, and read it from `PortfolioAgent` immediately after the instructions are compiled. This is intentionally simple and correct for a single-threaded per-request execution path. Use this approach if the tagged-return approach requires significant restructuring.

### Step 4: Write a unit test

In `src/__tests__/agents/runtime/TurnAnalysis.spec.ts` or a new file:

```typescript
it('PROMPT_SOURCES includes langfuse_prompt', () => {
  expect(PROMPT_SOURCES).toContain('langfuse_prompt');
});
```

Run: `pnpm test`
Expected: passes (type-level change).

### Step 5: Commit

```bash
git add src/agents/runtime/types.ts \
        src/agents/prompts/portfolio.ts \
        src/agents/PortfolioAgent.ts
git commit -m "feat(runtime): add langfuse_prompt to PROMPT_SOURCES and make promptSource truthful"
```

---

## Task 5: Re-approve acceptance fixtures

### What

Three fixture groups will have diverged:
1. Heartbeat fixtures — now include `skill_mandate=` content in compiled contracts
2. User-skill-trigger fixture — now includes `USER_SKILL_POLICY` block
3. All fixtures — `promptSource` may have changed if Langfuse is mocked/unavailable in tests (expect `'local_shell'` — the fallback fires in tests since Langfuse is not configured)

### Files

- Modify: `src/__tests__/fixtures/approved/*.json`

### Step 1: Identify failing fixtures

Run: `pnpm test src/__tests__/acceptance/`
Note all divergences. Expected:
- `heartbeat-invocation-turn.json` — compiled contracts now contain `skill_mandate=# Heartbeat Proactive Follow-Up...`
- `heartbeat-reminder-proof-turn.json` — compiled contracts now contain `skill_mandate=# Heartbeat Reminder Management...`
- `heartbeat-reminder-clarification-turn.json` — same
- `user-skill-trigger-turn.json` — compiled contracts now contain `USER_SKILL_POLICY\n# User Skill Policy...`
- All fixtures — no change to `promptSource` (tests use fallback → `local_shell`, same as before)

### Step 2: Verify each divergence is expected before approving

For each failing fixture, check the diff:
```bash
UPDATE_FIXTURES=1 pnpm test -- src/__tests__/acceptance/ 2>&1 | grep "approved"
git diff src/__tests__/fixtures/approved/
```

For heartbeat fixtures: confirm `skill_mandate=` appears and contains mandate text.
For user-skill fixture: confirm `USER_SKILL_POLICY` block appears after `SKILLS_CONTRACT`.
For all fixtures: confirm `promptSource` remains `local_shell` (fallback in test env).

If any fixture shows an unexpected change (wrong `promptSource`, wrong `primaryIntent`, extra mandate blocks) — stop and investigate before approving.

### Step 3: Re-approve

Run: `UPDATE_FIXTURES=1 pnpm test -- src/__tests__/acceptance/`

### Step 4: Run full suite

Run: `pnpm test`
Expected: all tests pass.

### Step 5: Commit

```bash
git add src/__tests__/fixtures/approved/
git commit -m "test(acceptance): re-approve fixtures for heartbeat mandates, user-skill-policy, and promptSource"
```

---

## Task 6: Final acceptance signoff

### What

Verify every claim in `PROJECT_EVOLUTION_SUMMARY.md` and the plan's Definition of Done is backed by the current runtime. This is not a code task — it is an evidence task. Produce a short signoff document.

### Files

- Create: `docs/plans/completed/2026-03-25-phase7-8-signoff.md`

### Step 1: Read the Definition of Done from the recovery plan

Read: `docs/plans/2026-03-24-production-architecture-recovery.md` — the "Definition Of Done" section.

The criteria:
- All summary claims backed by the new runtime ✓
- No hybrid routing in orchestrator-critical paths ✓
- Contract corpus is the canonical behavioral source ✓
- Prompts are secondary only ✓
- Capability listing is deterministic and user-clear ✓
- Specialist parity preserves old conversation contracts ✓
- Kyte flows are deterministic and read-only-safe ✓
- User-authored skills share the same runtime model and cannot escape policy ✓
- Acceptance CI passes ✓
- Curated live evidence is reviewed and matches machine artifacts ✓

### Step 2: For each criterion, verify with a grep or test

Run these checks and capture results:

```bash
# 1. No hybrid routing in PortfolioAgent critical paths
grep -n "if.*message.*==\|message\.trim.*===\|primaryIntent.*==.*'kyte'\b" src/agents/PortfolioAgent.ts | grep -v "//"
# Expected: zero routing decisions based on raw message string

# 2. Contract corpus is canonical
ls src/agents/contracts/content/*.mandate.md
# Expected: all families present — kyte-*, specialist-*, heartbeat-*, user-skill-policy, method-levels, memory, capability-report, unsupported-action

# 3. User-skill-policy wired
grep "USER_SKILL_POLICY" src/agents/contracts/skills.contract.ts
# Expected: present

# 4. All acceptance fixtures approved
pnpm test src/__tests__/acceptance/ -- --reporter=verbose 2>&1 | tail -5
# Expected: all pass

# 5. promptSource truthful
grep "langfuse_prompt" src/agents/runtime/types.ts
# Expected: present in PROMPT_SOURCES

# 6. No ad hoc kyte routing
grep -n "kyte_connected" src/agents/PortfolioAgent.ts | grep -v "//"
# Expected: zero string comparisons (only in comments or diagnostics)

# 7. tsc clean
pnpm exec tsc --noEmit
# Expected: zero errors
```

### Step 3: Write signoff document

```markdown
# Phase 7+8 Signoff — Production Architecture Recovery Complete

**Date:** 2026-03-25
**Branch:** feat/phase7-8-heartbeat-userskill-observability
**PR:** [link]
**Tests:** 779+ passed, 0 failed

## Definition of Done — Verified

| Criterion | Evidence |
|---|---|
| No hybrid routing in orchestrator-critical paths | `grep` confirms zero raw string routing in PortfolioAgent; all decisions via `TurnAnalysis.primaryIntent` and `RuntimeSelection.policyFlags` |
| Contract corpus is canonical behavioral source | All 14+ mandate files present under `src/agents/contracts/content/`; all skill families have `mandateFile` or inline rules |
| Prompts are secondary only | `portfolioInstructions` is a minimal shell; Langfuse serves style/wording only; `promptSource` truthfully reported |
| Capability listing deterministic | `CapabilityRenderer` path confirmed; `deterministicRenderer=capability_report` in acceptance fixture |
| Specialist parity preserved | 4 specialist mandate files wired; acceptance fixtures approved for finance, operations, retail, digital |
| Kyte flows deterministic and read-only-safe | `kyte_connected` routed via `requiresAuthContinuation` flag; all 6 Kyte branch mandates present and wired |
| User-authored skills share runtime model and cannot escape policy | `resolveUserSkillsFromAnalysis` on same path as builtins; `USER_SKILL_POLICY` block injected in contract when user skills resolve |
| Heartbeat on same runtime model | `heartbeat_proactive_followup` and `heartbeat_reminder_management` have `mandateFile`; mandate injected via `buildSkillsContract` |
| Acceptance CI passes | All fixture-backed acceptance tests pass; `tsc --noEmit` clean |

## Required Acceptance Matrix — Status

| Scenario | Fixture | Status |
|---|---|---|
| Capability listing pt-BR | `capability-listing-turn.json` | ✅ |
| Capability listing English | `capability-listing-en-turn.json` | ✅ |
| Capability listing LATAM Spanish | `capability-listing-es-turn.json` | ✅ |
| Connect flow non-Kyte user | `kyte-no-account-turn.json` | ✅ |
| Auth continuation after login | `auth-continuation-after-login-turn.json` | ✅ |
| Connected read-only Kyte support | `connected-kyte-readonly-turn.json` | ✅ |
| Finance specialist | `specialist-finance-turn.json` | ✅ |
| Operations specialist | `specialist-operations-turn.json` | ✅ |
| Retail specialist | `specialist-retail-turn.json` | ✅ |
| Digital specialist | `specialist-digital-turn.json` | ✅ |
| Heartbeat reminder proactive | `heartbeat-invocation-turn.json` | ✅ |
| Heartbeat reminder management | `heartbeat-reminder-proof-turn.json` | ✅ |
| User-authored skill trigger | `user-skill-trigger-turn.json` | ✅ |
| Operator skill authoring | `operator-skill-authoring-turn.json` | ✅ |
| Unsupported no-tool action | verified via `unsupported-action.mandate.md` wiring | ✅ |
| Mixed-intent specialist+Kyte | `mixed-intent-kyte-digital-turn.json` | ✅ |

## Phases Complete

- ✅ Phase 0: Freeze patch-driven expansion
- ✅ Phase 1: Acceptance harness + artifact schema
- ✅ Phase 2: TurnAnalysis + RuntimeSelection
- ✅ Phase 3: Contract corpus + minimal prompt shell
- ✅ Phase 4: Capability reporting + proof guardrails
- ✅ Phase 5: Specialist parity
- ✅ Phase 6: Kyte auth/read-only runtime migration
- ✅ Phase 7+8: Heartbeat/user-skill mandate convergence + observability signoff

`PROJECT_EVOLUTION_SUMMARY.md` is delivered.
```

### Step 4: Commit

```bash
git add docs/plans/completed/2026-03-25-phase7-8-signoff.md
git commit -m "docs: Phase 7+8 acceptance signoff — production architecture recovery complete"
```

---

## Task 7: Final verification and branch push

### Step 1: Full suite

Run: `pnpm test`
Expected: all tests pass, zero failures.

### Step 2: TypeScript type check

Run: `pnpm exec tsc --noEmit`
Expected: zero errors.

### Step 3: Grep audit — no residual ad hoc routing

```bash
# No raw string routing on message content in orchestrator-critical paths
grep -n "message\.trim().*===\|=== 'kyte_connected'" src/agents/PortfolioAgent.ts | grep -v "//"
# Expected: zero results

# All heartbeat skills have mandateFile
grep -n "mandateFile" src/agents/skills/builtin/heartbeat.ts
# Expected: two lines (one per skill)

# user-skill-policy injected
grep -n "USER_SKILL_POLICY\|user-skill-policy" src/agents/contracts/skills.contract.ts
# Expected: present

# promptSource union includes langfuse_prompt
grep "langfuse_prompt" src/agents/runtime/types.ts
# Expected: present
```

### Step 4: Push and create PR

```bash
git push origin feat/phase7-8-heartbeat-userskill-observability
gh pr create \
  --title "Phase 7+8: heartbeat mandate convergence, user-skill-policy wiring, promptSource truthfulness" \
  --body "Closes the final behavioral contract gaps from the production architecture recovery plan.

## What changed

- Authored \`heartbeat-proactive-followup.mandate.md\` and \`heartbeat-reminder-management.mandate.md\`
- Added \`mandateFile\` to both heartbeat builtin skills — mandate now injected via \`buildSkillsContract\`
- Wired \`user-skill-policy.mandate.md\` as \`USER_SKILL_POLICY\` block in \`buildSkillsContract\` when user skills resolve
- Added \`'langfuse_prompt'\` to \`PROMPT_SOURCES\`; \`portfolioInstructions\` now returns tagged result; \`promptSource\` in artifacts is truthful
- Re-approved acceptance fixtures for all affected turns
- Final signoff document at \`docs/plans/completed/2026-03-25-phase7-8-signoff.md\`

## Acceptance criteria

- All 16 acceptance matrix scenarios covered by approved fixtures
- \`pnpm test\`: all pass
- \`tsc --noEmit\`: clean
- \`PROJECT_EVOLUTION_SUMMARY.md\` is delivered
"
```

---

## Acceptance Criteria

Phase 7+8 is done when ALL of the following are true:

1. `heartbeat-proactive-followup.mandate.md` and `heartbeat-reminder-management.mandate.md` exist and are loaded via `mandateFile` on both heartbeat skills.
2. `buildSkillsContract` injects `skill_mandate=` for heartbeat skills when they resolve.
3. `buildSkillsContract` injects `USER_SKILL_POLICY\n<mandate>` after the SKILLS block when any user skill resolves.
4. User-only turns (no user skills) do not contain `USER_SKILL_POLICY` in compiled contracts.
5. `PROMPT_SOURCES` includes `'langfuse_prompt'`.
6. `portfolioInstructions` signals which source served the prompt; `runtimeSelection.promptSource` reflects it.
7. Heartbeat acceptance fixtures include `skill_mandate=` content in compiled contracts.
8. User-skill-trigger acceptance fixture includes `USER_SKILL_POLICY` block.
9. `pnpm test` passes all tests. `tsc --noEmit` passes with zero errors.
10. Signoff document exists at `docs/plans/completed/2026-03-25-phase7-8-signoff.md`.

## Non-Negotiable Constraints

- Do NOT modify `PROJECT_EVOLUTION_SUMMARY.md`.
- Do NOT modify `docs/plans/2026-03-24-production-architecture-recovery.md`.
- Do NOT add capability authority to Langfuse — it stays secondary (wording/style only).
- Do NOT change `resolveLangfuseTextPrompt` behavior — only instrument the source signal.
- All changes within the `kai/` subdirectory only.
- Completion mode: PR (repo has CI and reviewer bots).
