# Contract Recovery Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Fix the gap between "tests pass" and "system works" by resolving four independent failure clusters: (1) stateless Kyte bundle resolution dropping tools on Turn 2, (2) no deterministic enforcement preventing side-effect hallucination, (3) no deterministic capability-listing path, and (4) missing multi-turn tests that let all of the above ship green.

**Architecture:** There are four independent failure clusters, not one root cause. RC1 (bundle continuity) accounts for Problems A, B, B2. Problems C (capability listing), D/D2 (side-effect hallucination), and I (conversation quality) are first-class failures unrelated to RC1. All four were invisible to the test suite because tests mock the agent execution entirely and never run multi-turn sequences.

**Tech Stack:** TypeScript, Vitest, OpenAI Agents SDK (`@openai/agents`), Zod, in-memory cache

---

## What Went Wrong (Root Cause Map)

### RC1 — The Critical Disconnect: Bundle Resolution Ignores Flow State

**File:** `src/agents/PortfolioAgent.ts:1067-1073` × `src/tools/portfolio/runtimeBundles.ts:25`

```
Turn 1: "quero ativar pedidos online"
  → resolveKyteFeatureGate(ctx, message) → gate = { featureKey: 'online_catalog_orders', intentMode: 'ambiguous' }
  → agentContext.kyteFeatureGate = gate  ← set
  → pendingUserIntent = null             ← NOT set (intentMode is 'ambiguous', not 'action')
  → kyte bundle = active ✓

Turn 2: "meu email é xxx@gmail.com"
  → resolveKyteFeatureGate(ctx, "meu email é...") → null (no taxonomy hit on email text)
  → agentContext.kyteFeatureGate = null  ← cleared
  → cachedPendingUserIntent IS read from cache (line 728) and set on agentContext ← data EXISTS
  → BUT resolveActivePortfolioToolBundles only passes kyteFeatureGate (null) to resolver
  → pendingUserIntent in agentContext is NEVER consulted by bundle resolver
  → kyte bundle = NOT active ✗
  → connect_kyte_account = NOT available ✗
```

The data to fix this already lives on `agentContext.pendingUserIntent`. It is simply not read.

### RC2 — `pendingUserIntent` Only Stored for 'action' Mode

**File:** `src/agents/kyte/KyteGateResolver.ts:60-62`

```ts
pendingUserIntent:
  intent.intentMode === 'action' && !capability.allowed ? latestUserMessage : undefined,
```

When Turn 1 is `ambiguous` (clarify skill fires), `pendingUserIntent` is never persisted. After the user answers the clarifying question, Turn 2 has no flow state at all. This is the same statelessness problem but for the clarify→continue trajectory.

### RC3 — Tests Mock the Entire Agent Execution

**File:** `src/__tests__/PortfolioAgent.spec.ts:132-134`

```ts
runAgentSpy = vi.spyOn(devTerminal, 'runAgentWithDevTerminalSupport')
  .mockResolvedValue({ finalText: 'mocked agent response', history: [] });
```

Every test mocks `runAgentWithDevTerminalSupport`. This means:
- Tests verify: "does the compiled system message contain fragment X?"
- Tests never verify: "on Turn 2, is `connect_kyte_account` still in the tool list?"
- Tests give a green signal while the live system fails

### RC4 — No Multi-Turn Tests Exist

Every test is a single `agent.processMessage(turn1, ...)` call. The entire Turn 1→Turn 2 regression is only visible in a two-turn sequence. No such test exists anywhere in the suite.

### RC5 — Tests Test the Wrong Layer

`portfolio-runtime-bundles.spec.ts` tests `resolvePortfolioToolBundles()` in isolation with fixed inputs. It never tests the `PortfolioAgent → resolveActivePortfolioToolBundles → resolvePortfolioToolBundles` chain with real cached state across turns.

### RC6 — `z.unknown()` Schema Breaks Strict Function-Calling

**File:** `src/tools/skills/saveSkillDraft.tool.ts:11` and `testSkillDraft.tool.ts:11`

`z.unknown()` emits `{}` (no type key) which fails the LLM's strict tool schema validator. This breaks the Stage 3 skill authoring flow entirely at runtime despite compiling without errors.

---

## What Should Have Been Done Differently

### P1: Define User Journeys First, Not Component Behavior

Development started with "make this component work" tests. It should have started with "make this user journey work" tests:

```
Journey: JTBD Auth Flow
  Turn 1: "quero ativar pedidos online com pdv"
    → assert: kyte bundle active, clarify skill in contract
  Turn 2: "sim, preciso disso"
    → assert: kyte bundle STILL active
  Turn 3: "meu email é xxx@gmail.com"
    → assert: kyte bundle active, connect_kyte_account available
```

