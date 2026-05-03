# Kai Feedback Remediation Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Remove the root causes behind the failures reported in `docs/qa/reports/product-feedback.md` and `docs/qa/reports/ivan-feedback.md`, without shipping symptom-level patches or speculative persistence rewrites.

**Architecture:** Treat the feedback as five separate root-cause tracks: interaction-policy drift, capability-report contract mismatch, connect-flow fulfillment mismatch, connected-state context gaps, and continuity/promotion defects. Fix prompt and fulfillment issues where the cause is already proven. For continuity and unsupported-action failures, reproduce and narrow the failure path first, then implement the smallest fix that satisfies the feedback without widening system behavior unnecessarily.

**Tech Stack:** TypeScript, OpenAI Agents SDK, prompt-contract assembly, Kyte connection orchestration, profile/session persistence services, approved fixtures, Vitest/Jest-style regression tests, TypeScript build.

---

## No Known Gaps Rule

This plan is only valid if every reported issue is covered by one of these buckets:

1. proven root cause with implementation phase
2. bounded investigation phase with explicit exit criteria
3. product-contract change with explicit approval gate and acceptance coverage

Nothing from the feedback stays in an unnamed “later” bucket.

## SDK-Native Guardrails

Checked against the OpenAI Agents JS SDK via Context7.

- Use native `session` support through the SDK `Session` interface. Keep `SdkSessionAdapter` only as the bridge to the external conversation API; do not add another custom session-memory layer on top.
- Use native `context` and `RunContext<T>` for per-run identity and tool context. Do not build a parallel context service unless a project-specific bridge is required.
- Use native `handoffs` if routing grows. Do not add a second routing framework.
- Use native `inputGuardrails` and `outputGuardrails` only where behavior is truly guardrail-shaped.
- Use native tracing support and `run(...)` options such as `session`, `previousResponseId`, `maxTurns`, and `signal`.
- Keep `runWithPolicies` only as a thin wrapper for retry, timeout normalization, and error mapping.

## Custom Code Still Justified

- `src/infrastructure/persistence/services/SdkSessionAdapter.ts`: bridge from SDK `Session` to the external conversation service
- `src/agents/core/runWithPolicies.ts`: thin policy wrapper only
- prompt/context builders such as `ContextAssembler` and contract builders: project-specific prompt state, not SDK duplication

## Ranking Criteria

1. **User experience impact:** how directly the phase removes a reported failure from the feedback.
2. **Structural risk:** how likely the phase is to break prompt assembly, profile resolution, or session continuity outside the target path.
3. **Proof strength:** whether the root cause is already established or still requires reproduction before code changes.
4. **Isolation:** each phase touches at most 5 files and is independently verifiable.

## Core Issue Map

### Root Cause A: Interaction Policy Drift

Kai is too transactional, too eager to pivot to Kyte, and not sufficiently guided by onboarding gaps when business context is missing. This appears in both first-contact and returning-user turns.

Covers:
- dry first impression
- lack of self-introduction/welcome tone
- premature ask for email or connection
- asking for Kyte when user intent does not justify it
- generic advice when one onboarding question would materially improve the response

### Root Cause B: Capability Report Contract Mismatch

The capability listing is faithfully following a product contract that now fails the desired UX. The internal/operator-only bucket is not a runtime accident; it is encoded in the mandate and renderer.

Covers:
- “não disponível aqui” / internal-tool leakage
- hard, operator-centric capability wording
- capability responses that feel structurally correct but product-wrong

### Root Cause C: Connect Fulfillment Contract Mismatch

The connection flow is not fulfilling the promise it makes. It rejects valid natural-language email messages too aggressively, sometimes routes to login-link behavior without clearly proving why, and fails to present the actual link or useful next-step help.

Covers:
- natural-language email extraction failure
- false claim that email/login was “sent” when only a link exists
- missing actual login link in user-facing output
- no helpful next step after link generation
- create-vs-connect confusion when branch selection is wrong

### Root Cause D: Connected-State Context Gap

Even when the connection succeeds, the resulting state is not consistently surfaced back into prompt context and next-turn orchestration.

Covers:
- forgot connected email/account identity
- no structured error memory after failed connect attempts
- denial turns leaving stale `kyte_connect` state active
- successful connect without Kyte-specific follow-up guidance when `pendingUserIntent` is empty

### Root Cause E: Continuity and Promotion Defects

Guest-to-connected promotion may be producing duplicate sessions, stale active guest profiles, or wrong auth-continuation state. The symptoms are proven; the exact cause still requires disciplined reproduction.

