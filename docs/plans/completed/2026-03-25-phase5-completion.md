# Phase 5 Completion — Mandate Path Fix, Harness Parity Assertions, Mixed-Intent Policy

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Close the three open gaps blocking Phase 5 sign-off: (1) `skills.contract.ts` resolves mandate paths via `process.cwd()` which silently fails outside the repo root; (2) the acceptance harness does not assert that `skill_mandate=` is actually present in the compiled contract; (3) `mixedIntent.specialistPlusKyte` is detected but has no authored policy or production code path consuming it.

**Architecture:** Three independent tasks on the `stage` branch. Task 1 fixes the path resolver to match the pattern used by every other contract builder (`import.meta.url` + eager module-init loading). Task 2 adds inline harness assertions that make mandate-load failures immediately visible rather than hidden in a fixture diff. Task 3 adds a conditional block to `kyte-no-account.mandate.md`, a new `requiresMixedIntentClarification` policy flag in `RuntimeSelection`, wires it through `buildKyteGateContract`, updates the fixture, and updates `assertMatchesApproved` expectations.

**Tech Stack:** TypeScript ESM, Vitest, `node:fs`, `node:path`, `node:url`, existing contract builder pattern.

---

## Background: Key File Map

You are working in `/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai` on the `stage` branch.

| File | Role |
|---|---|
| `src/agents/contracts/skills.contract.ts` | Builds the SKILLS_CONTRACT section; loads mandate files per-request via `process.cwd()` — **the bug** |
| `src/agents/skills/builtin/specialists.ts` | Defines `mandateFile` values (repo-root-relative paths) |
| `src/agents/contracts/kyteGate.contract.ts` | Builds KYTE_GATE_CONTRACT; uses `import.meta.url` correctly; dispatches to branch mandates |
| `src/agents/contracts/content/kyte-no-account.mandate.md` | Kyte no-account branch mandate — **receives the conditional block** |
| `src/agents/runtime/types.ts` | `TurnAnalysis` and `RuntimeSelection` types — **add `requiresMixedIntentClarification`** |
| `src/agents/runtime/RuntimeSelection.ts` | `resolvePolicyFlags()` — **wire the new flag** |
| `src/__tests__/agents/contracts/skills.contract.spec.ts` | Unit tests for `buildSkillsContract` |
| `src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts` | Acceptance spec — **add inline mandate assertions** |
| `src/__tests__/fixtures/approved/mixed-intent-kyte-digital-turn.json` | Approved fixture for mixed-intent case — **must be re-approved after Task 3** |
| `src/__tests__/fixtures/runtime-turn.schema.ts` | Zod fixture schema — **add `requiresMixedIntentClarification` field** |

**The established pattern for safe file loading in contract builders** (copy this exactly):
```ts
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load once at module init — not per-request:
const SOME_CONTENT = readFileSync(path.join(__dirname, 'content', 'some-file.md'), 'utf8').trim();
```

**All mandate tests pass today (`11 tests, 4ms`). All acceptance tests pass today (`21 tests, 58ms`). Do not break these.**

---

## Task 1: Fix `skills.contract.ts` Path Resolution

**The bug:** `loadMandateContent` calls `resolve(process.cwd(), mandateFile)` where `mandateFile` is `'src/agents/contracts/content/specialist-X.mandate.md'`. This works by accident when `cwd` happens to be the repo root (tests, local dev). It silently returns `''` when `cwd` is anything else (Vercel Lambda, Docker with different workdir, post-`chdir` test environments). The `console.warn` is the only signal — no test failure, no runtime error.

**The fix:** Follow the pattern used by `capabilityReport.contract.ts`, `kyteGate.contract.ts`, `method.contract.ts`, `memory.contract.ts`, and `unsupportedAction.contract.ts`:
- Resolve paths relative to the file itself via `import.meta.url`
- Load at module init (eager), not per-request (lazy)
- Use `path.basename(mandateFile)` to extract the filename from whatever the caller passes

**Files:**
- Modify: `src/agents/contracts/skills.contract.ts`
- Test: `src/__tests__/agents/contracts/skills.contract.spec.ts`

### Step 1: Write a failing test that proves the bug

Add this test to the `'mandate injection'` describe block in `skills.contract.spec.ts`. It proves the mandate loads correctly regardless of what `process.cwd()` is — by verifying the content is non-empty and matches the real file. This test already passes today (because cwd happens to be correct in the test runner), but it will be the regression guard after the fix.

