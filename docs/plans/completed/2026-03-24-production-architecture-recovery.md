# Production Architecture Recovery Plan Replacement

## Summary

- Target file to replace: `2026-03-24-production-architecture-recovery.md`
- Goal: make `PROJECT_EVOLUTION_SUMMARY.md` true in live runtime, not in filenames, prompt fragments, or mocked tests.
- Delivery means all claimed areas are proven together: contract-first runtime, Kyte auth/read-only flows, specialist parity, heartbeat determinism, user-authored skills, proof guardrails, and observability.

## Non-Negotiable Architecture Rules

- No hybrid routing in orchestrator-critical paths. `PortfolioAgent`, bundle selection, built-in skill activation, user-skill activation, capability reporting, and critical response rendering must all consume one canonical runtime path.
- `TurnAnalysis` and `RuntimeSelection` must exist as first-class typed objects before any contract compilation or prompt assembly.
- Contracts must be real authored behavioral artifacts, not code-generated key-value summaries pretending to be behavior.
- Prompts and Langfuse may not influence capability truth, routing, tool exposure, skill activation, or critical output selection.
- No side-effect claim without tool proof from the same run.
- No capability claim without current runtime evidence.
- `PROJECT_EVOLUTION_SUMMARY.md` is the target contract and must not be rewritten downward during recovery.

## Runtime Model

- `TurnAnalysis` owns all turn classification.
  - Required outputs: locale, primary intent, mixed-intent facts, Kyte request facts, capability-list request, heartbeat facts, operator-management facts, candidate specialist families, candidate user-skill matches, continuity facts.
  - V1 uses one centralized typed lexical analyzer only.
- `RuntimeSelection` owns all runtime decisions.
  - Required outputs: active bundles, exposed tools, resolved skill families, deterministic renderer choice, required contracts, prompt-source identity, policy flags.
  - No downstream recomputation of these decisions is allowed.
- `PortfolioAgent` becomes orchestration only.
  - Responsibilities: state assembly, `TurnAnalysis`, `RuntimeSelection`, contract compilation, execution sequencing, artifact emission.
  - It must not contain ad hoc routing or behavior selection helpers after migration.

## Contract Corpus

- Create canonical structured plain-text contract artifacts under the runtime-owned contracts area, organized layer-first with sub-artifacts.
- Required top-level layers: `AGENTS`, `SOUL`, `TOOLS`, `SKILLS`, `KYTE_GATE`, `POST_CONNECT`, `HEARTBEAT`, `METHOD`.
- Required sub-artifacts: specialist-family mandates, Kyte branch mandates, capability-report contract, unsupported-action contract, user-skill policy contract.
- Current TS builders become parameter injectors only.
- Contract ownership:
  - `AGENTS`: orchestration topology only
  - `SOUL`: persona and global guardrails only
  - `TOOLS`: current exposed tool truth only
  - `SKILLS`: selected skill-family mandates only
  - `KYTE_GATE`/`POST_CONNECT`/`HEARTBEAT`: selected runtime facts plus branch mandates only
  - no layer may carry behavior owned by another layer

## Prompt Boundary

- Replace the current broad portfolio prompt with a minimal local shell.
- Surviving portfolio shell may only own tone, formatting, and generic non-domain safety framing.
- Remove domain-bearing behavior from the portfolio shell and from prompt utility injections.
- Langfuse stays enabled, but only for secondary wording/style variants with zero capability authority.
- Remove specialist prompt modules after parity extraction passes acceptance.

## Skill Runtime

- Built-in skills become typed skill families selected by `RuntimeSelection`, not text-triggered prompt fragments.
- User-authored skills move onto the same runtime model with:
  - typed activation inputs
  - strict tool allowlist
  - deterministic precedence against built-ins
  - reduced behavioral surface
  - production resolver identical to preview/testing resolver
- Heartbeat and operator flows also use this same runtime model.

## Specialist And Kyte UX Parity

- Specialist parity is prompt-level parity, not outcome-level similarity.
- For finance, operations, retail, and digital, migration must preserve:
  - operational scope
  - tone and domain voice
  - output shape
  - question policy
  - stopping conditions
  - locale phrasing
  - low-cost/smartphone constraints
  - domain guardrails
  - closing structure
- Add explicit mixed-intent UX policy for specialist-plus-Kyte turns.
- Kyte must define deterministic template families for:
  - `no_account`
  - `plan_too_low`
  - `subscription_expired`
  - `ambiguous`
  - `incomplete_profile`
  - connected read-only support
- Each Kyte branch must define acknowledgement style, repetition limits, question rules, and single-next-action behavior.

## Capability Reporting

- Implement a deterministic capability renderer.
- Required response structure:
  - available now
  - available if connected or upgraded
  - operator-only or unavailable here
- Translate tool/runtime facts into user language.
- Explain blocked items with short reasons.
- Define whether each branch ends with a next-step CTA or remains descriptive.
- Capability reporting must pass in `pt-BR`, English, and LATAM Spanish.

## Proof And Acceptance Harness

- Build one authoritative artifact-capture path around the same runner used by the real runtime.
- Per-turn artifact schema must include:
  - raw input turn(s)
  - locale
  - `TurnAnalysis`
  - `RuntimeSelection`
  - active bundles
  - exposed tools
  - resolved skill families
  - compiled contracts
  - prompt-source identity
  - renderer used
  - tool calls/results
  - final output
- Debug transcript capture is on-demand and reusable.
- Production tracing stays lightweight; full debug capture is redacted by default and allowed in production only as explicit per-session investigation mode.
- Acceptance harness must be machine-failing:
  - canonical fixture schema
  - diff rules
  - fixture approval/update workflow
  - mandatory CI job that fails on divergence
- Mocked-runner suites are unit/contract coverage only and cannot count as release proof.
- Exclude `.worktrees`, logs, and generated artifacts from Vitest collection before trusting suite health.

## Required Acceptance Matrix

- capability listing in `pt-BR`, English, and LATAM Spanish
- connect flow for non-Kyte user
- auth continuation after connect/login
- connected-account read-only Kyte support
- finance, operations, retail, and digital specialist turns
- heartbeat reminder and proactive flows
- user-authored skill create/preview/publish/trigger
- unsupported no-tool action response
- mixed-intent specialist-plus-Kyte turns
- direct runtime proof plus smaller ingress-path proof

## Phase Order

- Phase 0: freeze patch-driven expansion and clean test-signal hygiene
- Phase 1: implement authoritative acceptance harness and artifact schema
- Phase 2: implement `TurnAnalysis` and `RuntimeSelection` and cut all critical paths over
- Phase 3: create contract corpus and reduce prompts to minimal shell
- Phase 4: implement deterministic capability reporting and proof guardrails
- Phase 5: migrate specialist families to prompt-level parity
- Phase 6: migrate Kyte auth/read-only branches onto the same runtime
- Phase 7: converge heartbeat and user-authored skills onto the same runtime
- Phase 8: production hardening, observability cleanup, and final acceptance signoff

## Definition Of Done

- `PROJECT_EVOLUTION_SUMMARY.md` is considered delivered only when:
  - all summary claims are backed by the new runtime
  - no hybrid routing remains in orchestrator-critical paths
  - contract corpus is the canonical behavioral source
  - prompts are secondary only
  - capability listing is deterministic and user-clear
  - specialist parity preserves the old conversation contracts
  - Kyte flows are deterministic and read-only-safe
  - user-authored skills share the same runtime model and cannot escape policy
  - acceptance CI passes
  - curated live evidence is reviewed and matches the machine artifacts
