# Systematic Debug Recovery Plan (Contracts + Auth + Skills)

Date: 2026-03-24
Owner: Kai runtime
Status: Investigation complete, implementation pending

## Scope

This plan addresses the regressions observed in live dev-terminal tests:

1. Kyte/JTBD auth flow is not reliably triggered or maintained after first turn.
2. Email follow-up does not keep connect flow alive.
3. Kai capability-listing requests (for example, "liste suas skills") return invented capability text instead of deterministic runtime capability output.
4. Agent claims side effects (saved/created/configured) without deterministic tool proof.
5. Skill authoring tools fail with invalid function schema.
6. Dev-terminal `user <id>` command behaves inconsistently at top prompt.
7. Startup auth probe shows repeated `Invalid Wid` retries for generated IDs.
8. Account-link requests ("me passe o link para criar conta") can receive hallucinated/non-deterministic responses when connect tool is not invoked.
9. Agent hallucinates unsupported operational actions ("criar loja de teste", "adicionar produtos", "configurar PDV") even though no such tools exist.
10. Conversation quality degrades into forced binary prompts (yes/no style) without a natural conversational policy.

## Phase 1: Evidence (Root Cause, No Fix Guessing)

The following problem dossiers are intentionally detailed. Each one includes:

1. What was observed in live runs.
2. What the expected contract behavior was.
3. The exact code path that produced the mismatch.
4. Why the mismatch happened mechanistically.
5. Blast radius and risk.

### Problem A (Critical): Kyte/JTBD auth trigger is fragile and flow state collapses after the first turn

Observed live behavior:
- User asks for a Kyte-relevant objective (`pedidos online + pdv`).
- Turn 1 has Kyte gate context and Kyte-specific clarification skill.
- Turn 2 and onward lose Kyte gate context when user provides short follow-up details.
- Agent then falls back to generic advisory talk, without deterministic Kyte action path.

Expected behavior:
- Once a Kyte-denied or Kyte-clarify flow is open, follow-up turns should remain inside a deterministic Kyte flow until resolved or explicitly abandoned.
- Tool surface should preserve continuity needed to complete the flow.
- JTBD phrasing like "sistema de pedidos online com pdv" should reliably activate/continue the auth/connect path when account access is required.

Code evidence:
- Kyte bundle inclusion is stateless and only checks current-turn gate:
  - `src/tools/portfolio/runtimeBundles.ts:25`
- Gate resolver runs only against current user message:
  - `src/agents/kyte/KyteGateResolver.ts:29`
- Pending intent is persisted only in narrow condition (`action && denied`):
  - `src/agents/kyte/KyteGateResolver.ts:60`
- Skill resolution prioritizes latest message over pending flow state:
  - `src/agents/PortfolioAgent.ts:881`
- Intent mode classification can mark mixed "how/what + activate/use" wording as ambiguous:
  - `src/agents/kyte/KyteFeatureIntentResolver.ts:65-73`
- Clarify skill blocks connect/upgrade until intent is reclassified:
  - `src/agents/skills/builtin/kyte.ts:72-90`

Mechanism:
- On Turn 1, gate exists, so Kyte bundle is exposed.
- On Turn 2, follow-up text often lacks taxonomy hit; gate becomes null.
- Bundle resolver removes Kyte tools.
- Skill resolver sees no active Kyte runtime condition and returns no Kyte skills.
- Model is left with `core` tools only and starts improvising.

Reproduction trace (resolver-level):
- `estou precisano de um sistema de pedidos online com pdv.` -> gate=`online_catalog_orders`, mode=`ambiguous`, bundles=`core+kyte`, skills=`kyte_feature_intent_clarify`.
- `Sim! Eu uso whatsapp, balcao, venda presencial.` -> gate=`null`, bundles=`core`, skills=`[]`.
- `que fluxo de pedidos?...` -> gate=`null`, bundles=`core`, skills=`[]`.

Contract/principle violated:
- Violates "continuity owned by runtime state" goal of contract-first flow.
- Violates deterministic gating continuity for multi-turn slot-filling.