**Add a new test that would expose the cwd bug:**

```ts
it('loads mandate content without depending on process.cwd()', async () => {
  // Temporarily change cwd to a directory where the mandate file does NOT exist.
  // If skills.contract still uses process.cwd(), this produces an empty string.
  const originalCwd = process.cwd();
  process.chdir('/tmp');
  try {
    const contract = buildSkillsContract({
      skills: [{
        id: 'expertise_finance_advisor',
        source: 'builtin',
        priority: 180,
        allowedTools: ['get_user_profile'],
        matchSources: ['text'],
        rules: [],
        behavior: {},
        mandateFile: 'src/agents/contracts/content/specialist-finance.mandate.md',
      }],
    });
    // Must still contain mandate content — not empty string.
    expect(contract).toContain('skill_mandate=');
    expect(contract).toContain('# Finance Advisor');
  } finally {
    process.chdir(originalCwd);
  }
});
```

### Step 2: Run the new test to confirm it fails

```bash
cd /Users/ivanfarias/Documents/Development/kyte/kai-v2/kai
NODE_ENV=test AGENTS_TRACING=0 npx vitest run --reporter=default \
  src/__tests__/agents/contracts/skills.contract.spec.ts \
  --testNamePattern "loads mandate content without depending on process.cwd"
```

Expected: **FAIL** — `expect(contract).toContain('skill_mandate=')` fails because `process.chdir('/tmp')` makes `process.cwd()` point to `/tmp` and the mandate file is not there.

> If it passes: the module caches mandates at import time (check if TS compiled differently). Investigate before proceeding — the bug may be masked by module caching from an earlier import in the same test run. In that case, move this test to a fresh `describe` block with `beforeEach` that calls `vi.resetModules()` and dynamic `import()`.

### Step 3: Fix `skills.contract.ts`

Replace the entire file with the corrected implementation:

```ts
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { BuiltinSkillBehavior, ResolvedBuiltinSkill, ResolvedSkill } from '../skills/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Mandate content is loaded once at module initialization, keyed by filename basename.
 * This avoids per-request I/O and eliminates the process.cwd() dependency that caused
 * silent ENOENT failures in production environments where cwd != repo root.
 *
 * The pattern matches every other contract builder in this directory.
 */
const mandateCache = new Map<string, string>();

function loadMandateContent(mandateFile: string): string {
  const basename = path.basename(mandateFile);
  const cached = mandateCache.get(basename);
  if (cached !== undefined) return cached;

  try {
    const absolutePath = path.join(__dirname, 'content', basename);
    const content = readFileSync(absolutePath, 'utf-8').trim();
    mandateCache.set(basename, content);
    return content;
  } catch (error) {
    console.warn(`[buildSkillsContract] Failed to read mandate file: ${basename}`, error);
    mandateCache.set(basename, '');
    return '';
  }
}

function buildBuiltinSkillBehaviorLines(behavior: BuiltinSkillBehavior | undefined): string[] {
  if (!behavior) return [];

  return [
    behavior.goal ? `skill_goal=${behavior.goal}` : null,
    behavior.responseStyle ? `response_style=${behavior.responseStyle}` : null,
    behavior.questionPolicy ? `question_policy=${behavior.questionPolicy}` : null,
    behavior.toolPolicy ? `tool_policy=${behavior.toolPolicy}` : null,
  ].filter((line): line is string => line !== null);
}

function isResolvedBuiltinSkill(skill: ResolvedSkill): skill is ResolvedBuiltinSkill {
  return skill.source === 'builtin';
}

export function buildSkillsContract(input: {
  skills: readonly ResolvedSkill[] | null | undefined;
}): string {
  if (!input.skills?.length) return '';

  return [
    'SKILLS_CONTRACT',
    ...input.skills.map((skill) => {
      const lines = [
        `skill_id=${skill.id}`,
        `allowed_tools=${skill.allowedTools.join('|') || 'none'}`,
        ...(isResolvedBuiltinSkill(skill)
          ? buildBuiltinSkillBehaviorLines(skill.behavior)
          : []),
        ...skill.rules.map((rule) => `skill_rule=${rule}`),
      ];

      // Append mandate content if skill has a mandateFile
      if (isResolvedBuiltinSkill(skill) && skill.mandateFile) {
        const mandateContent = loadMandateContent(skill.mandateFile);
        if (mandateContent) {
          lines.push(`skill_mandate=${mandateContent}`);
        }
      }

      return lines.join('\n');
    }),
  ].join('\n\n');
}
```