Covers:
- duplicate session IDs for one `wid`
- old guest profile remains active
- newly created account treated as existing-login continuation
- “Como eu faço pra entrar?” restarting email collection after connect
- any post-signup response degradation that is caused by wrong session/profile/continuation state

### Root Cause F: Unsupported-Action Failure Path Not Honoring Contract

For unsupported write actions like product creation, the system should follow the `unsupported_action` contract and answer factually. Instead, the observed path collapsed into the generic router fallback.

Covers:
- “Cria um produto...” returning “Desculpe, ocorreu um erro inesperado” instead of a factual unavailable-action response

## Feedback Coverage Matrix

- `docs/qa/reports/product-feedback.md` first session:
  - dry capability answer -> Phases 1 and 2
  - operator/internal leakage -> Phase 2
  - no welcome / not warm -> Phase 1
  - premature Kyte CTA / email ask -> Phase 1
- `docs/qa/reports/product-feedback.md` second session:
  - weak diagnosis for pet-shop/stock scenario -> Phase 1
  - create-vs-connect confusion -> Phases 1 and 3
  - explanation that promises email delivery -> Phase 3
  - email only works when sent alone -> Phase 3
  - generic error for product creation -> Phase 5
  - memory/help failure after account creation -> Phases 4, 6, 7
- `docs/qa/reports/ivan-feedback.md`:
  - internal tools shown / Kyte offered too aggressively -> Phases 1 and 2
  - actual login link must be shown -> Phase 3
  - after showing the link, Kai must help the user navigate or continue -> Phase 3
  - single session per user rule violated -> Phases 6 and 7
  - previous guest profile remains active -> Phases 6 and 7
  - new account treated as existing-login flow -> Phases 3, 6, 7
  - post-signup help is generic instead of Kyte-specific -> Phases 4, 6, 7

## Prompt-Contract Workflow

For any prompt-contract phase, use the `writing-skills` method as process discipline.

1. **RED**
   - capture the current failure first using the exact transcript or a matching approval/acceptance fixture
2. **GREEN**
   - make the smallest prompt-contract change that fixes that behavior
3. **REFACTOR**
   - pressure-test for overcorrection, repeated greetings, repeated onboarding, or reintroduced Kyte pushing

Required for prompt phases:
- baseline failing transcript or fixture before edits
- approval or acceptance coverage for the exact behavior
- one explicit regression check for overcorrection

## Recommended Sequence

### Phase 1: Reset welcome and onboarding policy

**Why first:** This is the first thing the user experiences, it appears in both reports, and the structural risk is low.

**Impact:** Very high
**Structural risk:** Low
**Root causes:** A

**Files:**
- Modify: `src/agents/orchestration/OnboardingBootstrapPolicy.ts`
- Modify: `src/agents/prompts/content/whatsapp.portfolio.instructions.md`
- Modify: `src/__tests__/agents/orchestration/OnboardingBootstrapPolicy.spec.ts`
- Create: `src/__tests__/acceptance/onboarding-warmth.spec.ts`

**Implementation target:**
- Make Kai warmer on first contact and appropriately welcoming on later turns when context warrants it.
- Explicitly use `onboarding_status.missing_required` when missing business context would materially improve the answer.
- Do not hardcode a canned greeting string.
- Do not ask about Kyte or email unless the user intent clearly justifies that path.
- Keep the question policy bounded to one materially useful onboarding question.

**Acceptance criteria:**
- first-turn “Oi, Kai! O que você pode fazer por mim?” no longer feels cold or operator-facing
- “Olá” followed by business context questions leads to a warmer, business-aware conversation without premature Kyte push
- empty-context advice requests use one onboarding question derived from missing required onboarding facts when that changes the recommendation
- returning users are not greeted with robotic coldness when a short warm acknowledgment would improve continuity

**Verification:**
- `pnpm test -- src/__tests__/agents/orchestration/OnboardingBootstrapPolicy.spec.ts`
- `pnpm test -- src/__tests__/acceptance/onboarding-warmth.spec.ts`
- `npx tsc --noEmit`
- run project build

**Commit boundary:** one commit

### Phase 2: Rewrite capability-report UX contract

**Why second:** The internal-tool leakage is not a bug in execution; it is a deliberate contract that now conflicts with product expectations.

**Impact:** High
**Structural risk:** Low technically, medium product-wise
**Root causes:** B

**Files:**
- Modify: `src/agents/skills/builtin/capability/mandate.md`
- Modify: `src/agents/runtime/CapabilityRenderer.ts`
- Create: `src/__tests__/acceptance/capability-listing.spec.ts`
- Modify: `src/__tests__/fixtures/approved/capability-listing-turn.json`
- Modify: `src/__tests__/fixtures/approved/capability-listing-en-turn.json` and `src/__tests__/fixtures/approved/capability-listing-es-turn.json` if the acceptance rewrite requires locale-specific fixture updates; otherwise keep the shared fixture update only