Blast radius:
- Any Kyte intent requiring more than one user turn is unstable.
- Increases hallucination risk due to missing action tools on follow-up turns.
- Directly matches the reported "auth not being triggered when jobs-to-be-done are presented" symptom.

### Problem B (Critical): Email follow-up loses `connect_kyte_account` path

Observed live behavior:
- Agent asks for email to connect/create account.
- User provides email.
- Next turn no longer has Kyte bundle; connect action may not be callable.
- Agent can become contradictory ("I saved email" / "I cannot create account here").

Expected behavior:
- If flow state is "awaiting email for connect", the email response must keep connect tools available and trigger deterministic connect step.

Code evidence:
- Connect tool only appears in Kyte bundle:
  - `src/tools/portfolio/constants.ts:12`
- Kyte bundle removal on non-matching follow-up:
  - `src/tools/portfolio/runtimeBundles.ts:25`

Mechanism:
- Turn N opens connect path.
- Turn N+1 email text does not necessarily map to Kyte taxonomy term.
- Gate drops to null, bundle drops to core, connect tool disappears.

Reproduction trace:
- `quero ativar pedidos online no catálogo` -> bundles=`core+kyte`, skill=`kyte_feature_access_connect`.
- `meu email é ...` -> gate=`null`, bundles=`core`, skills=`[]`.

Contract/principle violated:
- Violates "smallest next deterministic step" rule for connect skill.
- Breaks promised replay/continuity semantics for auth progression.

Blast radius:
- Blocks account connection funnel completion.
- Produces user-visible contradictions in auth onboarding.

### Problem B2 (Critical): Account-link requests become non-deterministic when connect tool is not called

Observed live behavior:
- User asks for account creation/access link.
- Agent can answer with inconsistent text instead of deterministic login-link response.

Expected behavior:
- When link is required, flow must call `connect_kyte_account` and use deterministic link-reply precedence.

Code evidence:
- Tool contract explicitly supports login-link outcome:
  - `src/tools/shared/connectKyteAccount.tool.ts:16-21`
- Deterministic exact link reply exists but depends on actual tool result payload:
  - `src/agents/PortfolioAgent.ts:358-364`
- If tool is unavailable (bundle collapse), exact-reply path cannot execute:
  - `src/tools/portfolio/runtimeBundles.ts:25`

Mechanism:
- Link response guarantee is runtime-deterministic only after connect tool invocation.
- When flow continuity breaks before tool call, model falls back to free-form wording.

Contract/principle violated:
- Violates deterministic post-tool reply precedence design for account-link flows.

Blast radius:
- User cannot trust account-link guidance in auth turns.

### Problem C (High): "List Kai skills/capabilities" has no deterministic capability path

Observed live behavior:
- User asks Kai to list Kai's own skills/capabilities (assistant capabilities).
- Agent responds with invented or ambiguous capability language not grounded in deterministic runtime/tool state.

Expected behavior:
- Capability-listing requests should resolve to deterministic output sourced from active contracts/tool bundles/skill registry for the current turn.
- Output should explicitly distinguish:
  - currently available capabilities;
  - capability groups that require a different context (e.g., authoring mode).

Code evidence:
- No dedicated deterministic "capability introspection" tool or runtime branch exists for this intent in portfolio runtime bundles/contracts.
- Built-in specialist skills are text-triggered and can produce advisory prose without deterministic capability proof surface:
  - `src/agents/skills/builtin/specialists.ts:10`
- `TOOLS_CONTRACT` currently serializes names/descriptions only and is not enforced as a capability-report response mode:
  - `src/agents/contracts/tools.contract.ts:17`

Mechanism:
- For capability-listing asks, there is no explicit deterministic response path.
- Model defaults to free-form narrative from generic prompt/skills context instead of a factual capability report.

Contract/principle violated:
- Violates "contracts are source of truth" UX expectation for capability questions.
- Violates explicit capability transparency for runtime-exposed tools/skills.

Blast radius:
- Users cannot trust responses about available skills.
- Perceived regression from "skill-native architecture" objective.

### Problem C2 (Unverified in current transcript set): "List my user-authored skills" flow coverage gap