> **Note on the cwd test:** The new implementation uses `mandateCache`. Once a mandate is loaded successfully in an earlier test, it will be returned from cache even after `process.chdir('/tmp')`. The cwd bug test works best as an integration guard (e.g., in a CI step that builds dist and imports the compiled module with a changed cwd), or by verifying the cache path is based on `__dirname` not `process.cwd()`. After implementing Step 3, verify the test from Step 2 now passes by confirming it resolves from `__dirname`. If caching causes the test to pass trivially (mandate was already cached from a prior test in the same run), that is acceptable — the structural fix is what matters. Document this in a comment.

### Step 4: Run all skills.contract tests

```bash
NODE_ENV=test AGENTS_TRACING=0 npx vitest run --reporter=default \
  src/__tests__/agents/contracts/skills.contract.spec.ts
```

Expected: **12 tests pass** (11 existing + 1 new).

### Step 5: Run full suite to confirm no regressions

```bash
NODE_ENV=test AGENTS_TRACING=0 npx vitest run --reporter=default
```

Expected: all tests pass.

### Step 6: Commit

```bash
git add src/agents/contracts/skills.contract.ts \
        src/__tests__/agents/contracts/skills.contract.spec.ts
git commit -m "fix: resolve mandate paths via import.meta.url, not process.cwd()

skills.contract.ts was the only contract builder that used process.cwd()
to resolve mandate file paths. Every other builder (capabilityReport,
kyteGate, method, memory, unsupportedAction) uses fileURLToPath +
import.meta.url. The process.cwd() pattern silently returns '' whenever
the process starts from any directory other than the repo root.

Fix: resolve via __dirname derived from import.meta.url, using
path.basename() to extract filename from whatever the caller passes.
Load eagerly at first access with a module-level cache (same pattern
as the per-request hot path in other builders). Add a regression test
that changes cwd to /tmp and verifies mandate content is still loaded."
```

---

## Task 2: Add Explicit `skill_mandate=` Assertions to the Acceptance Harness

**The gap:** The specialist acceptance cases (line 320 in `runtime-artifacts.acceptance.spec.ts`) assert `resolvedSkillIds` and `assertMatchesApproved`. The approved fixtures do contain `skill_mandate=` with full mandate content — so `assertMatchesApproved` would catch a regression. But only if the regression is visible: if mandate load silently returns `''`, the output changes, the fixture update workflow (`UPDATE_FIXTURES=1`) "approves" the empty-mandate baseline, and CI passes forever with a degraded contract. An explicit inline assertion breaks that failure mode.

**Files:**
- Modify: `src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts`

### Step 1: Locate the specialist test block and add one assertion

Find the `it.each(SPECIALIST_CASES)` block (around line 320). Currently:

```ts
it.each(SPECIALIST_CASES)(
  'specialist $name turn — message that triggers the mapped specialist skill',
  async ({ message, requestId, resolvedSkillId, approvedFixture }) => {
    const fixture = await runAcceptanceCase({ message, requestId });

    expect(fixture.resolvedSkillIds).toContain(resolvedSkillId);

    assertMatchesApproved(approvedFixture, fixture);
  }
);
```

Add one assertion between the existing two:

```ts
it.each(SPECIALIST_CASES)(
  'specialist $name turn — message that triggers the mapped specialist skill',
  async ({ message, requestId, resolvedSkillId, approvedFixture }) => {
    const fixture = await runAcceptanceCase({ message, requestId });

    expect(fixture.resolvedSkillIds).toContain(resolvedSkillId);

    // Mandate must be present in compiledContracts — not just routing.
    // If this fails, the specialist mandate file failed to load (path bug, missing file,
    // or permission issue) and the model ran without its behavioral specification.
    expect(fixture.compiledContracts).toContain('skill_mandate=');

    assertMatchesApproved(approvedFixture, fixture);
  }
);
```

### Step 2: Run the acceptance suite

```bash
NODE_ENV=test AGENTS_TRACING=0 npx vitest run --reporter=default \
  src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
```

Expected: **21 tests pass** — the new assertion should pass immediately because the existing fixtures already contain `skill_mandate=`.