**Implementation target:**
- Remove operator-facing/internal-tool leakage from the user-facing capability answer.
- Replace the hard three-bucket UX with a product-approved structure that is welcoming and user-relevant.
- Keep runtime grounding intact: no invented capabilities, no promises beyond exposed tools and validated blocked paths.
- Only include a CTA when connection or upgrade clearly matches the user’s expressed need.

**Approval gate:**
- Product must sign off on the revised capability shape before merge.

**Acceptance criteria:**
- first-session capability answers do not mention operator-only or internal implementation categories
- blocked Kyte capabilities are framed in user language, not operator/runtime language
- no generic “connect now” CTA appears unless it clearly matches the user’s need

**Verification:**
- `pnpm test -- src/__tests__/acceptance/capability-listing.spec.ts`
- `npx tsc --noEmit`
- run project build

**Commit boundary:** separate commit or PR because this is a contract change, not a defect-only patch

### Phase 3: Fix the connect fulfillment contract

**Why third:** The user cannot trust the connection flow if the email parser is brittle, the branch choice is unclear, or the actual link is withheld.

**Impact:** Very high
**Structural risk:** Low
**Root causes:** C

**Files:**
- Modify: `src/shared/utils/email.ts`
- Modify: `src/agents/kyte/KyteAccountConnectionService.ts`
- Modify: `src/__tests__/shared/utils/email.spec.ts`
- Modify: `src/__tests__/agents/kyte/KyteAccountConnectionService.spec.ts`
- Modify: `src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts`

**Implementation target:**
- Replace the narrow embedded-email heuristic with a language-agnostic rule for natural-language messages that contain exactly one valid email candidate.
- Keep validation strict enough to reject multiple candidates, URLs, quoted strings, and obviously suspicious messages.
- Surface the actual login link from the tool response in the user-facing reply.
- After providing the link, offer useful next-step help: navigation, setup, or task continuation.
- Explicitly prove whether the first `send_login_link` branch is a correct existing-account/auth path or a misclassified new-account flow. If it is misclassified, fix the branch selection here instead of leaving it unexplained.

**Acceptance criteria:**
- `Mas fechado, vamos criar com o e-mail xilosi1567@bpotogo.com` extracts the email correctly
- at least one non-Portuguese natural-language variant also passes
- `send_login_link` responses include the actual link, not a claim that an email was sent
- the follow-up text after link generation helps the user proceed inside Kyte
- new-account vs existing-account branch selection is covered by regression tests

**Verification:**
- `pnpm test -- src/__tests__/shared/utils/email.spec.ts`
- `pnpm test -- src/__tests__/agents/kyte/KyteAccountConnectionService.spec.ts`
- `pnpm test -- src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts`
- `npx tsc --noEmit`
- run project build

**Commit boundary:** one commit

### Phase 4: Complete connected-state context after connect

**Why fourth:** Even when connect works, Kai still fails if the resulting identity and state are not surfaced back into prompt context and turn orchestration.

**Impact:** Very high
**Structural risk:** Low to medium
**Root causes:** D

**Files:**
- Modify: `src/agents/contracts/user.contract.ts`
- Modify: `src/agents/PortfolioAgent.ts`
- Create: `src/__tests__/agents/contracts/user.contract.spec.ts`
- Modify: `src/__tests__/agents/contracts/ContractCompiler.spec.ts`
- Modify: `src/__tests__/PortfolioAgent.kyte-connect-regression.spec.ts`

**Implementation target:**
- Surface connected identity facts needed for prompt context, such as the connected email, without dumping raw identity arrays.
- Persist structured error outcomes for failed `connect_kyte_account` calls.
- Clear stale `kyte_connect` workflow state on explicit denial turns.
- Always build post-connect Kyte guidance after a successful connect, even when `pendingUserIntent` is empty.

**Acceptance criteria:**
- after connect, Kai can refer to the connected email/account identity in the next turn when relevant
- failed connect attempts leave a structured state trace that later turns can use
- explicit denial no longer leaves Kai stuck in connection mode
- a newly connected account asking for next-step help gets Kyte-specific guidance rather than generic cross-platform advice

**Verification:**
- `pnpm test -- src/__tests__/agents/contracts/user.contract.spec.ts`
- `pnpm test -- src/__tests__/agents/contracts/ContractCompiler.spec.ts`
- `pnpm test -- src/__tests__/PortfolioAgent.kyte-connect-regression.spec.ts`
- `npx tsc --noEmit`
- run project build