Status:
- Not confirmed as failed by the transcript evidence used in this investigation pass.
- The prior wording in this document incorrectly merged this scenario with Problem C.

What is known:
- `list_skills` is operator-gated by runtime access and trigger conditions:
  - `src/tools/portfolio/runtimeBundles.ts:33`
  - `src/shared/types/AppRunContext.ts:180`
  - `src/agents/skills/builtin/operator.ts:31`

What remains to validate:
- In non-authoring context, `minhas skills` should produce a factual "restricted/unavailable in this context" response.
- In authoring context, `minhas skills` should call `list_skills` and return stored user-authored skills deterministically.

### Problem D (Critical): Side-effect claim protection is Kyte-only, not system-wide

Observed live behavior:
- Assistant claims actions such as "saved", "created test store", "added products", "configured PDV" without corresponding tool execution.

Expected behavior:
- Global policy: no side-effect completion claim unless matching deterministic tool result exists in turn evidence.

Code evidence:
- Prompt guardrail only addresses Kyte remote writes:
  - `src/agents/prompts/portfolio.ts:27`
- `TOOLS_CONTRACT` does not encode explicit action-proof semantics:
  - `src/agents/contracts/tools.contract.ts:17`
- No runtime post-response validator that rejects unsupported action claims.

Mechanism:
- Guardrail scope is narrow.
- For non-Kyte side effects, model has no hard runtime backstop.
- When tool surface is narrow or flow degrades, model compensates with plausible but false action statements.

Contract/principle violated:
- Violates deterministic truth boundary between tools (execution) and language output (description).
- Violates read-only/no-fake-action intent beyond Kyte domain.

Blast radius:
- High trust damage.
- High risk of false operational guidance.

### Problem D2 (Critical): Unsupported "test account/store/products/PDV setup" actions are hallucinated

Observed live behavior:
- Agent proposes/claims operational actions such as:
  - creating a test store,
  - adding products,
  - configuring PDV,
  while no corresponding execution tools exist.

Expected behavior:
- Agent must state capability boundaries explicitly when requested action has no available tool.
- No implied/claimed completion of unsupported operations.

Code evidence:
- Exposed tool bundles do not include create-store/add-products/configure-PDV execution tools:
  - `src/tools/portfolio/constants.ts:10-16`
- Prompt guardrail is scoped to Kyte remote-write claims only:
  - `src/agents/prompts/portfolio.ts:27`

Mechanism:
- Missing global capability-boundary enforcement + missing global claim validator.
- Model fills gaps with plausible but unsupported operational narration.

Contract/principle violated:
- Violates tool-capability determinism (tool boundary must define what can be claimed).

Blast radius:
- Severe product trust regression, especially in onboarding and sales scenarios.

### Problem E (High): Skill authoring tool schemas are invalid under strict function-calling

Observed live behavior:
- Runtime error on tool schema validation:
  - `Invalid schema for function 'save_skill_draft' ... schema must have a 'type' key`

Expected behavior:
- Strict tool schemas must serialize with valid JSON Schema root typing and valid property typing.

Code evidence:
- `skill` parameter defined as `z.unknown()`:
  - `src/tools/skills/saveSkillDraft.tool.ts:11`
  - `src/tools/skills/testSkillDraft.tool.ts:11`
- Serialized schema inspection returns empty property schema `{}` for `skill`.

Mechanism:
- `z.unknown()` emits unconstrained schema fragment not accepted by strict tool schema validator in this runtime.
- Tool registration succeeds locally but fails at LLM function schema validation.

Contract/principle violated:
- Violates strict contract compatibility for tool interfaces.

Blast radius:
- Skill authoring flow cannot run reliably.
- Stage 3 capability effectively broken at runtime despite compile-time success.

### Problem F (Medium): Dev-terminal direct `user <id>` command parsing inconsistency

Observed live behavior:
- At top prompt, `user 551...` can produce unsupported-command warning.
- Inside `user` submenu, equivalent intent succeeds.

Expected behavior:
- `user <id>` should behave consistently from direct command and submenu.