### P2: Integration Tests at the Resolver Layer (Not Mocked)

The resolver chain (`KyteGateResolver → agentContext → resolvePortfolioToolBundles`) should have been tested as a whole unit, simulating Turn 1 cache state feeding into Turn 2 bundle resolution:

```ts
// Turn 1 output
const gate1 = resolveKyteFeatureGate(ctx1, "quero ativar pedidos online")
cache.set('pendingIntent:wid', gate1.pendingUserIntent)

// Turn 2 - simulate what PortfolioAgent does
const gate2 = resolveKyteFeatureGate(ctx2, "meu email é xxx@gmail.com") // = null
const cachedIntent = cache.get('pendingIntent:wid') // = "quero ativar pedidos online"

const bundles2 = resolvePortfolioToolBundles({
  kyteFeatureGate: gate2, // null
  pendingUserIntent: cachedIntent, // "quero ativar..."
  latestUserMessage: "meu email é xxx@gmail.com",
})
expect(bundles2).toContain('kyte')  // This test would have caught the bug
```

### P3: Contract = Data Format + Behavior Enforcement

The architecture has descriptive contracts (model instructions) but zero enforcement contracts (code-level guardrails). These are two different things:
- A contract fragment in the system message tells the model what to do
- Code-level enforcement (conditional tool exposure, reply guards) guarantees it

The system relied entirely on the model following instructions. It needed both.

---

## Recovery Plan

### Task 1: Fix Bundle Resolution — Add `pendingUserIntent` to Bundle Decision

This is the single most impactful fix. One function call change, zero new files.

> **Enforcement note:** Task 1 is the *primary* deterministic enforcement mechanism against side-effect hallucination. If the tool isn't in the active bundle, the model physically cannot call it. Task 8's prompt guardrail is the *behavioral backstop* — it handles the model narrating what it "did" when no tool was even called. Both layers are required; neither is sufficient alone. Do not skip Task 8 on the assumption that prompt rules are unnecessary, and do not skip Task 1 on the assumption that prompt rules are enough.

**Files:**
- Modify: `src/tools/portfolio/runtimeBundles.ts`
- Modify: `src/agents/PortfolioAgent.ts:1067-1073`

**Step 1: Add `hasPendingKyteFlow` to the bundle resolver input**

In `src/tools/portfolio/runtimeBundles.ts`, change the interface and add the check:

```ts
export interface ResolvePortfolioToolBundlesInput {
  latestUserMessage: string;
  kyteFeatureGate: KyteFeatureGate | null;
  hasPendingKyteFlow: boolean;    // ← ADD THIS
  hasHeartbeatInvocation: boolean;
  canManageSkills: boolean;
}

export function resolvePortfolioToolBundles(
  input: ResolvePortfolioToolBundlesInput
): PortfolioToolBundle[] {
  const bundles: PortfolioToolBundle[] = ['core'];

  if (input.kyteFeatureGate || input.hasPendingKyteFlow) {   // ← CHANGED
    bundles.push('kyte');
  }
  // ... rest unchanged
}
```

**Step 2: Wire `pendingUserIntent` into `resolveActivePortfolioToolBundles`**

In `src/agents/PortfolioAgent.ts`, update `resolveActivePortfolioToolBundles`:

```ts
private resolveActivePortfolioToolBundles(runContext: Record<string, unknown>): PortfolioToolBundle[] {
  const latestUserMessage = this.extractLatestUserMessage(runContext) ?? '';
  const hasPendingKyteFlow = !!(runContext as MutableRunContext).pendingUserIntent;
  return resolvePortfolioToolBundles({
    latestUserMessage,
    kyteFeatureGate: (runContext as MutableRunContext).kyteFeatureGate ?? null,
    hasPendingKyteFlow,          // ← ADD THIS
    hasHeartbeatInvocation: this.extractHeartbeatContext(runContext) !== null,
    canManageSkills: hasSkillManagementAccess(runContext),
  });
}
```

**Step 3: Write the failing integration test first**

In `src/__tests__/tools/portfolio-runtime-bundles.spec.ts`, add:

```ts
it('keeps kyte bundle active on Turn 2 when pendingKyteFlow is set even if gate is null', () => {
  // Turn 2: email follow-up. Gate is null because email doesn't match taxonomy.
  expectBundleSet(resolvePortfolioToolBundles({
    latestUserMessage: 'meu email é teste@gmail.com',
    kyteFeatureGate: null,
    hasPendingKyteFlow: true,   // cached from Turn 1
    hasHeartbeatInvocation: false,
    canManageSkills: false,
  }), ['core', 'kyte']);
});

it('drops kyte bundle when gate is null and no pending flow', () => {
  expectBundleSet(resolvePortfolioToolBundles({
    latestUserMessage: 'meu email é teste@gmail.com',
    kyteFeatureGate: null,
    hasPendingKyteFlow: false,
    hasHeartbeatInvocation: false,
    canManageSkills: false,
  }), ['core']);
});
```

**Step 4: Run the failing tests**

```bash
pnpm test -- src/__tests__/tools/portfolio-runtime-bundles.spec.ts
```

Expected: Both new tests FAIL (hasPendingKyteFlow doesn't exist yet in interface). Existing tests FAIL (interface changed). This confirms the tests are real.

**Step 5: Apply both changes from Step 1 and Step 2**

**Step 6: Run tests to verify pass**

```bash
pnpm test -- src/__tests__/tools/portfolio-runtime-bundles.spec.ts
```

Expected: ALL pass, including new tests.

**Step 7: Commit**

```bash
git add src/tools/portfolio/runtimeBundles.ts src/agents/PortfolioAgent.ts src/__tests__/tools/portfolio-runtime-bundles.spec.ts
git commit -m "fix: keep kyte bundle active when pendingKyteFlow is set across turns"
```

---

### Task 2: Fix `pendingUserIntent` Persistence for Ambiguous Intents

Currently `pendingUserIntent` is only set when `intentMode === 'action'`. When mode is `ambiguous`, the clarify skill fires but no flow state is cached. After the user answers, Turn 2 loses the Kyte path entirely.

**Files:**
- Modify: `src/agents/kyte/KyteGateResolver.ts:60-62`
- Modify: `src/agents/PortfolioAgent.ts` (find where `persistPendingUserIntent` is called)

**Step 1: Write the failing test**

In `src/__tests__/agents/kyte/KyteGateResolver.spec.ts`, add:

```ts
it('stores pendingUserIntent for ambiguous intents that are denied', () => {
  // Ambiguous intent should still cache flow state so Turn 2 can continue
  const ctx = createTestContext({ kyte_user: false });
  const gate = resolveKyteFeatureGate(ctx, 'como funciona ativar pagamento online?');
  expect(gate).not.toBeNull();
  expect(gate!.intentMode).toBe('ambiguous');
  // CURRENT BEHAVIOR: pendingUserIntent = undefined (bug)
  // EXPECTED BEHAVIOR: pendingUserIntent = the original message
  expect(gate!.pendingUserIntent).toBe('como funciona ativar pagamento online?');
});
```

**Step 2: Run the failing test**

```bash
pnpm test -- src/__tests__/agents/kyte/KyteGateResolver.spec.ts
```

Expected: FAIL (pendingUserIntent is undefined for ambiguous mode).

**Step 3: Fix the gate resolver**

In `src/agents/kyte/KyteGateResolver.ts`, change line 60-62:

```ts
// BEFORE:
pendingUserIntent:
  intent.intentMode === 'action' && !capability.allowed ? latestUserMessage : undefined,

// AFTER:
pendingUserIntent:
  (intent.intentMode === 'action' || intent.intentMode === 'ambiguous') && !capability.allowed
    ? latestUserMessage
    : undefined,
```

**Step 4: Run tests**

```bash
pnpm test -- src/__tests__/agents/kyte/KyteGateResolver.spec.ts
```

Expected: PASS.

**Step 5: Verify no regression**

```bash
pnpm test -- src/__tests__/tools/portfolio-runtime-bundles.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected: ALL pass.

**Step 6: Commit**

```bash
git add src/agents/kyte/KyteGateResolver.ts src/__tests__/agents/kyte/KyteGateResolver.spec.ts
git commit -m "fix: persist pendingUserIntent for ambiguous Kyte intents to maintain flow continuity"
```

---

### Task 3: Add Multi-Turn Integration Tests for the Resolver Chain

This is the most important task for preventing future regressions. These tests verify the chain from Turn 1 to Turn 2 without mocking the runtime.

**Files:**
- Create: `src/__tests__/integration/kyte-flow-continuity.spec.ts`

**Step 1: Write the multi-turn resolver test suite**

```ts
// src/__tests__/integration/kyte-flow-continuity.spec.ts
import { describe, it, expect } from 'vitest';
import { resolveKyteFeatureGate } from '../../agents/kyte/KyteGateResolver.js';
import { resolvePortfolioToolBundles } from '../../tools/portfolio/runtimeBundles.js';
import { resolveSkills } from '../../agents/skills/SkillResolver.js';

// Minimal test context for a non-Kyte user
function makeCtx(override: Record<string, unknown> = {}) {
  return {
    requestPlan: 'free',
    requestPlanStatus: 'free',
    userProfile: { kyte_user: false, subscription: null, ...override },
    ...override,
  } as Parameters<typeof resolveKyteFeatureGate>[0];
}

describe('Kyte flow continuity across turns', () => {
  describe('Action intent → email follow-up', () => {
    it('Turn 1: kyte bundle is active for action intent', () => {
      const gate = resolveKyteFeatureGate(makeCtx(), 'quero ativar pedidos online');
      const bundles = resolvePortfolioToolBundles({
        latestUserMessage: 'quero ativar pedidos online',
        kyteFeatureGate: gate,
        hasPendingKyteFlow: false,
        hasHeartbeatInvocation: false,
        canManageSkills: false,
      });
      expect(bundles).toContain('kyte');
    });

    it('Turn 2: kyte bundle survives email follow-up when pending flow is set', () => {
      // Simulate: Turn 1 stored pendingUserIntent in cache
      const gate1 = resolveKyteFeatureGate(makeCtx(), 'quero ativar pedidos online');
      const cachedIntent = gate1?.pendingUserIntent ?? null;
      expect(cachedIntent).not.toBeNull(); // must have been stored

      // Turn 2: email doesn't match taxonomy → gate = null
      const gate2 = resolveKyteFeatureGate(makeCtx(), 'meu email é teste@gmail.com');
      expect(gate2).toBeNull(); // confirms the regression condition

      const bundles2 = resolvePortfolioToolBundles({
        latestUserMessage: 'meu email é teste@gmail.com',
        kyteFeatureGate: gate2,
        hasPendingKyteFlow: !!cachedIntent, // from cache
        hasHeartbeatInvocation: false,
        canManageSkills: false,
      });
      expect(bundles2).toContain('kyte'); // must survive
    });

    it('Turn 2: connect skill resolves from pending intent, not latest message', () => {
      const gate1 = resolveKyteFeatureGate(makeCtx(), 'quero ativar pedidos online');
      const cachedIntent = gate1?.pendingUserIntent ?? '';

      // When resolving skills, use pendingIntent as fallback message
      const skills = resolveSkills({
        message: cachedIntent,  // use cached, not the email
        kyteFeatureGate: gate1, // use gate from Turn 1
        heartbeatContext: null,
        operatorSkillManagement: false,
        userSkills: [],
        enableUserSkills: false,
      });
      const skillIds = skills.map((s) => s.id);
      expect(skillIds).toContain('kyte_feature_access_connect');
    });
  });

  describe('Ambiguous intent → clarify → continuation', () => {
    it('Turn 1 ambiguous: pendingUserIntent IS stored in gate', () => {
      const gate = resolveKyteFeatureGate(makeCtx(), 'como funciona ativar pagamento online?');
      expect(gate).not.toBeNull();
      expect(gate!.intentMode).toBe('ambiguous');
      expect(gate!.pendingUserIntent).toBe('como funciona ativar pagamento online?');
    });

    it('Turn 2 after clarification: kyte bundle still active', () => {
      const gate1 = resolveKyteFeatureGate(makeCtx(), 'como funciona ativar pagamento online?');
      const cachedIntent = gate1?.pendingUserIntent ?? null;

      const gate2 = resolveKyteFeatureGate(makeCtx(), 'sim, preciso ativar');
      // May or may not match — either way flow must continue if cache exists
      const bundles2 = resolvePortfolioToolBundles({
        latestUserMessage: 'sim, preciso ativar',
        kyteFeatureGate: gate2,
        hasPendingKyteFlow: !!cachedIntent,
        hasHeartbeatInvocation: false,
        canManageSkills: false,
      });
      expect(bundles2).toContain('kyte');
    });
  });

  describe('Short follow-ups that break intent detection', () => {
    const shortFollowUps = ['sim', 'ok', 'isso', 'quero', 'sim, pode ser'];

    for (const msg of shortFollowUps) {
      it(`Turn 2 "${msg}": kyte bundle survives when pending flow exists`, () => {
        const gate2 = resolveKyteFeatureGate(makeCtx(), msg);
        const bundles = resolvePortfolioToolBundles({
          latestUserMessage: msg,
          kyteFeatureGate: gate2,
          hasPendingKyteFlow: true, // from cache
          hasHeartbeatInvocation: false,
          canManageSkills: false,
        });
        expect(bundles).toContain('kyte');
      });
    }
  });
});
```

**Step 2: Run tests — some will fail before Task 1 and 2 are applied**

```bash
pnpm test -- src/__tests__/integration/kyte-flow-continuity.spec.ts
```

Expected: Failing tests identify exact regressions. These are the tests that should have existed from the start.

**Step 3: After Task 1 and Task 2 are applied, run again**

```bash
pnpm test -- src/__tests__/integration/kyte-flow-continuity.spec.ts
```

Expected: ALL pass.

**Step 4: Commit**

```bash
git add src/__tests__/integration/kyte-flow-continuity.spec.ts
git commit -m "test: add multi-turn Kyte flow continuity integration tests"
```

---

### Task 4: Fix Skill Schema — Replace `z.unknown()` with Typed Object

**Files:**
- Modify: `src/tools/skills/saveSkillDraft.tool.ts`
- Modify: `src/tools/skills/testSkillDraft.tool.ts`
- Create: `src/__tests__/tools/skills/saveSkillDraft.tool.spec.ts` (if missing)

**Step 1: Write the failing schema test**

```ts
// In src/__tests__/tools/skills/saveSkillDraft.tool.spec.ts
import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { saveSkillDraftTool } from '../../../tools/skills/saveSkillDraft.tool.js';

it('saveSkillDraft has valid JSON schema with type key for skill param', () => {
  // The OpenAI API rejects schemas where a parameter has no 'type' key.
  // Use Zod 4's built-in z.toJSONSchema() — no external package needed.
  const schema = z.toJSONSchema(saveSkillDraftTool.parameters) as {
    properties?: Record<string, { type?: string }>;
  };
  const skillProp = schema.properties?.skill;
  expect(skillProp).toBeDefined();
  expect(skillProp!.type).toBe('object');  // Must not be undefined/empty
});
```

**Step 2: Run failing test**

```bash
pnpm test -- src/__tests__/tools/skills/saveSkillDraft.tool.spec.ts
```

Expected: FAIL (skillProp.type is undefined because z.unknown() emits `{}`).

**Step 3: Find the `skill` parameter in both files and check the actual shape**

Read `src/tools/skills/saveSkillDraft.tool.ts` and `src/tools/skills/testSkillDraft.tool.ts`. Find the `skill: z.unknown()` declaration.

**Step 4: Replace `z.unknown()` with a typed object schema**

In both files, replace:
```ts
skill: z.unknown(),
```

With:
```ts
skill: z.object({}).passthrough().describe('Skill definition object to save'),
```

`z.object({}).passthrough()` emits `{ "type": "object" }` in JSON Schema, which satisfies the strict function-calling validator while still accepting any skill shape at runtime.

**Step 5: Run tests**

```bash
pnpm test -- src/__tests__/tools/skills/
```

Expected: PASS.

**Step 6: Commit**

```bash
git add src/tools/skills/saveSkillDraft.tool.ts src/tools/skills/testSkillDraft.tool.ts src/__tests__/tools/skills/
git commit -m "fix: replace z.unknown() with typed object schema in skill draft tools"
```

---

### Task 5: Fix Dev Terminal `user <id>` Parsing

**Files:**
- Read and understand: `src/presentation/cli/dev-terminal.ts:277-279` and `:426`
- Modify: `src/presentation/cli/dev-terminal.ts`

**Step 1: Read the relevant section**

Read `src/presentation/cli/dev-terminal.ts` around lines 270-290 and 420-440.

**Step 2: Understand the two-path bug**

The debug plan explains:
- Top-level loop strips `user` token, passing only remainder
- `executeUserCommand` has a branch that expects full `user ...` string

**Step 3: Write the failing test**

```ts
// In src/__tests__/dev-terminal.spec.ts or equivalent
it('user <id> from top-level prompt produces same result as submenu', () => {
  // Verify that parseTopLevelCommand('user 5511999') passes '5511999' correctly
  // to the same handler path as the submenu 'user' -> '5511999'
  // (Exact implementation depends on reading the file first)
});
```

**Step 4: Fix the parsing to normalize both entry points**

The fix should ensure that whether the user types:
- `user 5511999` at the top prompt, OR
- Navigates to `user` submenu then types `5511999`

...the same handler function is called with the same arguments.

**Step 5: Run tests**

```bash
pnpm test -- src/__tests__/dev-terminal.spec.ts
```

**Step 6: Commit**

```bash
git add src/presentation/cli/dev-terminal.ts src/__tests__/dev-terminal.spec.ts
git commit -m "fix: normalize user <id> command parsing from top-level and submenu entry points"
```

---

### Task 6: Suppress Startup Auth Noise for Generated IDs

**Context:** `KyteAuthClient` is constructed with `new HttpClient(..., 5000, 2)` — 2 retries. When `getUserByWid` is called with an invalid generated WID, the auth backend returns 500. The HttpClient retries **3 times total** (1 initial + 2 retries) before throwing. Catching the error after the call doesn't prevent those HTTP calls — it only suppresses the final log. The existing guard at `UserProfileRepository.ts:450` (`looksLikePhoneWid`) is the right prevention point. The problem is that generated IDs currently pass `looksLikePhoneWid` when they shouldn't.

**Files:**
- Read: `src/presentation/cli/dev-terminal.ts:50-65` (how generated IDs are created)
- Read: `src/infrastructure/persistence/services/UserProfileRepository.ts` (find `looksLikePhoneWid`)
- Modify: whichever file defines `looksLikePhoneWid` OR `src/presentation/cli/dev-terminal.ts` (to change generated ID format)

**Step 1: Read the generated ID format**

Read `src/presentation/cli/dev-terminal.ts:50-65`. Note the exact format of generated IDs. Are they UUIDs? Random digits? What pattern do they match?

**Step 2: Read `looksLikePhoneWid`**

```bash
grep -n "looksLikePhoneWid" src/infrastructure/persistence/services/UserProfileRepository.ts
```

Read the function definition. What does it accept/reject?

**Step 3: Write the failing test**

```ts
it('looksLikePhoneWid rejects dev-terminal generated IDs', () => {
  // Replace with actual format from Step 1
  const generatedId = 'dev-' + Math.random().toString(36); // example
  expect(looksLikePhoneWid(generatedId)).toBe(false);
});

it('resolveConnectedProfileByWid makes zero HTTP calls for generated IDs', async () => {
  const getUserByWidSpy = vi.spyOn(kyteAuthClient, 'getUserByWid');
  await repository.resolveConnectedProfileByWid('generated-dev-id');
  expect(getUserByWidSpy).not.toHaveBeenCalled();
});
```

**Step 4: Apply the fix at the pre-call guard**

Two options — choose based on what you find in Step 1:

**Option A (preferred):** Change generated IDs in `dev-terminal.ts` to use a non-phone-like prefix (e.g., `local_dev_${timestamp}`) that `looksLikePhoneWid` already rejects. Zero code change to the repository.

**Option B:** If changing the ID format has other implications, tighten `looksLikePhoneWid` to also reject the generated ID pattern explicitly (e.g., if generated IDs are UUIDs, add `if (uuid regex matches) return false`).

**Do NOT** add a try/catch around `kyteAuthClient.getUserByWid` as the fix — catching after the call allows the 3 HTTP attempts to complete first, which is the noise source.

**Step 5: Run tests**

```bash
pnpm test -- src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts
```

**Step 6: Commit**

```bash
git commit -m "fix: prevent auth HTTP retries for generated dev IDs by fixing looksLikePhoneWid guard"
```

---

### Task 7: Add Deterministic Capability Response for "list skills" Intent

**Files:**
- Read: `src/agents/skills/builtin/specialists.ts`
- Modify: `src/agents/skills/builtin/specialists.ts` (or add a new `core.ts` builtin file)
- Register in: `src/agents/skills/BuiltinSkillRegistry.ts`

**Context:** When a user asks "liste suas skills" or "quais são suas capabilities", there is no deterministic response path. The model improvises. The fix is a built-in skill triggered via the existing `textTriggers` mechanism — the same mechanism heartbeat and operator skills already use. `BuiltinSkillConditions` has no `messagePattern` field; `textTriggers` on `BuiltinSkillDefinition` is the correct and already-supported extension point. Skills with `textTriggers` match via `countTextTriggerMatches` in `SkillResolver` without any schema changes.

**Step 1: Write the failing test**

```ts
// In src/__tests__/agents/skills/SkillResolver.spec.ts
import { resolveBuiltinSkills } from '../../../agents/skills/SkillResolver.js';

it('resolves capability-listing skill when user asks what Kai can do', () => {
  const skills = resolveBuiltinSkills({
    message: 'liste suas skills',
    kyteFeatureGate: null,
    heartbeatContext: null,
    operatorSkillManagement: false,
  });
  expect(skills.map((s) => s.id)).toContain('kai_capability_listing');
});

it('resolves capability-listing skill for "o que voce pode fazer"', () => {
  const skills = resolveBuiltinSkills({
    message: 'o que voce pode fazer',
    kyteFeatureGate: null,
    heartbeatContext: null,
    operatorSkillManagement: false,
  });
  expect(skills.map((s) => s.id)).toContain('kai_capability_listing');
});
```

**Step 2: Run to confirm failure**

```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts
```

Expected: FAIL — `kai_capability_listing` does not exist yet.

**Step 3: Add the capability-listing builtin skill using `textTriggers`**

In `src/agents/skills/builtin/specialists.ts` (or a new `core.ts`), add:

```ts
{
  id: 'kai_capability_listing',
  name: 'Kai capability listing',
  source: 'builtin',
  priority: 200,
  allowedTools: [],
  textTriggers: [
    'liste suas skills',
    'quais skills',
    'suas capacidades',
    'o que voce pode fazer',
    'o que kai pode fazer',
    'suas funcionalidades',
    'list your skills',
    'what can you do',
  ],
  behavior: {
    goal: 'give a factual, grounded capability report based on the active runtime',
    responseStyle: 'short_practical',
    questionPolicy: 'avoid_questions_when_possible',
    toolPolicy: 'prefer_existing_context',
  },
  rules: [
    'list only capabilities that correspond to actual exposed tools or skills in this turn',
    'do not invent capabilities that have no corresponding tool or skill',
    'if skill authoring is not available in this context, explicitly say so without pretending to execute it',
    'keep the list factual, concise, and in plain language',
  ],
} satisfies BuiltinSkillDefinition
```

Note: no `when` field — this skill has no runtime condition, it activates purely via `textTriggers`. The resolver already handles this path at `SkillResolver.ts:218`.

**Step 4: Register the skill in `BuiltinSkillRegistry.ts` if it's in a new file**

If added to a new file, import and spread it into the `BUILTIN_SKILLS` array.

**Step 5: Run tests**

```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts
```

Expected: PASS.

**Step 6: Commit**

```bash
git commit -m "feat: add deterministic capability-listing skill using textTriggers"
```

---

### Task 8: Add Claim Guard for Side-Effect Assertions (Code-Level Enforcement)

**Context:** The model claims "salvei", "criei loja", "configurei PDV" when no tool was called. Prompt-only guardrails are what already failed — the existing guard at `portfolio.ts:27` is Kyte-scoped but the model ignores it for other domains. The fix is deterministic code-level enforcement in `PortfolioAgent.ts`: after `runAgentWithDevTerminalSupport` returns, cross-reference which tools were called in `turnItems` against the final text. If the text asserts a side effect with no matching tool call, rewrite to a safe fallback. No NLP needed — `turnItems` already carries exact tool call records.

**Files:**
- Modify: `src/agents/PortfolioAgent.ts` (after `finalText` is computed, before `composeAssistantFinalMessage`)
- Modify: `src/agents/prompts/portfolio.ts` (extend the prompt guard to all domains in parallel)

**Step 1: Read `PortfolioAgent.ts` around lines 263-285** to understand where `finalOutput` is assembled and how `turnItems` is structured. Identify the exact insertion point.

**Step 2: Write the failing test**

```ts
// In src/__tests__/PortfolioAgent.spec.ts
it('rewrites response that claims side effect without matching tool call', async () => {
  const userId = '551199999999';
  (userProfileServiceMock.getUserProfile as Mock).mockResolvedValue(
    createProfile(userId, { kyte_user: false })
  );

  // Simulate: model returns text claiming it saved data, but no tool was called
  runAgentSpy.mockResolvedValue({
    finalText: 'Salvei seu email no sistema com sucesso!',
    history: [], // no tool calls
  });

  const agent = new PortfolioAgent(userProfileServiceMock);
  const response = await agent.processMessage('salva meu email', { userId });

  // Must not pass through a false claim
  expect(response).not.toContain('Salvei');
  expect(response).not.toContain('sucesso');
});
```

**Step 3: Run to confirm failure (response currently passes through)**

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts -t "rewrites response that claims side effect"
```

Expected: FAIL — the claim passes through unmodified.

**Step 4: Implement `detectUnprovenSideEffectClaim`**

Add to `PortfolioAgent.ts` as a private method:

```ts
private static SIDE_EFFECT_CLAIM_PATTERNS = [
  /\b(salv|grav|registr)(ei|amos|ado)\b/i,
  /\b(cri|adicion)(ei|amos|ado)\b/i,
  /\b(configur|ativ|habilit)(ei|amos|ado)\b/i,
];

private static SIDE_EFFECT_SAFE_FALLBACK =
  'Não consigo realizar essa ação diretamente aqui. Você pode fazer isso pelo aplicativo Kyte.';

private detectUnprovenSideEffectClaim(
  finalText: string,
  turnItems: AgentInputItem[]
): boolean {
  const hasClaimPattern = PortfolioAgent.SIDE_EFFECT_CLAIM_PATTERNS.some((p) =>
    p.test(finalText)
  );
  if (!hasClaimPattern) return false;

  // A proven claim has a corresponding tool call in the turn
  const toolCallNames = turnItems
    .filter((item) => item.type === 'tool_call' || (item as Record<string, unknown>).type === 'function_call')
    .map((item) => (item as Record<string, unknown>).name as string | undefined)
    .filter(Boolean);

  // Any write tool = proof exists
  const WRITE_TOOLS = ['update_user_profile', 'connect_kyte_account', 'schedule_reminder', 'delete_reminder', 'save_skill_draft', 'publish_skill', 'delete_skill'];
  const hasProof = toolCallNames.some((name) => WRITE_TOOLS.includes(name ?? ''));
  return !hasProof;
}
```

**Step 5: Wire it into `runPortfolioManager`**

In the `finalOutput` assembly block (around line 282), add:

```ts
const hasUnprovenClaim = this.detectUnprovenSideEffectClaim(finalTextStr, turnItems);
const finalOutput =
  exactLoginLinkReply ??
  exactPostConnectReply ??
  (hasUnprovenClaim
    ? PortfolioAgent.SIDE_EFFECT_SAFE_FALLBACK
    : composeAssistantFinalMessage(finalTextStr));
```

**Step 6: Also extend the prompt guard (belt + suspenders)**

In `PORTFOLIO_FALLBACK_BODY` in `portfolio.ts`, change line 27 to:

```
- Never claim to have saved, created, configured, enabled, or changed ANY data unless a tool result from this turn confirms it. This includes Kyte settings, store setup, product creation, PDV configuration, user profile writes, and all other operations.
- When a requested action has no corresponding tool available in this turn, state that explicitly. Do not improvise a completion.
```

**Step 7: Run tests**

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/prompts/
```

Expected: PASS including the new side-effect test.

**Step 8: Commit**

```bash
git add src/agents/PortfolioAgent.ts src/agents/prompts/portfolio.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "fix: add code-level side-effect claim guard with tool-call proof check"
```

---

### Task 9: Run Full Suite and Verify Gates

**Step 1: Run Gate A (resolver continuity)**

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/tools/portfolio-runtime-bundles.spec.ts src/__tests__/agents/kyte/KyteFeatureIntentResolver.spec.ts src/__tests__/agents/kyte/KyteGateResolver.spec.ts src/__tests__/integration/kyte-flow-continuity.spec.ts
```

Expected: ALL pass.

**Step 2: Run Gate B (skill authoring schema)**

```bash
pnpm test -- src/__tests__/tools/skills/saveSkillDraft.tool.spec.ts src/__tests__/tools/skills/testSkillDraft.tool.spec.ts
```

Expected: ALL pass.

**Step 3: Run full suite**

```bash
pnpm test
```

Expected: ALL pass, no regressions.

**Step 4: Live dev-terminal smoke test**

```bash
set -a; source .env; set +a
export DEV_TERMINAL_STREAM=1
export AGENTS_TRACING=1
pnpm run dev:terminal:trace
```

Manual test transcripts must verify (record them):

1. `"quero ativar pedidos online"` → clarify skill triggers, kyte bundle active
2. Follow with `"sim, preciso"` → kyte bundle still active (not dropping)
3. Follow with `"meu email é xxx@gmail.com"` → `connect_kyte_account` is called, link returned
4. `"quero ativar pedidos online"` (action phrasing) → connect skill triggers directly
5. `"liste suas skills"` → factual capability list, no invented features
6. `"criar uma loja de teste"` → explicit "cannot perform here" response, no "criei"
7. `"quero criar uma conta no Kyte"` → connect skill activates, email requested on Turn 2, `connect_kyte_account` called (covers new-account path distinct from connect-existing-account path)

**Step 5: Final commit**

```bash
git add -A
git commit -m "fix: complete contract recovery - bundle continuity, schema, guardrails, capability listing"
```

---

## Critical Rule for Future Development

Every new feature that involves a multi-turn user flow MUST have:

1. A test that runs **two sequential turns** through the resolver chain (not mocked)
2. A test that asserts which **tools are available** on each turn
3. A test that asserts **no tool = no claim** for any side-effect the feature might trigger

If a test cannot be written without mocking `runAgentWithDevTerminalSupport`, the test is testing contract compilation, not behavior. That test is useful but insufficient on its own.

The rule: **"Green tests" ≠ "working system". Only multi-turn resolver tests + live transcripts = evidence of working system.**
