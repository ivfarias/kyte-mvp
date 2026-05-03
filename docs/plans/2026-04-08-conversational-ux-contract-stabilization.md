# Conversational UX Contract Stabilization Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Fix first-turn warmth and related agent-vs-human interaction regressions by correcting conversational state signals, making social acknowledgment compose with task routing, and restoring grounded capability behavior under one clear contract owner.

**Architecture:** Keep deterministic routing for hard tool/access decisions, but stop using transport/session plumbing as a proxy for social state. Derive first-reply state from real conversation history with a persistent fallback flag. Let the LLM handle all social/greeting dynamics natively — no regex-based greeting detection, no keyword matching for social behavior. Add one lightweight social-opening policy that composes with routed tasks (mutually exclusive with onboarding bootstrap), and move capability-listing behavior into a single durable mandate while preserving runtime-grounded evidence injection.

**Tech Stack:** TypeScript, Vitest, OpenAI Agents SDK, prompt-contract assembly, runtime selection, acceptance fixtures, JSON runtime-turn artifacts.

---

## Constraints

1. Do not implement a large conversation-state machine.
2. Do not switch to a model-first router in this plan.
3. Do not rely on `profile.session.sessionId` as a proxy for "Kai already greeted this user."
4. Do not use regex or keyword matching to detect greetings, social cues, or conversational register. Trust the LLM for all social understanding.
5. Keep each implementation phase to 5 files or fewer.
6. Preserve deterministic safety for tool exposure, unsupported actions, and auth/access claims.

## Success Criteria

1. A first-turn message like `Oi, Kai! O que você pode fazer por mim?` produces one short warm opening plus a grounded capability answer.
2. The warm opening is driven by real conversation history and a persistent fallback flag, not by transport/session plumbing or keyword matching.
3. The LLM decides how to acknowledge the user's tone and greeting register — no code-side greeting classification.
4. `OnboardingBootstrapPolicy` and `SocialOpeningPolicy` never both inject warmth instructions on the same turn.
5. Capability-listing turns remain runtime-grounded after the fix and do not regress into generic/salesy output.
6. Future changes to routing or capability formatting cannot silently remove the warm-opening behavior.
7. Pipeline-level tests prove the above before any broader architectural changes.

## Phase Order

1. Lock the regressions with pipeline-grade tests.
2. Replace the first-contact signal with history + persistent fallback.
3. Add compositional social-opening policy (LLM-native, no keyword detection).
4. Consolidate capability mandate ownership.
5. Restore capability evidence enrichment and artifact truth.
6. Run full verification and document follow-up decisions.

## Task 1: Freeze the Desired UX in Tests

**Files:**
- Create: `src/__tests__/acceptance/social-opening-composition.spec.ts`
- Modify: `src/__tests__/acceptance/onboarding-warmth.spec.ts`
- Modify: `src/__tests__/acceptance/capability-listing.spec.ts`
- Create: `src/__tests__/fixtures/approved/warm-capability-first-turn.json`
- Modify: `src/__tests__/fixtures/runtime-turn.schema.spec.ts`

**Step 1: Write pipeline-level acceptance spec for social + task composition**

Exercise the actual policy pipeline: `ConversationTurnSignals` → `SocialOpeningPolicy` → assertion.

```ts
import { describe, expect, it } from 'vitest';
import { deriveConversationTurnSignals } from '../../agents/orchestration/ConversationTurnSignals.js';
import { buildSocialOpeningInstruction } from '../../agents/orchestration/SocialOpeningPolicy.js';

describe('Social opening composition', () => {
  it('produces a social-opening instruction on first-turn with no prior assistant messages', () => {
    const signals = deriveConversationTurnSignals({
      priorItems: [],
      profileGreetedAt: null,
    });

    const instruction = buildSocialOpeningInstruction({
      isFirstAssistantReply: signals.isFirstAssistantReply,
      onboardingInstructionActive: false,
    });

    expect(signals.isFirstAssistantReply).toBe(true);
    expect(instruction).not.toBeNull();
    expect(instruction).toMatch(/first reply/i);
    expect(instruction).toMatch(/do this only in this response/i);
  });

  it('suppresses social-opening when onboarding bootstrap already provides warmth', () => {
    const signals = deriveConversationTurnSignals({
      priorItems: [],
      profileGreetedAt: null,
    });

    const instruction = buildSocialOpeningInstruction({
      isFirstAssistantReply: signals.isFirstAssistantReply,
      onboardingInstructionActive: true,
    });

    expect(instruction).toBeNull();
  });

  it('suppresses social-opening on follow-up turns', () => {
    const signals = deriveConversationTurnSignals({
      priorItems: [
        { type: 'message', role: 'assistant', content: 'previous reply' },
      ] as any[],
      profileGreetedAt: null,
    });

    const instruction = buildSocialOpeningInstruction({
      isFirstAssistantReply: signals.isFirstAssistantReply,
      onboardingInstructionActive: false,
    });

    expect(signals.isFirstAssistantReply).toBe(false);
    expect(instruction).toBeNull();
  });
});
```