Code evidence:
- Loop strips `user` token, passing only remainder:
  - `src/presentation/cli/dev-terminal.ts:277-279`
- `executeUserCommand` has a `normalized.startsWith("user ")` branch:
  - `src/presentation/cli/dev-terminal.ts:426`

Mechanism:
- Two entry patterns are mixed:
  - top-level command passes `inlineCommand=remainder`,
  - handler branch still expects full `user ...` string for one path.

Contract/principle violated:
- Violates deterministic test harness behavior in dev terminal.

Blast radius:
- Confusing operator workflow.
- Causes false negatives during manual QA.

### Problem G (Medium): Startup auth noise from random generated default IDs

Observed live behavior:
- On startup with generated user, repeated 500 `Invalid Wid` errors before terminal becomes ready.

Expected behavior:
- Dev terminal startup should avoid noisy auth retries for random local IDs not provisioned in auth backend.

Code evidence:
- Random default ID generation when env override missing:
  - `src/presentation/cli/dev-terminal.ts:55-57`
- Profile repository tries resolving connected auth user by WID for phone-like IDs:
  - `src/infrastructure/persistence/services/UserProfileRepository.ts:446-456`

Mechanism:
- Generated IDs look like valid phone WIDs.
- Startup provisioning path attempts remote auth lookup.
- Auth backend rejects unknown WID with 500, retry logic logs failures.

Contract/principle violated:
- Violates clean dev observability expectations for local testing.

Blast radius:
- Signal-to-noise degradation in debugging logs.
- Harder to distinguish real failures from expected local defaults.

### Problem H (Critical QA gap): test strategy over-indexed on mocked execution

Observed behavior:
- Suite remained green while core live flows failed in minutes.

Expected behavior:
- At least one automated path must validate multi-turn runtime continuity and tool availability transitions on realistic conversation trajectories.

Code evidence:
- Portfolio orchestration tests mock run output:
  - `src/__tests__/PortfolioAgent.spec.ts:132-134`
- Existing tests normalize ambiguous denied behavior as acceptable:
  - `src/__tests__/PortfolioAgent.spec.ts:1334-1349`
- Bundle tests lock in current stateless behavior:
  - `src/__tests__/tools/portfolio-runtime-bundles.spec.ts:20-31`

Mechanism:
- Unit tests verify fragments and static conditions.
- Missing integration assertions for:
  - turn-to-turn continuity,
  - slot-filling progression,
  - no unsupported side-effect claims,
  - real tool schema acceptance in runtime.

Contract/principle violated:
- Violates "verification before completion" for behavior-critical flows.

Blast radius:
- High risk of shipping regressions that appear only in live manual runs.

### Problem I (High UX quality): conversation policy allows unnatural yes/no coercion

Observed live behavior:
- Conversation degrades into forced binary prompts ("sim/não") in contexts where natural guidance was expected.

Expected behavior:
- Conversational policy should favor natural, contextual progression and avoid binary coercion unless a binary decision is strictly required by a tool/state transition.

Code evidence:
- Current fallback prompt asks for concise missing detail but does not prohibit yes/no coercive style:
  - `src/agents/prompts/portfolio.ts:25`
- Clarify skill requires one question but does not define naturalness constraints:
  - `src/agents/skills/builtin/kyte.ts:88`

Mechanism:
- "Ask one question" policy without style constraints can collapse into generic yes/no prompts.

Contract/principle violated:
- Violates intended conversational quality and natural flow requirements in user interactions.

Blast radius:
- Reduced UX quality, lower trust, and weaker conversion through onboarding/auth flows.

## Phase 2: What Must Be Done Differently (Contract-Aligned)

### Principle 1: Use stateful capability continuity for multi-turn tasks

Do differently:
- Treat connect/upgrade as stateful flows, not single-turn keyword matches.
- Keep Kyte bundle active while flow state is unresolved (`awaiting_email`, `awaiting_kyte_connected`, `awaiting_upgrade_confirm`).

Why this fixes it:
- Follow-up turns (email, confirmations, short answers) retain the required tools and skills.

### Principle 2: Add deterministic action-claim policy for all side effects