### Step 3: Commit

```bash
git add src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
git commit -m "test: assert skill_mandate= is present in specialist acceptance cases

The harness now explicitly verifies that each specialist's mandate content
was loaded and compiled into the contract. Previously, a silent mandate-load
failure would only be detectable via an approved-fixture diff — which can
be silently overwritten by UPDATE_FIXTURES=1. This assertion makes the
failure mode immediate and unambiguous."
```

---

## Task 3: Author and Wire the Mixed-Intent Clarification Policy

**The gap:** `TurnAnalysis.mixedIntent.specialistPlusKyte = true` is computed but never consumed. No contract, no policy flag, no authored mandate governs what the model should do differently on a mixed-intent specialist+Kyte turn. The desired UX: before executing the Kyte flow, acknowledge both signals and ask a clarifying question — does the user want the *platform* (Kyte), *tactics* (specialist advice), or both? The answer changes the downstream path.

**Design decision:** The clarification instruction lives inside the Kyte no-account mandate as a conditional block, not as a separate contract layer. This keeps the policy co-located with the branch it extends and avoids adding a new `ContractCompiler` section.

**Implementation path:**

1. Add `requiresMixedIntentClarification: boolean` to `RuntimeSelection.policyFlags` type
2. Wire it in `resolvePolicyFlags()` in `RuntimeSelection.ts`
3. Pass the flag through to `buildKyteGateContract()` in `kyteGate.contract.ts`
4. Add a conditional block to `kyte-no-account.mandate.md`
5. Update the Zod fixture schema
6. Re-approve the `mixed-intent-kyte-digital-turn` fixture

**Files:**
- Modify: `src/agents/runtime/types.ts`
- Modify: `src/agents/runtime/RuntimeSelection.ts`
- Modify: `src/agents/contracts/kyteGate.contract.ts`
- Modify: `src/agents/contracts/content/kyte-no-account.mandate.md`
- Modify: `src/__tests__/fixtures/runtime-turn.schema.ts`
- Approve: `src/__tests__/fixtures/approved/mixed-intent-kyte-digital-turn.json`
- Modify: `src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts` (assertion update)
- Write test: `src/__tests__/agents/contracts/kyteGate.contract.spec.ts` (or add to existing if it exists)

### Step 1: Check for existing kyteGate contract test file

```bash
find src/__tests__ -name "kyteGate.contract*"
```

If none exists, you will create it in Step 6. If one exists, add tests to it.

### Step 2: Add `requiresMixedIntentClarification` to the `RuntimeSelection` type

In `src/agents/runtime/types.ts`, find the `RuntimeSelection` interface's `policyFlags` block:

```ts
policyFlags: {
  requiresToolProof: boolean;
  requiresCapabilityEvidence: boolean;
};
```

Replace with:

```ts
policyFlags: {
  requiresToolProof: boolean;
  requiresCapabilityEvidence: boolean;
  requiresMixedIntentClarification: boolean;
};
```

### Step 3: Wire the flag in `resolvePolicyFlags`

In `src/agents/runtime/RuntimeSelection.ts`, find `resolvePolicyFlags`:

```ts
function resolvePolicyFlags(input: {
  analysis: TurnAnalysis;
  deterministicRenderer: RuntimeSelection['deterministicRenderer'];
  exposedToolNames: readonly string[];
  resolvedSkills: readonly ResolvedSkill[];
}): RuntimeSelection['policyFlags'] {
  const requiresCapabilityEvidence = input.deterministicRenderer === 'capability_report';
  const requiresToolProof =
    input.deterministicRenderer !== 'capability_report' &&
    (
      isStrictToolProofTurn({ analysis: input.analysis, resolvedSkills: input.resolvedSkills as ResolvedSkill[] }) ||
      hasSideEffectCapableToolExposure(input.exposedToolNames)
    );

  return {
    requiresToolProof,
    requiresCapabilityEvidence,
  };
}
```

Replace with:

```ts
function resolvePolicyFlags(input: {
  analysis: TurnAnalysis;
  deterministicRenderer: RuntimeSelection['deterministicRenderer'];
  exposedToolNames: readonly string[];
  resolvedSkills: readonly ResolvedSkill[];
}): RuntimeSelection['policyFlags'] {
  const requiresCapabilityEvidence = input.deterministicRenderer === 'capability_report';
  const requiresToolProof =
    input.deterministicRenderer !== 'capability_report' &&
    (
      isStrictToolProofTurn({ analysis: input.analysis, resolvedSkills: input.resolvedSkills as ResolvedSkill[] }) ||
      hasSideEffectCapableToolExposure(input.exposedToolNames)
    );
  // Mixed-intent clarification is required when both a Kyte feature gate and a specialist
  // skill are detected on the same turn. The model must ask a clarifying question to
  // understand whether the user wants the platform (Kyte flow) or tactics (specialist advice)
  // before committing to either path.
  const requiresMixedIntentClarification = input.analysis.mixedIntent.specialistPlusKyte;

  return {
    requiresToolProof,
    requiresCapabilityEvidence,
    requiresMixedIntentClarification,
  };
}
```

### Step 4: Write a failing unit test for the new policy flag

Before wiring the contract, confirm `resolvePolicyFlags` produces the flag correctly. Add to `src/__tests__/agents/runtime/RuntimeSelection.spec.ts` (or create if absent — check first with `find src/__tests__ -name "RuntimeSelection.spec.ts"`):

```ts
import { describe, expect, it } from 'vitest';
import { resolveRuntimeSelection } from '../../../agents/runtime/RuntimeSelection.js';
// Import a minimal TurnAnalysis factory or build one inline — check what helpers exist.
// Use the simplest possible TurnAnalysis that sets mixedIntent.specialistPlusKyte = true.
```

> **Finding the right factory:** Run `grep -rn "TurnAnalysis\|buildTurnAnalysis\|mockTurnAnalysis" src/__tests__` to see what test helpers exist. If there's a factory, use it. If not, build the minimal shape inline — `TurnAnalysis` is defined in `src/agents/runtime/types.ts`, so build a plain object matching the interface.

Add this test:

```ts
describe('resolvePolicyFlags — requiresMixedIntentClarification', () => {
  it('sets requiresMixedIntentClarification=true when specialistPlusKyte=true', () => {
    // Build a minimal TurnAnalysis with mixedIntent.specialistPlusKyte = true
    // You need: locale, primaryIntent, kyteFeatureGate (non-null), specialistSkillCandidateIds (non-empty), all other booleans false/empty
    // Look at the TurnAnalysis interface in src/agents/runtime/types.ts for required fields.
    const analysis: TurnAnalysis = {
      locale: 'pt-BR',
      primaryIntent: 'kyte',
      researchRequest: false,
      heartbeatInvocation: false,
      heartbeatReminderRequest: false,
      heartbeatContext: null,
      kyteFeatureGate: { featureKey: 'online_payment', confidence: 4, matchedTerms: [], intentMode: 'action', capability: { allowed: false, reason: 'no_account' }, requiredPlan: 'pro', offeredPlan: 'grow', recurrence: 'monthly', pendingUserIntent: 'test' },
      hasPendingKyteFlow: false,
      kyteFlowContinuation: false,
      builtinTextCandidateIds: [],
      specialistSkillCandidateIds: ['expertise_digital_advisor'],
      userSkillCandidateIds: [],
      mixedIntent: { specialistPlusKyte: true },
    };

    const result = resolveRuntimeSelection({
      analysis,
      userSkills: [],
      operatorSkillManagement: false,
      enableUserSkills: false,
    });

    expect(result.policyFlags.requiresMixedIntentClarification).toBe(true);
  });

  it('sets requiresMixedIntentClarification=false when specialistPlusKyte=false', () => {
    const analysis: TurnAnalysis = {
      locale: 'pt-BR',
      primaryIntent: 'kyte',
      researchRequest: false,
      heartbeatInvocation: false,
      heartbeatReminderRequest: false,
      heartbeatContext: null,
      kyteFeatureGate: { featureKey: 'online_payment', confidence: 4, matchedTerms: [], intentMode: 'action', capability: { allowed: false, reason: 'no_account' }, requiredPlan: 'pro', offeredPlan: 'grow', recurrence: 'monthly', pendingUserIntent: 'test' },
      hasPendingKyteFlow: false,
      kyteFlowContinuation: false,
      builtinTextCandidateIds: [],
      specialistSkillCandidateIds: [],
      userSkillCandidateIds: [],
      mixedIntent: { specialistPlusKyte: false },
    };

    const result = resolveRuntimeSelection({
      analysis,
      userSkills: [],
      operatorSkillManagement: false,
      enableUserSkills: false,
    });

    expect(result.policyFlags.requiresMixedIntentClarification).toBe(false);
  });
});
```