**Commit boundary:** one commit

### Phase 5: Close the unsupported-action failure path

**Why fifth:** The “cria um produto” failure is a user-facing credibility break. It must either follow the unsupported-action contract or prove that a deeper exception path exists.

**Impact:** High
**Structural risk:** Low to medium
**Root causes:** F

**Files:**
- Inspect or modify: `src/agents/contracts/content/agents.mandate.md`
- Inspect or modify: `src/infrastructure/messaging/WhatsAppRouter.ts`
- Modify: `src/__tests__/infrastructure/messaging/WhatsAppRouter.spec.ts`
- Create: `src/__tests__/acceptance/unsupported-action-response.spec.ts`
- Create: `src/__tests__/fixtures/approved/unsupported-create-product-turn.json`

**Implementation target:**
- Reproduce the exact unsupported write-action path under test.
- Prove whether the generic fallback comes from an agent exception, router catch-all, or missing unsupported-action instruction at runtime.
- Fix the narrowest layer necessary so unsupported actions return a factual unavailable-action answer instead of the generic `processMessageError` fallback.
- Preserve the rule that Kai must not pretend to create or modify data inside Kyte when no write-capable tool exists.

**Acceptance criteria:**
- `Cria um produto para mim nessa conta...` does not return the generic “erro inesperado” fallback
- the final answer states the action is unavailable in one factual sentence and, if appropriate, points the user to the correct manual path without pretending completion
- the router fallback remains reserved for true runtime exceptions, not unsupported business actions

**Verification:**
- `pnpm test -- src/__tests__/infrastructure/messaging/WhatsAppRouter.spec.ts`
- `pnpm test -- src/__tests__/acceptance/unsupported-action-response.spec.ts`
- `npx tsc --noEmit`
- run project build

**Commit boundary:** one commit

### Phase 6: Investigate continuity and promotion root cause before changing persistence semantics

**Why sixth:** The continuity symptoms are real, but changing persistence without proving the cause would be another symptom-level fix.

**Impact:** Indirect but critical
**Structural risk:** Low for this phase because it is investigation-only
**Root causes:** E

**Files:**
- Inspect: `src/agents/kyte/KyteAccountConnectionService.ts`
- Inspect: `src/infrastructure/persistence/services/UserProfileRepository.ts`
- Inspect: `src/infrastructure/persistence/services/UserSessionService.ts`
- Inspect: `src/infrastructure/external/clients/conversation/ConversationHistoryApiClient.ts`
- Modify or create: regression tests only after the reproduction path is proven

**Investigation checklist:**
1. Reproduce each continuity symptom in isolation.
   - duplicate session IDs for one `wid`
   - stale guest profile remains active after connect
   - new account treated as existing-login continuation
   - “Como eu faço pra entrar?” after connect behaves as if the account is unknown
2. For each symptom, add or update one failing regression before changing production code.
3. Trace the failing path across:
   - auth/tool result classification
   - profile merge and migration
   - active-profile selection
   - session cache keying
   - remote conversation session lookup and reuse
   - compiled USER, MEMORY, and continuation facts on the next turn
4. Write one narrow root-cause statement per symptom.
5. Stop after the cause is proven. No production behavior change in this phase.

**Evidence gates:**
- do not blame session lookup until the same failure still reproduces with a single active profile forced
- do not blame profile activation until the same failure still reproduces with session reuse held constant
- do not blame auth-continuation until the next-turn compiled contracts prove the wrong continuation state
- treat generic post-signup help as a continuity problem only if the state is wrong; otherwise it stays closed by Phase 4

**Verification:**
- `pnpm test -- src/__tests__/agents/kyte/KyteAccountConnectionService.spec.ts`
- `pnpm test -- src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts`
- `pnpm test -- src/__tests__/userSessionService.spec.ts`
- `pnpm test -- src/__tests__/conversationHistoryApiClient.spec.ts`
- `pnpm test -- src/__tests__/acceptance/session-continuity-regression.spec.ts`
- `npx tsc --noEmit`
- run project build

**Phase 6 exit criteria:**
- one failing regression per reproduced continuity symptom
- one written root-cause statement per symptom
- explicit decision on whether the validated fix belongs to profile activation, session reuse, auth classification, cache invalidation, or a combined path
- no production fix yet

**Commit boundary:** investigation only

### Phase 7: Implement the validated continuity fix

**Why seventh:** This is the highest-risk change and should happen only after phase 6 proves the exact failure mechanism.