**Step 2: Expand the existing onboarding acceptance suite**

Add assertions to `src/__tests__/acceptance/onboarding-warmth.spec.ts` for:
- no keyword detection or greeting regex in any instruction source
- prompt shell uses imperative social register matching

**Step 3: Expand the capability acceptance suite**

Add a failing test in `src/__tests__/acceptance/capability-listing.spec.ts` that asserts:

```ts
it('keeps capability answers grounded even when a warm opening is present', () => {
  const mandate = readMandate();
  expect(mandate).toMatch(/grounded|runtime/i);
  expect(mandate).not.toMatch(/salesy|generic/i);
});
```

**Step 4: Add the approved fixture for schema validation**

Create `src/__tests__/fixtures/approved/warm-capability-first-turn.json` using the existing runtime-turn shape. Include:
- `latestUserMessage: "Oi, Kai! O que você pode fazer por mim?"`
- `deterministicRenderer: "capability_report"`
- a grounded capability summary with no generic CTA

**Step 5: Make the schema test enforce the new fixture**

Update `src/__tests__/fixtures/runtime-turn.schema.spec.ts` so the new fixture must parse and the top-level renderer / contracts stay in sync.

**Step 6: Run the targeted tests and confirm failure**

Run:

```bash
pnpm test -- src/__tests__/acceptance/social-opening-composition.spec.ts
pnpm test -- src/__tests__/acceptance/onboarding-warmth.spec.ts
pnpm test -- src/__tests__/acceptance/capability-listing.spec.ts
```