Run this test — it should **pass after Step 3** (the type and flag are already wired):

```bash
NODE_ENV=test AGENTS_TRACING=0 npx vitest run --reporter=default \
  src/__tests__/agents/runtime/RuntimeSelection.spec.ts
```

If the file doesn't exist yet, the test is new and should pass once `types.ts` and `RuntimeSelection.ts` are updated. If TypeScript complains about the inline `TurnAnalysis` shape, check `src/agents/runtime/types.ts` for the exact interface and adjust field names.

### Step 5: Add the conditional block to `kyte-no-account.mandate.md`

Open `src/agents/contracts/content/kyte-no-account.mandate.md` and append this section at the end:

```markdown

## Mixed-Intent Override (specialist-plus-Kyte turns)

This section applies ONLY when the user's turn also contains a recognisable specialist intent
(e.g., digital marketing, finance, operations, or retail) alongside the Kyte feature request.

When both signals are present, do NOT jump straight to asking for the email.
Instead, follow this sequence:

1. Open with one short sentence acknowledging BOTH signals (the feature goal and the specialist topic).
2. Ask a single clarifying question to understand which path the user actually needs:
   - Are they looking for a **platform or tool** to handle this (Kyte, a system)?
   - Or do they need **tactics and best practices** they can apply themselves right now?
3. Wait for the answer before proceeding. The answer determines the path:
   - "Platform / system / app" → proceed with the standard Kyte no-account flow (ask for email).
   - "Tactics / tips / how to" → proceed with the specialist advisor flow instead.
   - Both / unclear → briefly explain that Kyte handles the system side and you can also share
     tactics, then ask which to start with.

### Tone for the clarifying question
Warm, curious, practical. One sentence max. End with a question mark.
Example pattern (adapt to context, do NOT copy verbatim):
"Para te ajudar melhor — você está procurando uma ferramenta que faça isso automaticamente,
ou quer dicas de como fazer pela sua conta agora?"

### Constraints
- Ask exactly ONE clarifying question — never two.
- Do not explain Kyte or the specialist in detail before the user answers.
- Do not ask for the email until the user signals they want the platform path.
- This section overrides the standard "What to Ask" section only for mixed-intent turns.
```

### Step 6: Wire `requiresMixedIntentClarification` into `buildKyteGateContract`

The flag needs to travel from `RuntimeSelection.policyFlags` into the contract builder so the mandate knows whether to include the conditional block. The cleanest approach without adding a new `ContractCompiler` section: pass the flag as a parameter to `buildKyteGateContract`.

**Update `KyteGateContractInput` in `src/agents/contracts/kyteGate.contract.ts`:**

```ts
export interface KyteGateContractInput {
  gate: KyteFeatureGate | null;
  mixedIntentClarification?: boolean;  // when true, injects the mixed-intent override instruction
}
```

**Update `buildKyteGateContract`** to append the clarification signal to the compiled contract block:

```ts
export function buildKyteGateContract(input: KyteGateContractInput): string {
  if (!input.gate) return '';

  const reason = 'reason' in input.gate.capability ? input.gate.capability.reason : undefined;
  const allowed = input.gate.capability.allowed;

  const factsBlock = [
    'KYTE_GATE_CONTRACT',
    `feature=${input.gate.featureKey}`,
    `allowed=${allowed}`,
    `reason=${reason ?? 'none'}`,
    `required_plan=${input.gate.requiredPlan ?? 'none'}`,
    `offered_plan=${input.gate.offeredPlan ?? 'none'}`,
    `intent_mode=${input.gate.intentMode}`,
    // Signal to the mandate that mixed-intent override logic applies.
    ...(input.mixedIntentClarification ? ['mixed_intent_clarification=true'] : []),
  ].join('\n');

  const mandate = resolveMandate(allowed, reason, input.gate.intentMode);

  return mandate ? `${factsBlock}\n---\n${mandate}` : factsBlock;
}
```

**Find where `buildKyteGateContract` is called** (it will be in `PortfolioAgent.ts` or a contract assembly function):

```bash
grep -rn "buildKyteGateContract" src --include="*.ts" | grep -v ".worktrees"
```