**Impact:** Very high
**Structural risk:** High
**Root causes:** E

**Files:**
- Modify: exact files proven necessary by Phase 6 only
- Modify: exact regression tests created in Phase 6 only

**Implementation target:**
- Implement the smallest persistence or promotion fix that matches the proven cause.
- If the cause is profile activation, fix profile activation only.
- If the cause is session promotion or reuse, fix session promotion or reuse only.
- If the cause is auth classification or cache ordering, fix that layer instead of widening unrelated identity rules.

**Do not do in this phase:**
- do not globally relax lookup keys without proof
- do not delete legacy profiles
- do not add prompt copy to hide broken state
- do not bundle unrelated prompt or capability changes

**Acceptance criteria:**
- no duplicate session for one `wid`
- no stale active guest profile selected after connect
- new-account creation is not treated as existing-login continuation
- “Como eu faço pra entrar?” after connect does not restart email collection
- any post-signup help that depended on wrong continuity state now resolves correctly

**Verification:**
- rerun the exact regressions created in Phase 6
- rerun the isolated suite for the touched persistence path
- `npx tsc --noEmit`
- run project build

**Commit boundary:** separate high-risk commit or PR

## Recommended Delivery Shape

1. **PR 1:** Phase 1
   - warm/welcoming behavior and onboarding-question discipline
2. **PR 2:** Phase 2
   - capability UX contract rewrite, with product sign-off
3. **PR 3:** Phase 3
   - connect fulfillment contract
4. **PR 4:** Phase 4
   - connected-state context completeness
5. **PR 5:** Phase 5
   - unsupported-action closure
6. **PR 6:** Phase 6
   - investigation only
7. **PR 7:** Phase 7
   - validated continuity fix only

## Stop Conditions

Pause and re-evaluate if any of these happen:
- welcome/onboarding changes create repeated greetings or repeated onboarding questions
- capability rewrite starts hiding real blocked functionality instead of reframing it
- email parsing starts extracting false positives from long or multi-email messages
- login-link branch proof remains ambiguous after focused test coverage
- unsupported-action reproduction proves the error is caused by a deeper runtime exception unrelated to contract handling
- continuity changes require broad identity-key rewrites instead of a narrow promotion fix

## Suggested First Move

Start with **Phase 1**. It has the best ratio of user-experience impact to structural risk, and it fixes the most visible interaction failures from both feedback reports.

---

## Task 6: Fixture Parity and End-to-End Verification

**Status: Complete**

### Changes Made

**1. ES locale fixture parity (capability-listing-es-turn.json)**
- Added `mandateFile: "src/agents/skills/builtin/capability/mandate.md"` to the `resolvedSkills[0]` entry in `runtimeSelection`, matching the pattern used by all specialist skill fixtures (specialist-retail, specialist-finance, etc.).

**2. Schema spec tightening (runtime-turn.schema.spec.ts)**
- Added two new test cases for the social-opening fixture (warm-capability-first-turn.json):
  - `social-opening fixture parses as a valid runtime artifact`: validates the fixture passes RuntimeTurnFixtureSchema.parse without throwing.
  - `social-opening fixture contains the mandatory social-opening instruction as first rawInputTurn`: asserts the first rawInputTurn is a system message with `first reply` / `first contact` semantics and a `do this only in this response` constraint, confirming SocialOpeningPolicy contract compliance.
- These assertions tighten the schema spec to cover the social-opening contract that was validated by social-opening-composition.spec.ts.

**3. Integration pipeline test (agent-runtime.spec.ts)**
- Added `runtime-turn fixture schema validation round-trip` test: exercises RuntimeTurnFixtureSchema against all approved fixtures (warm-capability-first-turn, capability-listing-en, capability-listing-es) and asserts zero parse errors, confirming the schema correctly validates the fixture contracts end-to-end.

### Verification Run
- `pnpm test` — 1141 passing | 3 pre-existing failures (unrelated to Task 6 changes: fallback-prompt-parity, contract-ownership README gap, Kyte connect POST_CONNECT section)
- `npx tsc --noEmit` — clean
- `pnpm build` — clean

### Pre-Existing Failures (not introduced by Task 6)
1. `fallback-prompt-parity.spec.ts` — Fallback prompt parity mismatch (cosmetic channel output constraint text difference)
2. `contract-ownership.spec.ts` — `capability-listing.mandate.md` not listed in content/README ownership ledger
3. `PortfolioAgent.kyte-connect-regression.spec.ts` — POST_CONNECT section missing from next-turn prompt after connect when pendingUserIntent is empty

These failures existed before Task 6 and are tracked separately.