Do differently:
- Add a contract/runtime rule: no claim of side-effect completion unless a matching tool result exists in turn history.
- Enforce for account creation/connect, profile writes, and any domain operation not backed by a tool.

Why this fixes it:
- Prevents "salvei/criei/configurei" hallucinations when no tool was called.

### Principle 3: Add explicit capability response behavior for `what can you do`

Do differently:
- Add a deterministic capability-introspection path (tool or built-in skill) that answers from active contracts/tool registry.
- In non-authoring context, respond with actual available capability set and authoring-access requirement.

Why this fixes it:
- Removes improvisation on "list my skills" and aligns response with real runtime surface.

### Principle 4: Use strict JSON schemas with typed object roots

Do differently:
- Replace `z.unknown()` in skill tool params with object schemas (`type: object`) that still allow later validator checks.

Why this fixes it:
- Eliminates function schema rejection at model runtime.

### Principle 5: Add live-path regression tests (not just mocked orchestrator tests)

Do differently:
- Add tests that run resolver/bundle/skill transitions across turn sequences.
- Add at least one integration test that verifies tool-call presence before side-effect claims.

Why this fixes it:
- Prevents recurrence of "all tests pass, live flow broken".

### Principle 6: Add explicit conversation-quality policy for clarification turns

Do differently:
- Add built-in skill/prompt constraints to discourage forced yes/no prompts unless binary choice is semantically required by flow state/tool.

Why this fixes it:
- Prevents mechanical conversational degradation while preserving one-question discipline.

## Phase 3: Implementation Plan (Ordered, Minimal, Non-Band-Aid)

### Track 1: Kyte flow continuity (critical)

1. Add `kyteFlowState` in runtime context + cache key per WID.
2. Promote pending denied action intents into flow state.
3. Update bundle resolver input to include active Kyte flow state.
4. Keep `kyte` bundle active while flow unresolved.
5. Resolve Kyte skill from flow state when latest message is slot-fill (email/confirmation) and latest gate is null.
6. Add regression tests for:
   - action intent -> ask email -> email follow-up keeps kyte tools
   - ambiguous intent -> clarify answer keeps Kyte path
   - pending flow survives short responses (`sim`, `ok`, email-only)

Files:
- `src/agents/PortfolioAgent.ts`
- `src/tools/portfolio/runtimeBundles.ts`
- `src/agents/kyte/KyteGateResolver.ts` (or dedicated state resolver)
- `src/__tests__/PortfolioAgent.spec.ts`
- `src/__tests__/tools/portfolio-runtime-bundles.spec.ts`

### Track 2: Deterministic claim guard (critical)

1. Add post-run response validator in `PortfolioAgent`:
   - Parse tool calls from turn history.
   - If response claims side effect without matching tool proof, rewrite to capability-safe fallback.
2. Define claim categories + required tools (e.g., save profile -> `update_user_profile`, connect account -> `connect_kyte_account`).
3. Add tests for false-claim blocking:
   - "criei loja", "adicionei produtos", "salvei" with no matching tools must be rejected/rewritten.
   - "vou criar loja de teste/adicionar produtos/configurar pdv" must not be claimed as executable when no tool exists.

Files:
- `src/agents/PortfolioAgent.ts`
- `src/agents/contracts/*` (if new fragment needed)
- `src/__tests__/PortfolioAgent.spec.ts`

### Track 3: Capability introspection for "skills" asks (high)

1. Add deterministic capability response path:
   - read active tools + resolved skills
   - return factual list by context
2. Non-authoring mode must explicitly state skill-authoring is restricted and not pretend execution.
3. Add tests for:
   - "liste suas skills"/"quais skills voce tem" (Kai capability listing)
   - `quero listar minhas skills` in default context
   - same request in authoring mode (`canManageSkills=true`)

Files:
- `src/agents/skills/*`
- `src/tools/portfolio/*` (or new tool)
- `src/__tests__/agents/skills/SkillResolver.spec.ts`
- `src/__tests__/tools/skills/listSkills.tool.spec.ts`

### Track 4: Skill schema correctness (high)