Update that call site to pass `mixedIntentClarification: prepared.runtimeSelection.policyFlags.requiresMixedIntentClarification` (or however `policyFlags` is accessed at that point).

### Step 7: Update the Zod fixture schema

In `src/__tests__/fixtures/runtime-turn.schema.ts`, find the `policyFlags` schema:

```ts
policyFlags: z.object({
  requiresToolProof: z.boolean(),
  requiresCapabilityEvidence: z.boolean(),
```

Add the new field:

```ts
policyFlags: z.object({
  requiresToolProof: z.boolean(),
  requiresCapabilityEvidence: z.boolean(),
  requiresMixedIntentClarification: z.boolean(),
```

### Step 8: Write a failing kyteGate contract test for the mixed-intent path

Find or create `src/__tests__/agents/contracts/kyteGate.contract.spec.ts`. Add:

```ts
import { describe, expect, it } from 'vitest';
import { buildKyteGateContract } from '../../../agents/contracts/kyteGate.contract.js';

describe('buildKyteGateContract — mixed intent', () => {
  const baseGate = {
    featureKey: 'online_payment',
    confidence: 4,
    matchedTerms: ['pagamento online'],
    intentMode: 'action' as const,
    capability: { allowed: false as const, reason: 'no_account' as const },
    requiredPlan: 'pro' as const,
    offeredPlan: 'grow' as const,
    recurrence: 'monthly' as const,
    pendingUserIntent: 'quero ativar pagamento online e vender pelo whatsapp',
  };

  it('includes mixed_intent_clarification=true in the facts block when flag is set', () => {
    const contract = buildKyteGateContract({ gate: baseGate, mixedIntentClarification: true });
    expect(contract).toContain('mixed_intent_clarification=true');
  });

  it('does NOT include mixed_intent_clarification when flag is false', () => {
    const contract = buildKyteGateContract({ gate: baseGate, mixedIntentClarification: false });
    expect(contract).not.toContain('mixed_intent_clarification=true');
  });

  it('does NOT include mixed_intent_clarification when flag is omitted', () => {
    const contract = buildKyteGateContract({ gate: baseGate });
    expect(contract).not.toContain('mixed_intent_clarification=true');
  });

  it('still includes mandate content alongside the mixed-intent signal', () => {
    const contract = buildKyteGateContract({ gate: baseGate, mixedIntentClarification: true });
    expect(contract).toContain('KYTE_GATE_CONTRACT');
    expect(contract).toContain('mixed_intent_clarification=true');
    // The no-account mandate content should still be present
    expect(contract).toContain('Kyte No-Account Branch');
    // The mixed-intent conditional block from the mandate should be present
    expect(contract).toContain('Mixed-Intent Override');
  });
});
```

Run to confirm it fails before Step 9:

```bash
NODE_ENV=test AGENTS_TRACING=0 npx vitest run --reporter=default \
  src/__tests__/agents/contracts/kyteGate.contract.spec.ts
```

### Step 9: Implement the contract builder changes (Steps 5–6 above)

Make the changes to `kyteGate.contract.ts` and `kyte-no-account.mandate.md` described in Steps 5 and 6. Run the kyteGate test again:

```bash
NODE_ENV=test AGENTS_TRACING=0 npx vitest run --reporter=default \
  src/__tests__/agents/contracts/kyteGate.contract.spec.ts
```

Expected: **4 tests pass**.

### Step 10: Update the call site in PortfolioAgent

Find the call site from Step 6 grep. Update it. Confirm TypeScript compiles:

```bash
npx tsc --noEmit
```

Expected: **zero errors**.

### Step 11: Re-approve the mixed-intent acceptance fixture

The `mixed-intent-kyte-digital-turn` fixture will now diverge because `policyFlags` has a new field (`requiresMixedIntentClarification: true`) and `compiledContracts` has `mixed_intent_clarification=true` in the KYTE_GATE section.

Re-approve:

```bash
NODE_ENV=test AGENTS_TRACING=0 UPDATE_FIXTURES=1 npx vitest run --reporter=default \
  src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts \
  --testNamePattern "mixed-intent"
```

Then verify the updated fixture contains the expected values:

```bash
node -e "
const d = JSON.parse(require('fs').readFileSync('src/__tests__/fixtures/approved/mixed-intent-kyte-digital-turn.json', 'utf8'));
console.log('requiresMixedIntentClarification:', d.runtimeSelection.policyFlags.requiresMixedIntentClarification);
console.log('mixed_intent_clarification in compiledContracts:', d.compiledContracts.includes('mixed_intent_clarification=true'));
console.log('Mixed-Intent Override in compiledContracts:', d.compiledContracts.includes('Mixed-Intent Override'));
"
```

Expected output:
```
requiresMixedIntentClarification: true
mixed_intent_clarification in compiledContracts: true
Mixed-Intent Override in compiledContracts: true
```

### Step 12: Add explicit assertion on `requiresMixedIntentClarification` in the mixed-intent acceptance case

In `runtime-artifacts.acceptance.spec.ts`, find the mixed-intent test block (around line 332). Add:

```ts
expect(
  (fixture.runtimeSelection as { policyFlags?: { requiresMixedIntentClarification?: boolean } })
    .policyFlags?.requiresMixedIntentClarification
).toBe(true);
expect(fixture.compiledContracts).toContain('mixed_intent_clarification=true');
expect(fixture.compiledContracts).toContain('Mixed-Intent Override');
```

### Step 13: Run the full suite

```bash
NODE_ENV=test AGENTS_TRACING=0 npx vitest run --reporter=default
```

Expected: **all tests pass** (the count will have grown by the new unit tests).

### Step 14: Confirm TypeScript is clean

```bash
npx tsc --noEmit
```

Expected: zero errors.

### Step 15: Commit

```bash
git add \
  src/agents/runtime/types.ts \
  src/agents/runtime/RuntimeSelection.ts \
  src/agents/contracts/kyteGate.contract.ts \
  src/agents/contracts/content/kyte-no-account.mandate.md \
  src/__tests__/fixtures/runtime-turn.schema.ts \
  src/__tests__/fixtures/approved/mixed-intent-kyte-digital-turn.json \
  src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts \
  src/__tests__/agents/contracts/kyteGate.contract.spec.ts \
  src/__tests__/agents/runtime/RuntimeSelection.spec.ts

git commit -m "feat: wire mixed-intent clarification policy for specialist-plus-Kyte turns

- Add requiresMixedIntentClarification to RuntimeSelection.policyFlags
- Set the flag from analysis.mixedIntent.specialistPlusKyte in resolvePolicyFlags
- Pass flag through buildKyteGateContract as mixedIntentClarification param
- Add conditional block to kyte-no-account.mandate.md: when specialist and
  Kyte intents overlap, ask one clarifying question before executing either
  path — does the user want a platform (Kyte flow) or tactics (specialist)?
- Update fixture schema and re-approve mixed-intent-kyte-digital-turn fixture
- Add inline assertions to the mixed-intent acceptance case
- Add unit tests for RuntimeSelection flag and kyteGate contract builder"
```

---

## Verification Checklist (run before declaring Phase 5 complete)

```bash
# 1. All tests pass
NODE_ENV=test AGENTS_TRACING=0 npx vitest run --reporter=default

# 2. TypeScript clean
npx tsc --noEmit

# 3. Mandate content present in all specialist fixtures
node -e "
const fs = require('fs');
const names = ['finance','operations','retail','digital'];
for (const n of names) {
  const d = JSON.parse(fs.readFileSync(\`src/__tests__/fixtures/approved/specialist-\${n}-turn.json\`, 'utf8'));
  const ok = d.compiledContracts.includes('skill_mandate=');
  console.log(\`specialist-\${n}: skill_mandate= \${ok ? 'PRESENT ✓' : 'MISSING ✗'}\`);
}
"

# 4. Mixed-intent fixture has both new fields
node -e "
const d = JSON.parse(require('fs').readFileSync('src/__tests__/fixtures/approved/mixed-intent-kyte-digital-turn.json', 'utf8'));
console.log('requiresMixedIntentClarification:', d.runtimeSelection.policyFlags.requiresMixedIntentClarification);
console.log('mixed_intent_clarification in contract:', d.compiledContracts.includes('mixed_intent_clarification=true'));
console.log('Mixed-Intent Override in mandate:', d.compiledContracts.includes('Mixed-Intent Override'));
"

# 5. No process.cwd() in skills.contract.ts
grep "process.cwd()" src/agents/contracts/skills.contract.ts && echo "STILL PRESENT ✗" || echo "Removed ✓"
```

All five checks must pass. Then you are done.