Expected:
- social-opening spec fails (modules don't exist yet)
- at least one new onboarding/capability assertion fails

**Step 7: Commit the red tests**

```bash
git add src/__tests__/acceptance/social-opening-composition.spec.ts src/__tests__/acceptance/onboarding-warmth.spec.ts src/__tests__/acceptance/capability-listing.spec.ts src/__tests__/fixtures/approved/warm-capability-first-turn.json src/__tests__/fixtures/runtime-turn.schema.spec.ts
git commit -m "test: freeze conversational ux regressions with pipeline tests"
```

## Task 2: Replace the First-Contact Signal With Real History + Persistent Fallback

**Files:**
- Create: `src/agents/orchestration/ConversationTurnSignals.ts`
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/agents/orchestration/OnboardingBootstrapPolicy.ts`
- Modify: `src/__tests__/agents/orchestration/OnboardingBootstrapPolicy.spec.ts`
- Create: `src/__tests__/agents/orchestration/ConversationTurnSignals.spec.ts`

**Step 1: Write the failing unit tests for history + fallback derived first reply**

```ts
import { describe, expect, it } from 'vitest';
import { deriveConversationTurnSignals } from '../../../agents/orchestration/ConversationTurnSignals.js';

describe('deriveConversationTurnSignals', () => {
  it('treats empty history with no greeted_at flag as first assistant reply', () => {
    const signals = deriveConversationTurnSignals({
      priorItems: [],
      profileGreetedAt: null,
    });

    expect(signals.isFirstAssistantReply).toBe(true);
  });

  it('treats non-empty assistant history as non-first reply', () => {
    const signals = deriveConversationTurnSignals({
      priorItems: [
        { type: 'message', role: 'assistant', content: 'Hello!' },
      ] as any[],
      profileGreetedAt: null,
    });

    expect(signals.isFirstAssistantReply).toBe(false);
  });

  it('uses greeted_at as persistent fallback when history might be truncated', () => {
    const signals = deriveConversationTurnSignals({
      priorItems: [],
      profileGreetedAt: '2026-04-07T10:00:00Z',
    });

    expect(signals.isFirstAssistantReply).toBe(false);
  });

  it('ignores tool-call-only items when checking for assistant replies', () => {
    const signals = deriveConversationTurnSignals({
      priorItems: [
        { type: 'tool_call', name: 'get_user_profile' },
      ] as any[],
      profileGreetedAt: null,
    });

    expect(signals.isFirstAssistantReply).toBe(true);
  });
});
```

**Step 2: Implement the signal helper**

Create `src/agents/orchestration/ConversationTurnSignals.ts`:

```ts
import type { AgentInputItem } from '@openai/agents-core';

export interface ConversationTurnSignals {
  isFirstAssistantReply: boolean;
}

export function deriveConversationTurnSignals(input: {
  priorItems: AgentInputItem[];
  profileGreetedAt: string | null;
}): ConversationTurnSignals {
  // Persistent fallback: if we've greeted before, history truncation can't
  // trick us into re-introducing.
  if (input.profileGreetedAt) {
    return { isFirstAssistantReply: false };
  }

  const hasAssistantReply = input.priorItems.some(
    (item) => item.type === 'message' && item.role === 'assistant'
  );

  return { isFirstAssistantReply: !hasAssistantReply };
}
```

**Step 3: Reorder `preparePortfolioSession` so history loads before bootstrap**

In `src/agents/PortfolioAgent.ts`, move `onboardingBootstrapPolicy.apply()` to after the conversation history load so `isFirstAssistantReply` is available:

```ts
// 1. Load history + LTM first (unchanged parallel fetch)
const [loaded, ltmEntries] = await Promise.all([
  this.userProfileService.loadConversationThread(input.userId, sid, input.cache, tenantScope),
  this.fetchRecentProfileLtm(tenantScope),
]);

const prior = (loaded ?? []) as AgentInputItem[];

// 2. Derive turn signals from real history + persistent flag
const turnSignals = deriveConversationTurnSignals({
  priorItems: prior,
  profileGreetedAt: input.userProfile?.meta?.greeted_at ?? null,
});

// 3. Now bootstrap with the real signal
const onboardingBootstrap = await this.onboardingBootstrapPolicy.apply(
  input.userId,
  input.userProfile,
  input.cache,
  { isFirstAssistantReply: turnSignals.isFirstAssistantReply }
);
```

**Step 4: Update `OnboardingBootstrapPolicy.apply()` signature**

```ts
async apply(
  userId: string,
  profile: UserProfile | null,
  cache: CacheService | undefined,
  context: { isFirstAssistantReply: boolean }
): Promise<{ profile: UserProfile | null; systemInstruction: string | null }> {
  if (profile?.meta?.onboarding_acknowledged) {
    return { profile, systemInstruction: null };
  }

  if (!context.isFirstAssistantReply) {
    return { profile, systemInstruction: null };
  }

  // existing null-profile / clinic-seed logic continues unchanged
}
```

Remove the `profile.session.sessionId` skip condition entirely.

**Step 5: Persist `greeted_at` flag after first successful greeting**

In `persistPortfolioExecution`, when `isFirstAssistantReply` was true on this turn and the response succeeded, set `profile.meta.greeted_at`:

```ts
if (turnSignals.isFirstAssistantReply) {
  effectiveProfileForPersistence = {
    ...effectiveProfileForPersistence,
    meta: {
      ...(effectiveProfileForPersistence?.meta ?? {}),
      greeted_at: new Date().toISOString(),
    },
  };
}
```

**Step 6: Update the existing bootstrap spec**

Change `src/__tests__/agents/orchestration/OnboardingBootstrapPolicy.spec.ts` so:
- `sessionId` no longer means "returning user"
- returning-user behavior is driven by `isFirstAssistantReply: false`
- null profile + `isFirstAssistantReply: true` still yields intro
- acknowledged profile + `isFirstAssistantReply: true` returns null (already greeted)

**Step 7: Run the targeted tests**

Run:

```bash
pnpm test -- src/__tests__/agents/orchestration/ConversationTurnSignals.spec.ts
pnpm test -- src/__tests__/agents/orchestration/OnboardingBootstrapPolicy.spec.ts
```

Expected:
- both pass
- old `sessionId => returning user` assertion removed

**Step 8: Commit**

```bash
git add src/agents/orchestration/ConversationTurnSignals.ts src/agents/PortfolioAgent.ts src/agents/orchestration/OnboardingBootstrapPolicy.ts src/__tests__/agents/orchestration/OnboardingBootstrapPolicy.spec.ts src/__tests__/agents/orchestration/ConversationTurnSignals.spec.ts
git commit -m "fix: derive first contact from real history + persistent fallback"
```

## Task 3: Add a Social-Opening Policy That Composes With Routed Tasks

**Files:**
- Create: `src/agents/orchestration/SocialOpeningPolicy.ts`
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/agents/prompts/content/whatsapp.portfolio.instructions.md`
- Create: `src/__tests__/agents/orchestration/SocialOpeningPolicy.spec.ts`
- Modify: `src/__tests__/acceptance/onboarding-warmth.spec.ts`

**Step 1: Write the failing unit tests**

```ts
import { describe, expect, it } from 'vitest';
import { buildSocialOpeningInstruction } from '../../../agents/orchestration/SocialOpeningPolicy.js';

describe('buildSocialOpeningInstruction', () => {
  it('returns instruction on first reply when onboarding is not active', () => {
    const instruction = buildSocialOpeningInstruction({
      isFirstAssistantReply: true,
      onboardingInstructionActive: false,
    });

    expect(instruction).not.toBeNull();
    expect(instruction).toMatch(/first reply/i);
    expect(instruction).toMatch(/do this only in this response/i);
  });

  it('returns null when onboarding bootstrap already provides warmth', () => {
    const instruction = buildSocialOpeningInstruction({
      isFirstAssistantReply: true,
      onboardingInstructionActive: true,
    });

    expect(instruction).toBeNull();
  });

  it('returns null on non-first replies', () => {
    const instruction = buildSocialOpeningInstruction({
      isFirstAssistantReply: false,
      onboardingInstructionActive: false,
    });

    expect(instruction).toBeNull();
  });

  it('does not contain any greeting regex or keyword detection', () => {
    const instruction = buildSocialOpeningInstruction({
      isFirstAssistantReply: true,
      onboardingInstructionActive: false,
    });

    // The instruction should tell the LLM what the structural situation is,
    // not try to classify the user's greeting style.
    expect(instruction).not.toMatch(/greeting detected|user opened with|greeting lead/i);
  });
});
```

**Step 2: Implement the social-opening helper**

Create `src/agents/orchestration/SocialOpeningPolicy.ts`:

```ts
/**
 * Builds a one-shot social-opening instruction for the first reply in a
 * conversation where OnboardingBootstrapPolicy did NOT already provide
 * its own warmth (i.e. returning/acknowledged users starting a new thread).
 *
 * This policy intentionally avoids keyword or regex matching on the user's
 * message. The LLM sees the user's message directly and decides how to
 * acknowledge their tone and greeting register.
 */
export function buildSocialOpeningInstruction(input: {
  isFirstAssistantReply: boolean;
  onboardingInstructionActive: boolean;
}): string | null {
  if (input.onboardingInstructionActive || !input.isFirstAssistantReply) {
    return null;
  }

  return [
    'This is the first reply in this conversation.',
    'Acknowledge the user naturally — match their register and tone.',
    'Do not reintroduce yourself if the user already knows you.',
    'Do not use generic assistant openers.',
    'Do this only in this response.',
  ].join(' ');
}
```

**Step 3: Inject this policy in `PortfolioAgent` — mutually exclusive with onboarding**

In `buildPreInputItems(...)`, after the onboarding instruction slot and before the contract system item:

```ts
if (input.socialOpeningInstruction) {
  items.push({
    type: 'message',
    role: 'system',
    content: input.socialOpeningInstruction,
  } as AgentInputItem);
}
```

In `preparePortfolioSession`, derive the instruction with mutual exclusion:

```ts
const socialOpeningInstruction = buildSocialOpeningInstruction({
  isFirstAssistantReply: turnSignals.isFirstAssistantReply,
  onboardingInstructionActive: onboardingBootstrap.systemInstruction !== null,
});
```

Add `socialOpeningInstruction` to `buildPreInputItems` input type and to `PreparedSession`.

**Step 4: Update the prompt shell — imperative, LLM-native**

Update `src/agents/prompts/content/whatsapp.portfolio.instructions.md`. Replace any existing greeting-related rules with:

```md
Match the user's social register naturally. If they greet you, greet back. If they're direct, be direct.
Social acknowledgment composes with the task answer. It does not replace or delay it.
Do not use generic assistant openers like "como posso ajudar?" or "how can I help you today?".
Do not add unnecessary trailing questions.
```

**Step 5: Extend onboarding acceptance**

Add assertions in `src/__tests__/acceptance/onboarding-warmth.spec.ts` for:
- no regex or keyword matching pattern exists in any social-opening source
- prompt shell uses imperative register-matching language

**Step 6: Run targeted tests**

Run:

```bash
pnpm test -- src/__tests__/agents/orchestration/SocialOpeningPolicy.spec.ts
pnpm test -- src/__tests__/acceptance/onboarding-warmth.spec.ts
pnpm test -- src/__tests__/acceptance/social-opening-composition.spec.ts
```

Expected:
- unit spec passes
- acceptance pipeline tests pass
- onboarding warmth assertions pass

**Step 7: Commit**

```bash
git add src/agents/orchestration/SocialOpeningPolicy.ts src/agents/PortfolioAgent.ts src/agents/prompts/content/whatsapp.portfolio.instructions.md src/__tests__/agents/orchestration/SocialOpeningPolicy.spec.ts src/__tests__/acceptance/onboarding-warmth.spec.ts
git commit -m "feat: compose social opening with routed task — LLM-native, no keyword detection"
```

## Task 4: Move Capability Behavior Under One Mandate Owner

**Files:**
- Create: `src/agents/contracts/content/capability-listing.mandate.md`
- Modify: `src/agents/skills/builtin/capability/index.ts`
- Modify: `src/__tests__/acceptance/capability-listing.spec.ts`
- Modify: `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`
- Modify: `src/__tests__/helpers/runtimeSelectionFactory.ts`

> **Type safety note:** `BuiltinSkillDefinition` already has `mandateFile?: string` (line 66 of `src/agents/skills/types.ts`). No type update needed.

**Step 1: Write the failing tests that require ACTIVE_SKILL to own capability prose**

Add to `src/__tests__/acceptance/capability-listing.spec.ts`:

```ts
it('stores capability prose in one mandate owner instead of renderer-only glue', () => {
  expect(CAPABILITY_SKILL.mandateFile).toBe('capability-listing.mandate.md');
});
```

Add to `src/__tests__/agents/runtime/RuntimeSelection.spec.ts` an assertion that capability turns still resolve the capability skill even when renderer behavior changes.

**Step 2: Create the new canonical capability mandate in contract content**

Create `src/agents/contracts/content/capability-listing.mandate.md` by moving the behavioral prose from `src/agents/skills/builtin/capability/mandate.md`, keeping:
- warm factual tone
- concise WhatsApp shape
- "available now" + "possible with Kyte" framing
- no generic CTA

Do not add runtime-facts sections to this file. Keep it prose-only.

**Step 3: Point the capability skill to the new mandate**

Update `src/agents/skills/builtin/capability/index.ts`:

```ts
export const CAPABILITY_SKILL: BuiltinSkillDefinition = {
  id: KAI_CAPABILITY_LISTING_SKILL_ID,
  name: 'Kai capability listing',
  source: 'builtin',
  priority: 200,
  mandateFile: 'capability-listing.mandate.md',
  allowedTools: [],
  // existing textTriggers + behavior + rules stay
};
```

**Step 4: Keep the runtime-selection factory aligned**

Update `src/__tests__/helpers/runtimeSelectionFactory.ts` so test fixtures continue to expect `capability_report` until Task 5 is complete.

**Step 5: Run targeted tests**

Run:

```bash
pnpm test -- src/__tests__/acceptance/capability-listing.spec.ts
pnpm test -- src/__tests__/agents/runtime/RuntimeSelection.spec.ts
```

Expected:
- capability acceptance passes for mandate ownership
- runtime-selection test still fails or remains pending until facts injection is restored in Task 5

**Step 6: Commit**

```bash
git add src/agents/contracts/content/capability-listing.mandate.md src/agents/skills/builtin/capability/index.ts src/__tests__/acceptance/capability-listing.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/helpers/runtimeSelectionFactory.ts
git commit -m "refactor: give capability listing a single mandate owner"
```

## Task 5: Restore Capability Evidence Enrichment Without Re-Fragging Ownership

**Files:**
- Modify: `src/agents/runtime/types.ts`
- Modify: `src/agents/runtime/RuntimeSelection.ts`
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/__tests__/fixtures/approved/capability-listing-turn.json`
- Modify: `src/__tests__/fixtures/approved/capability-listing-en-turn.json`

**Step 1: Write the failing runtime test for evidence enrichment**

In `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`, add or restore:

```ts
it('capability listing uses capability_report to enrich model input with facts, not to own prose behavior', () => {
  const selection = resolveRuntimeSelection(/* existing capability analysis input */);
  expect(selection.deterministicRenderer).toBe('capability_report');
  expect(selection.policyFlags.requiresCapabilityEvidence).toBe(true);
});
```

**Step 2: Reintroduce `capability_report` as an evidence-enrichment renderer**

Update `src/agents/runtime/types.ts` to restore:

```ts
export const DETERMINISTIC_RENDERERS = [
  'none',
  'capability_report',
  'mixed_intent_clarification',
] as const;
```

Update `src/agents/runtime/RuntimeSelection.ts`:

In `resolveDeterministicRenderer`:
```ts
if (analysis.capabilityListRequest) {
  return 'capability_report';
}
```

In `resolvePolicyFlags`:
```ts
const requiresCapabilityEvidence = input.deterministicRenderer === 'capability_report';
```

**Step 3: Reintroduce only the facts payload in `PortfolioAgent`**

In `src/agents/PortfolioAgent.ts`, restore capability facts injection but do not make it the sole owner of prose instructions:

```ts
if (input.runtimeSelection.deterministicRenderer === 'capability_report') {
  const capabilityFacts = renderCapabilityFacts({
    runtimeSelection: input.runtimeSelection,
  });

  items.push({
    type: 'message',
    role: 'system',
    content: `CAPABILITY_FACTS\n${capabilityFacts}`,
  } as AgentInputItem);
}
```

Do **not** re-add a second prose mandate here. ACTIVE_SKILL now owns the prose contract from Task 4.

**Step 4: Update approved fixtures**

Modify:
- `src/__tests__/fixtures/approved/capability-listing-turn.json`
- `src/__tests__/fixtures/approved/capability-listing-en-turn.json`

so they include:
- `deterministicRenderer: "capability_report"`
- `compiledContracts` with the capability ACTIVE_SKILL mandate in the contract string
- separate `CAPABILITY_FACTS` system item

**Step 5: Run the targeted tests**

Run:

```bash
pnpm test -- src/__tests__/agents/runtime/RuntimeSelection.spec.ts
pnpm test -- src/__tests__/acceptance/capability-listing.spec.ts
```

Expected:
- both pass
- capability turns are grounded again

**Step 6: Commit**

```bash
git add src/agents/runtime/types.ts src/agents/runtime/RuntimeSelection.ts src/agents/PortfolioAgent.ts src/__tests__/fixtures/approved/capability-listing-turn.json src/__tests__/fixtures/approved/capability-listing-en-turn.json
git commit -m "fix: restore grounded capability evidence enrichment"
```

## Task 6: Finish Fixture Parity and End-to-End Verification

**Files:**
- Modify: `src/__tests__/fixtures/approved/capability-listing-es-turn.json`
- Modify: `src/__tests__/fixtures/runtime-turn.schema.spec.ts`
- Modify: `src/__tests__/acceptance/social-opening-composition.spec.ts`
- Modify: `src/__tests__/integration/agent-runtime.spec.ts`
- Modify: `docs/plans/2026-04-07-kai-feedback-remediation-sequence.md`

**Step 1: Bring the remaining locale fixture back into parity**

Update `src/__tests__/fixtures/approved/capability-listing-es-turn.json` with the same `capability_report` + `CAPABILITY_FACTS` structure used in the PT/EN fixtures.

**Step 2: Tighten the runtime-turn schema spec**

Make `src/__tests__/fixtures/runtime-turn.schema.spec.ts` assert that:
- social-opening fixture parses
- capability-report fixtures require aligned renderer summaries
- compiled contracts and extra system items remain internally consistent

**Step 3: Add one integration-level pipeline assertion**

In `src/__tests__/integration/agent-runtime.spec.ts`, add a pipeline test that wires the real `preparePortfolioSession` flow (mocking only the LLM call and external services):

```ts
it('composes first-turn social opening with grounded capability answer in the prompt assembly', async () => {
  // Arrange: empty conversation history, acknowledged user profile
  // Act: run preparePortfolioSession + buildPreInputItems
  // Assert:
  //   - socialOpeningInstruction is present in pre-input items
  //   - onboardingSystemInstruction is null (acknowledged user)
  //   - capability facts are present when capability skill is resolved
  //   - no keyword/regex detection logic was invoked
});
```

Flesh out the full test body.

**Step 4: Update the earlier remediation plan with the final architecture choice**

Append a note to `docs/plans/2026-04-07-kai-feedback-remediation-sequence.md`:
- first-contact now derived from real history + persistent `greeted_at` fallback
- social opening is compositional and LLM-native (no greeting regex)
- `OnboardingBootstrapPolicy` and `SocialOpeningPolicy` are mutually exclusive
- capability prose owned by ACTIVE_SKILL
- capability facts owned by enrichment renderer

**Step 5: Run the focused verification suite**

Run:

```bash
pnpm test -- src/__tests__/acceptance/onboarding-warmth.spec.ts
pnpm test -- src/__tests__/acceptance/capability-listing.spec.ts
pnpm test -- src/__tests__/acceptance/social-opening-composition.spec.ts
pnpm test -- src/__tests__/integration/agent-runtime.spec.ts
npx tsc --noEmit
pnpm build
```

Expected:
- all targeted tests PASS
- TypeScript exits 0
- build exits 0

**Step 6: Commit**

```bash
git add src/__tests__/fixtures/approved/capability-listing-es-turn.json src/__tests__/fixtures/runtime-turn.schema.spec.ts src/__tests__/acceptance/social-opening-composition.spec.ts src/__tests__/integration/agent-runtime.spec.ts docs/plans/2026-04-07-kai-feedback-remediation-sequence.md
git commit -m "test: verify conversational ux contract stabilization"
```

## Task 7: Fresh-Eyes Review and Scope Decision for Any Further Work

**Files:**
- Modify: `docs/plans/2026-04-08-conversational-ux-contract-stabilization.md`

**Step 1: Read the changed prompt/runtime files top-down**

Review:
- `src/agents/PortfolioAgent.ts`
- `src/agents/orchestration/OnboardingBootstrapPolicy.ts`
- `src/agents/orchestration/ConversationTurnSignals.ts`
- `src/agents/orchestration/SocialOpeningPolicy.ts`
- `src/agents/runtime/RuntimeSelection.ts`
- `src/agents/prompts/content/whatsapp.portfolio.instructions.md`

Do not edit yet. Confirm:
- no duplicate state sources
- no regex or keyword detection for social/greeting behavior
- `OnboardingBootstrapPolicy` and `SocialOpeningPolicy` are mutually exclusive
- no extra prose owner for capability turns
- `greeted_at` is persisted correctly after first greeting

**Step 2: Record any remaining gaps**

If remaining issues are limited to mixed-intent composition such as:
- thanks + task
- apology + task
- resume-after-gap + task

then note them as a separate follow-up. Do **not** broaden this implementation into a general router rewrite.

**Step 3: Amend this plan document with post-implementation notes only if needed**

Add a short "Follow-up candidates" section to this same plan if and only if execution revealed a real gap.

**Step 4: Final verification rerun**

Run:

```bash
npx tsc --noEmit
pnpm build
```

Expected:
- both still PASS after the fresh-eyes pass

**Step 5: Commit**

```bash
git add docs/plans/2026-04-08-conversational-ux-contract-stabilization.md
git commit -m "docs: record follow-up scope after ux contract stabilization"
```

## Notes for the Implementer

1. **No keyword matching for social behavior.** The LLM reads the user's message directly. No `hasGreetingLead`, no greeting regex, no phrasal classifiers. If you're tempted to detect "bom dia" or "olá" in code, stop — that's the LLM's job.
2. **Mutual exclusion.** `OnboardingBootstrapPolicy` and `SocialOpeningPolicy` must never both inject warmth on the same turn. The check is simple: if `onboardingBootstrap.systemInstruction !== null`, don't call `SocialOpeningPolicy`.
3. **Persistent fallback.** `profile.meta.greeted_at` prevents the "Groundhog Day" bug where history truncation causes re-introduction. Set it after the first successful greeting, check it before deriving `isFirstAssistantReply`.
4. **One-shot limiter.** Every social-opening instruction must include "Do this only in this response." to prevent the model from persisting warmth across turns.
5. **Keep DRY.** Do not duplicate "be warm" rules across shell, bootstrap, renderer, and skill.
6. **Keep YAGNI.** No persisted `relationship_phase` state machine. `ConversationTurnSignals` has exactly one field: `isFirstAssistantReply`. Do not add more without a separate plan.
7. **Use TDD.** Every new behavior starts with a failing test. But test the pipeline, not the fixture content.
8. Keep commit boundaries exactly aligned to the tasks above.
9. If Task 4 reveals the current builtin mandate loader is too limited for the new capability mandate path, fix that loader in a separate micro-task before proceeding.

## Post-Implementation Notes (2026-04-08)

All 7 tasks completed. Key architectural decisions made during implementation:

1. **`profile.session.sessionId` replaced entirely** — the new `isFirstAssistantReply` signal is derived from real history + `profile.meta.greeted_at` fallback. The old sessionId skip condition in `OnboardingBootstrapPolicy` was removed.

2. **`greeted_at` persistence** — persisted in `persistPortfolioExecution` after a successful first assistant reply. Uses ISO string format matching existing `onboarding_acknowledged_at` pattern.

3. **Mutual exclusion is structural** — `OnboardingBootstrapPolicy` returns a non-null instruction only for truly new users (null profile or clinic-seed). `SocialOpeningPolicy` returns null whenever bootstrap is active (`onboardingBootstrap.systemInstruction !== null`). No overlap possible.

4. **`ConversationTurnSignals` has exactly one field** — `isFirstAssistantReply`. No `relationship_phase`, no state machine. Future signals require a separate plan.

5. **Social opening is one-shot** — the instruction explicitly says "Do this only in this response." The LLM handles all social/greeting dynamics natively.

6. **Capability prose ownership** — moved from renderer-only glue (`buildCapabilityReportContract` inline) to `src/agents/contracts/content/capability-listing.mandate.md`, loaded via `CAPABILITY_SKILL.mandateFile`. Capability facts remain in the `capability_report` renderer enrichment path.

7. **TS type workaround** — `deriveConversationTurnSignals` accepts a widened `priorItems` type (`{ type?: string; role: string; content?: unknown }[]`) to handle the external `AgentInputItem` SDK type. The cast `as unknown as ...` at the call site in `PortfolioAgent.ts` makes the intent explicit.

## Follow-Up Candidates (Out of Scope)

1. **PortfolioAgent extraction** — The file is 1937 lines. This plan adds ~15 lines net. A proper extraction of warmth/greeting logic into a `ConversationOrchestrator` is valuable but separate work.
2. **Co-locating mandate files** — Moving `capability-listing.mandate.md` closer to the skill definition (e.g., `skills/builtin/capability/content/`) would improve discoverability but is a non-functional change.
3. **ConversationTurnSignals ceiling doc** — Adding a `scope` doc to prevent the signals abstraction from growing into a state machine. Worth doing if more signals are ever proposed.