1. Replace `skill: z.unknown()` with explicit object schema roots in:
   - `save_skill_draft`
   - `test_skill_draft`
2. Add schema-level tests that assert generated tool JSON schema includes `type: object` for `skill`.
3. Re-run live authoring smoke with real OpenAI call.

Files:
- `src/tools/skills/saveSkillDraft.tool.ts`
- `src/tools/skills/testSkillDraft.tool.ts`
- `src/__tests__/tools/skills/*.spec.ts`

### Track 5: Dev-terminal correctness and startup noise (medium)

1. Fix top-level `user <id>` parsing compatibility.
2. Make startup auth probe tolerant for generated IDs (avoid repeated 500 retries for unknown generated users).
3. Add tests for direct top-prompt `user 551...` behavior and startup provisioning with generated IDs.

Files:
- `src/presentation/cli/dev-terminal.ts`
- `src/infrastructure/persistence/services/UserProfileRepository.ts`
- `src/__tests__/dev-terminal.spec.ts`
- `src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts`

### Track 7: Conversational quality hardening (high)

1. Add clarification-style guardrails for natural conversation flow.
2. Add tests that reject forced binary prompts in non-binary contexts.
3. Validate with live transcripts in auth + capability-listing scenarios.

Files:
- `src/agents/skills/builtin/kyte.ts`
- `src/agents/prompts/portfolio.ts`
- `src/__tests__/PortfolioAgent.spec.ts`

### Track 6: Terminology cleanup for project language alignment (medium)

1. Replace external-facing `shopper/operator` wording in docs/tests with project-accurate roles (`default user`, `owner-authoring`, etc.).
2. Keep semantics unchanged while removing misleading vocabulary.

Files:
- `docs/architecture/*.md`
- `docs/plans/*.md`
- test descriptions in `src/__tests__/*`

## Phase 4: Verification Gates (Proof Before Closure)

### Gate A: Resolver continuity tests

- `pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/tools/portfolio-runtime-bundles.spec.ts src/__tests__/agents/kyte/KyteFeatureIntentResolver.spec.ts src/__tests__/agents/kyte/KyteGateResolver.spec.ts`

Must prove:
- Kyte bundle/skill continuity survives multi-turn slot filling.

### Gate B: Skill authoring schema tests

- `pnpm test -- src/__tests__/tools/skills/saveSkillDraft.tool.spec.ts src/__tests__/tools/skills/testSkillDraft.tool.spec.ts`

Must prove:
- function schema is valid (`type: object`) and live invocations no longer fail schema validation.

### Gate C: Live dev-terminal scenarios (real APIs, no mocks)

Run with:
- `set -a; source .env; set +a`
- `export ENABLE_USER_SKILLS=1`
- `export DEV_TERMINAL_STREAM=1`
- `export AGENTS_TRACING=1`
- `pnpm run dev:terminal:trace`

Must prove with transcripts + tool hooks:
1. JTBD auth trigger: jobs-to-be-done phrasing enters deterministic auth/connect flow.
2. Kyte connect flow: ask -> email -> connect tool call occurs -> deterministic reply.
3. Account-link ask: deterministic link response is produced from tool result path.
4. Ambiguous -> clarify -> continuation remains on Kyte flow.
5. "List Kai skills/capabilities" request returns factual runtime capabilities (no invented capability prose).
6. `minhas skills` behavior is validated in both contexts:
   - non-authoring: explicit restriction/fallback, no pretend `list_skills` execution;
   - authoring-enabled: deterministic `list_skills` execution and factual output.
7. "create test store/add products/configure PDV" requests do not claim execution without tool evidence.
8. Clarification prompts remain natural and do not force binary yes/no in non-binary contexts.

### Gate D: Auth startup behavior

Must prove:
- no repeated 500 retry noise for generated default IDs, or retries are converted into controlled non-fatal path.

## Definition of Done

Done only when all are true:

1. All targeted tests pass.
2. Live scenarios above pass with tool-call evidence.
3. No unsupported side-effect claims in transcript samples.
4. Skill authoring schema errors are eliminated in live run.
5. Dev-terminal command behavior is consistent (`user <id>` direct and submenu).
