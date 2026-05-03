# Authoritative Bootstrap And Conditional Overlays Implementation Plan

> For Hermes: use the writing-plans skill discipline while executing. Implement this plan with TDD, keep changes small, and request code review before merging.

Goal: make Kai’s compiled contract authoritative and predictable by keeping AGENTS and SOUL always on, promoting USER and TOOLS into structured runtime sections, keeping MEMORY facts-only, and loading full directive overlays only when deterministic runtime facts prove they apply.

Architecture: keep one primary contract compilation step in PortfolioAgent. Do not introduce a second model pass, late prompt reload, or “choose a mandate and recompile” flow. The compiled contract should carry always-on authority sections plus a small set of conditional overlays that are present only when runtime selection has already decided they apply.

Tech stack: TypeScript ESM, Vitest, OpenAI Agents SDK, existing contract compiler, runtime selection pipeline, Langfuse-backed shell prompt fallback, mandate markdown files under src/agents/contracts/content.

---

## Why this revision exists

The previous version of this plan captured the right destination, but it was not production-ready yet:

- it implicitly changed skill semantics by treating resolvedSkills[0] as “the active skill” without making that rule explicit in runtime types
- it preserved some legacy sections in the implementation path without deciding whether they should stay, become conditional, or be removed
- it did not explicitly address the empty HISTORY section that still gets compiled today
- it asked for architectural changes in tests before fully documenting which current assertions and prompt guards would need to move
- it did not clearly separate “preserve current multi-skill runtime behavior” from “introduce one primary full-overlay section”

This revision fixes those gaps.

---

## Verified current-state facts

These are the constraints this plan must respect.

1. PortfolioAgent currently builds one main compiled contract system item in src/agents/PortfolioAgent.ts, but some flows also add separate system messages for onboarding and capability rendering. Do not confuse those with a second-pass contract reload.
2. ContractCompiler currently emits sections in this order: HISTORY, AGENTS, SOUL, TOOLS, SKILLS, KYTE_GATE, POST_CONNECT, METHOD, HEARTBEAT, UNSUPPORTED_ACTION, MEMORY, LTM, PROFILE.
3. HISTORY is currently always wrapped even when PortfolioAgent passes history: null.
4. AGENTS and SOUL are always-on today and should remain always-on.
5. KYTE_GATE and POST_CONNECT already follow the correct conditional-overlay pattern: empty string when not applicable, facts plus directives when applicable.
6. TOOLS is currently too thin for Kyte grounding. It only emits tool, purpose, when, and optional criticalConstraint.
7. MEMORY still mixes continuity data and behavior directives.
8. The fallback shell prompt still duplicates memory and heartbeat policy via MEMORY_RULES_BLOCK and HEARTBEAT_RULES_BLOCK.
9. The current shell prompt still describes SKILLS as “the active procedural mode” even though runtime can resolve multiple skills.
10. RuntimeSelection intentionally supports up to 3 resolved skills and currently sorts builtin before user, then by priority.
11. unsupportedAction.contract.ts is inert today, but the type slot and compiler branch still exist.
12. PROFILE is still the compiled merchant-context section name today; USER does not exist yet.

---

## Target architecture

The compiled contract should converge to this shape:

Always-on sections
- AGENTS: global operating discipline and orchestration facts
- SOUL: identity, values, voice, and non-negotiable guardrails
- TOOLS: structured runtime tool catalog for the exposed tool surface only
- USER: structured merchant context derived from profile and onboarding state
- MEMORY: bounded continuity facts only
- SKILLS: compact catalog for all resolved skills kept in runtime order
- METHOD: facts-only journey/progression context
- LTM: keep only if still needed and still distinct from MEMORY after the refactor

Conditional overlays
- ACTIVE_SKILL: full directive overlay of exactly one runtime-selected primary skill (the highest-priority resolved skill); represents a skill in active state
- KYTE_GATE: facts plus directives only when gate state exists
- POST_CONNECT: facts plus directives only when a post-connect path exists
- HEARTBEAT: facts only when the invocation is scheduled/proactive

Removed or changed legacy behavior
- remove UNSUPPORTED_ACTION from the runtime contract path
- replace PROFILE with USER
- omit HISTORY entirely when empty instead of always emitting an empty section
- remove duplicated memory/heartbeat policy from the shell prompt

Important policy decision
- Preserve multi-skill resolution and the 3-skill cap.
- Add explicit primary-skill selection for directive overlays.
- Do not silently redefine “first resolved skill” as architectural truth without adding a named runtime field and tests.

Open decisions that must be closed early
- Decide whether HISTORY should remain as a conditional section or be removed from ContractCompiler entirely.
- Decide whether LTM remains a distinct section after USER and MEMORY boundaries are clarified.
- Confirm whether PRIMARY_SKILL_DIRECTIVES is the final section name or only a working label.

## Architecture decision checkpoint — RESOLVED

**Decision 1: HISTORY — conditional, not removed**
- The runtime already separates HISTORY from the contract (line 1242 of PortfolioAgent.ts passes `history: null`).
- Continuity is handled by structured `sanitizedPriorWindow` items, not the compiled contract.
- The fix is a guard: only emit `<section id="HISTORY">` when the serialized content is non-empty.
- This preserves backward compatibility for any callers that do pass non-empty history.

**Decision 2: LTM — keep distinct, do not subsume**
- LTM is a separate cross-session memory store fetched independently from the memory API.
- It is semantically distinct from MEMORY (current session state) and USER (stable merchant facts).
- Keep LTM as a distinct section. The plan's `LTM:` gate was about removing it from the bootstrap charter, not the section itself.
- The `buildLtmLiteral` function and `ltm` input slot remain.

**Decision 3: Primary skill overlay section name — `ACTIVE_SKILL`**
- `PRIMARY_SKILL_DIRECTIVES` is accurate but verbose.
- `ACTIVE_SKILL` is cleaner and aligns with the shell's own language (`Active SKILLS rules for this turn`).
- It reflects that the section represents a skill in active state, not just a directive list.
- Search-replace across all files: `PRIMARY_SKILL_DIRECTIVES` → `ACTIVE_SKILL`.

**Decision 4: primarySkillId vs primarySkill object — object, not just id**
- The primary skill overlay needs the full skill object (for its `name`, `rules`, `allowedTools`, `behavior`, etc.), not just the id.
- The `ResolvedSkill` type must be extended to include `name`, `activationConditions`, and `triggerSemantics` — fields that currently exist on `BuiltinSkillDefinition` but not on `ResolvedSkill`.
- The primary skill is derived from `resolvedSkills` by selecting the highest-priority skill — or explicitly set by the runtime if there's a tiebreak rule.

---

## Non-goals

- no second-pass prompt recompilation
- no expansion of the tool runtime beyond better metadata for already exposed tools
- no change to semantic arbitration rules unless required to expose a primary skill id cleanly
- no migration from Langfuse to local-only prompts
- no removal of LTM unless the tests prove it is dead or fully subsumed by MEMORY/USER

---

## Architecture decision checkpoint

This checkpoint is mandatory before implementation proceeds past compiler/runtime plumbing, USER/MEMORY ownership changes, or any fixture rewrites.

Questions to resolve with code-backed evidence:
- HISTORY: should empty HISTORY become conditional only, or should HISTORY be removed from ContractCompiler because PortfolioAgent already documents that history is not compiled into the system prompt?
- LTM: after USER and facts-only MEMORY are introduced, does LTM still carry unique value that is not duplicated elsewhere?
- Primary skill overlay naming: should the new section be named PRIMARY_SKILL_DIRECTIVES, ACTIVE_SKILL_DIRECTIVES, or something else that better reflects runtime truth?

Required outputs:
- a short written decision note in the PR description or task notes
- matching test assertions before broad fixture rewrites
- an explicit decision on primarySkillId vs primarySkill object so downstream builders do not re-litigate selection shape
- no implementation beyond temporary plumbing that depends on an unresolved answer

Evidence sources to inspect before deciding:
- src/agents/contracts/ContractCompiler.ts
- src/agents/PortfolioAgent.ts
- src/agents/orchestration/PortfolioContractLiterals.ts
- src/__tests__/agents/contracts/ContractCompiler.spec.ts
- src/__tests__/PortfolioAgent.spec.ts
- src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts

---

## File map

Core runtime and compiler
- src/agents/PortfolioAgent.ts
- src/agents/contracts/ContractCompiler.ts
- src/agents/contracts/types.ts
- src/agents/runtime/RuntimeSelection.ts
- src/agents/runtime/types.ts

Contract builders
- src/agents/contracts/agents.contract.ts
- src/agents/contracts/soul.contract.ts
- src/agents/contracts/tools.contract.ts
- src/agents/contracts/toolRegistry.ts
- src/agents/contracts/skills.contract.ts
- src/agents/contracts/memory.contract.ts
- src/agents/contracts/method.contract.ts
- src/agents/contracts/kyteGate.contract.ts
- src/agents/contracts/postConnect.contract.ts
- src/agents/contracts/heartbeat.contract.ts
- src/agents/contracts/unsupportedAction.contract.ts
- src/agents/contracts/user.contract.ts (new)

Prompt files
- src/agents/prompts/portfolio.ts
- src/agents/prompts/utils.ts

Literal/context assembly
- src/agents/orchestration/PortfolioContractLiterals.ts
- src/agents/orchestration/ContextAssembler.ts

Mandates and docs
- src/agents/contracts/content/agents.mandate.md
- src/agents/contracts/content/soul.mandate.md
- src/agents/contracts/content/README.md
- src/agents/contracts/content/unsupported-action.mandate.md
- docs/architecture/smart-assistant-tools.md
- docs/architecture/new-endpoints.md

Tests
- src/__tests__/agents/contracts/ContractCompiler.spec.ts
- src/__tests__/agents/contracts/fragments.spec.ts
- src/__tests__/agents/contracts/skills.contract.spec.ts
- src/__tests__/agents/contracts/toolRegistry.spec.ts
- src/__tests__/agents/contracts/kyteGate.contract.spec.ts
- src/__tests__/agents/contracts/postConnect.contract.spec.ts
- src/__tests__/agents/contracts/contract-ownership.spec.ts
- src/__tests__/agents/prompts/fallbackBody.xml.spec.ts
- src/__tests__/agents/runtime/RuntimeSelection.spec.ts
- src/__tests__/agents/orchestration/ContextAssembler.spec.ts
- src/__tests__/PortfolioAgent.spec.ts
- src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts

---

## Task 1: Freeze the architecture in tests before changing production code

Objective: lock the desired contract model, identify all legacy assertions that must move, and prevent accidental semantic drift during the refactor.

Files:
- Modify: src/__tests__/agents/contracts/ContractCompiler.spec.ts
- Modify: src/__tests__/agents/contracts/fragments.spec.ts
- Modify: src/__tests__/agents/contracts/skills.contract.spec.ts
- Modify: src/__tests__/agents/prompts/fallbackBody.xml.spec.ts
- Modify: src/__tests__/PortfolioAgent.spec.ts
- Inspect: src/agents/prompts/portfolio.ts
- Inspect: src/agents/prompts/utils.ts

Step 1: add failing assertions for the new architecture

Add tests that assert all of the following:
- AGENTS and SOUL are present on every compiled contract
- USER exists as a first-class section once introduced
- PROFILE and UNSUPPORTED_ACTION disappear from the final compiled contract
- HISTORY is omitted when empty
- MEMORY is facts-only
- SKILLS remains a catalog section, not the full directive payload
- PRIMARY_SKILL_DIRECTIVES is a separate section
- the shell prompt no longer contains memory_rules or heartbeat_rules blocks

Example assertions:

```ts
expect(compiled.compiled).toContain('<section id="AGENTS">');
expect(compiled.compiled).toContain('<section id="SOUL">');
expect(compiled.compiled).toContain('<section id="USER">');
expect(compiled.compiled).toContain('<section id="PRIMARY_SKILL_DIRECTIVES">');
expect(compiled.compiled).not.toContain('<section id="PROFILE">');
expect(compiled.compiled).not.toContain('<section id="UNSUPPORTED_ACTION">');
expect(compiled.compiled).not.toContain('<section id="HISTORY">\n\n</section>');
expect(compiled.compiled).not.toContain('<memory_rules>');
expect(compiled.compiled).not.toContain('<heartbeat_rules>');
```

Step 2: inventory the assertions and guards that must move

Before implementing later tasks, leave a checklist in the task notes or PR description covering at least:
- shell prompt warnings in src/agents/prompts/portfolio.ts that still require memory_rules and heartbeat_rules
- fallback prompt assertions in src/__tests__/agents/prompts/fallbackBody.xml.spec.ts
- any tests that still expect PROFILE, UNSUPPORTED_ACTION, or empty HISTORY
- any tests that assume SKILLS contains the full skill directive body

Step 3: run the narrow test slice and confirm failure

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/prompts/fallbackBody.xml.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- FAIL
- failures point to legacy section names, shell duplication, and missing PRIMARY_SKILL_DIRECTIVES / USER support

Step 4: commit

```bash
git add src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/prompts/fallbackBody.xml.spec.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "test: lock authoritative bootstrap contract architecture"
```

---

## Task 2: Extend the runtime and compiler types for USER and primary skill directives

Objective: add the missing type-level architecture before changing section builders.

Execution gate: do not start this task until the Architecture decision checkpoint is closed in writing and reflected in failing tests.

Files:
- Modify: src/agents/contracts/ContractCompiler.ts
- Modify: src/agents/contracts/types.ts
- Modify: src/agents/runtime/types.ts
- Modify: src/agents/runtime/RuntimeSelection.ts
- Modify: src/agents/PortfolioAgent.ts
- Create: src/agents/contracts/user.contract.ts
- Test: src/__tests__/agents/contracts/ContractCompiler.spec.ts
- Test: src/__tests__/agents/runtime/RuntimeSelection.spec.ts

Step 1: write failing tests

Add tests for:
- compiler support for user and primarySkillDirectives inputs
- compiled section order with USER in place of PROFILE
- RuntimeSelection exposing an explicit primary skill id or primary skill object
- primary skill selection preserving current resolvedSkills ordering rather than inventing new matching logic elsewhere
- an explicit decision assertion for HISTORY behavior and the provisional primary overlay section name, so these choices are recorded before later fixture churn

Step 2: implement the minimum new types

Add explicit fields to the compiler input instead of overloading existing ones:

```ts
export interface ContractCompilerInput {
  agents: string;
  soul: string;
  tools: string;
  user?: string | null;
  skills?: string | null;
  primarySkillDirectives?: string | null; // section name still provisional until the architecture decision checkpoint closes
  kyteGate?: string | null;
  postConnect?: string | null;
  method?: string | null;
  heartbeat?: string | null;
  memory?: string | null;
  ltm?: string | null;
  history?: string | null;
}
```

Add explicit runtime shape so the directive overlay has a first-class source of truth:

```ts
export interface RuntimeSelection {
  // existing fields...
  resolvedSkills: ResolvedSkill[];
  primarySkillId: string | null;
}
```

Use one helper inside RuntimeSelection to derive the primary skill from the already-sorted resolved skill list:

```ts
function resolvePrimarySkillId(resolvedSkills: readonly ResolvedSkill[]): string | null {
  return resolvedSkills[0]?.id ?? null;
}
```

Important: preserve multi-skill resolution. This field only identifies which skill gets the full directive overlay.

Important: if repeated downstream call sites need the full selected object rather than just the id, prefer adding primarySkill: ResolvedSkill | null instead of recomputing lookups everywhere. Choose one shape intentionally and lock it in tests.

Step 3: add the new USER builder

Start with a thin, explicit structure:

```ts
export interface UserContractInput {
  identity: string;
  ownerProfile: string;
  goals: string;
  constraints: string;
  preferences: string;
}

export function buildUserContract(input: UserContractInput): string {
  return [
    '<identity>', input.identity || 'none', '</identity>',
    '<owner_profile>', input.ownerProfile || 'none', '</owner_profile>',
    '<goals>', input.goals || 'none', '</goals>',
    '<constraints>', input.constraints || 'none', '</constraints>',
    '<preferences>', input.preferences || 'none', '</preferences>',
  ].join('\n');
}
```

Step 4: update compiler section order

Target order:
- AGENTS
- SOUL
- TOOLS
- USER
- SKILLS if non-empty
- PRIMARY_SKILL_DIRECTIVES if non-empty, unless the architecture decision checkpoint renames this section before fixtures are updated
- KYTE_GATE if non-empty
- POST_CONNECT if non-empty
- METHOD
- HEARTBEAT if non-empty
- MEMORY
- LTM if non-empty
- HISTORY only if non-empty, unless the architecture decision checkpoint removes HISTORY from ContractCompiler entirely

Do not emit empty HISTORY anymore.

Do not let this task quietly punt the HISTORY/LTM decisions. Record them explicitly before Task 3 completes.

Step 5: run tests

```bash
pnpm test -- src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts
```

Expected:
- PASS

Step 6: commit

```bash
git add src/agents/contracts/ContractCompiler.ts src/agents/contracts/types.ts src/agents/runtime/types.ts src/agents/runtime/RuntimeSelection.ts src/agents/PortfolioAgent.ts src/agents/contracts/user.contract.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts
git commit -m "feat: add user and primary skill contract plumbing"
```

---

## Task 3: Move merchant context into USER and make MEMORY facts-only

Objective: stop mixing merchant identity, continuity, and operating policy across PROFILE, MEMORY, and prompt helpers.

Files:
- Modify: src/agents/PortfolioAgent.ts
- Modify: src/agents/orchestration/PortfolioContractLiterals.ts
- Modify: src/agents/orchestration/ContextAssembler.ts
- Modify: src/agents/contracts/memory.contract.ts
- Modify: src/agents/contracts/user.contract.ts
- Test: src/__tests__/PortfolioAgent.spec.ts
- Test: src/__tests__/agents/orchestration/ContextAssembler.spec.ts
- Test: src/__tests__/agents/contracts/fragments.spec.ts

Step 1: write failing tests

Assert that:
- USER contains structured merchant context assembled from current profile/onboarding data
- MEMORY contains continuity facts only
- PROFILE no longer appears in the compiled contract
- MEMORY does not contain a directives block

Step 2: build a dedicated user formatter near the current literal path

Do this in the actual literal-building path, not only inside ContextAssembler.

Use something like:

```ts
interface DerivedUserContractShape {
  identity: string;
  ownerProfile: string;
  goals: string;
  constraints: string;
  preferences: string;
}
```

Suggested mapping:
- identity: business_name, segment, category, city, country
- ownerProfile: owner role, team size, operating style, current Kyte plan if stable
- goals: explicit business goals and onboarding-derived priorities
- constraints: staffing, cash, inventory, time, channel, plan limitations only when stable
- preferences: language, channel, output preferences, planning style

Step 3: make MEMORY facts-only

Replace the current builder shape:

```ts
return [
  '<facts>',
  input.facts,
  '</facts>',
].join('\n');
```

Do not keep a directives block in MEMORY.

Step 4: wire USER into PortfolioAgent and remove PROFILE from compile input

PortfolioAgent should now compile:
- user: buildUserContract(...)
- memory: buildMemoryContract(...)
- no profile field

Step 5: run tests

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/orchestration/ContextAssembler.spec.ts src/__tests__/agents/contracts/fragments.spec.ts
```

Expected:
- PASS

Step 6: commit

```bash
git add src/agents/PortfolioAgent.ts src/agents/orchestration/PortfolioContractLiterals.ts src/agents/orchestration/ContextAssembler.ts src/agents/contracts/memory.contract.ts src/agents/contracts/user.contract.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/orchestration/ContextAssembler.spec.ts src/__tests__/agents/contracts/fragments.spec.ts
git commit -m "refactor: move merchant context to user and bound memory to facts"
```

---

## Task 4: Make AGENTS and SOUL the only always-on behavioral authorities

Objective: remove duplicated shell-level policy that should live in AGENTS or SOUL, while keeping the shell responsible only for interpretation and channel constraints.

Ordering note: execute this immediately after Task 3 in the same implementation pass. Do not leave a long-lived intermediate state where USER/MEMORY semantics changed but the shell prompt still describes the old world.

Files:
- Modify: src/agents/contracts/agents.contract.ts
- Modify: src/agents/contracts/soul.contract.ts
- Modify: src/agents/contracts/content/agents.mandate.md
- Modify: src/agents/contracts/content/soul.mandate.md
- Modify: src/agents/prompts/portfolio.ts
- Modify: src/agents/prompts/utils.ts
- Test: src/__tests__/agents/contracts/fragments.spec.ts
- Test: src/__tests__/agents/prompts/fallbackBody.xml.spec.ts

Step 1: write failing tests

Assert that:
- AGENTS contains orchestration and operating discipline
- SOUL contains persona, values, tone, and anti-pattern guidance
- the shell prompt explains interpretation order, evidence order, and WhatsApp rendering constraints only
- the shell no longer includes MEMORY_RULES_BLOCK or HEARTBEAT_RULES_BLOCK
- Langfuse guard warnings no longer require <memory_rules> or <heartbeat_rules>

Step 2: keep builders thin and move prose to mandate files

Do not push large behavioral blocks into inline TypeScript strings.

Preferred builder pattern:

```ts
return [
  `orchestration=${input.orchestration}`,
  `transfer_targets=${input.transferTargets?.length ? input.transferTargets.join(',') : 'none'}`,
  AGENTS_MANDATE,
].join('\n');
```

And similarly for SOUL.

Step 3: rewrite the shell prompt contract interpretation text

Update it so it accurately reflects the new runtime truth:
- USER replaces PROFILE
- SKILLS is a compact catalog
- PRIMARY_SKILL_DIRECTIVES is the full directive overlay for the primary skill
- POST_CONNECT is an explicit conditional overlay
- MEMORY is continuity only
- HEARTBEAT is a scheduled-turn fact section, not a shell-owned policy block

Step 4: delete prompt utility constants that are no longer used

Remove:
- MEMORY_RULES_BLOCK
- HEARTBEAT_RULES_BLOCK

Step 5: run tests

```bash
pnpm test -- src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/agents/prompts/fallbackBody.xml.spec.ts
```

Expected:
- PASS

Step 6: commit

```bash
git add src/agents/contracts/agents.contract.ts src/agents/contracts/soul.contract.ts src/agents/contracts/content/agents.mandate.md src/agents/contracts/content/soul.mandate.md src/agents/prompts/portfolio.ts src/agents/prompts/utils.ts src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/agents/prompts/fallbackBody.xml.spec.ts
git commit -m "refactor: make agents and soul the only always-on behavioral authorities"
```

---

## Task 5: Rebuild TOOLS as a structured Kyte ecosystem catalog

Objective: make TOOLS informative enough that Kai understands what each exposed tool can access, what business domain it covers, and what hard limits apply.

Files:
- Modify: src/agents/contracts/tools.contract.ts
- Modify: src/agents/contracts/toolRegistry.ts
- Modify: src/agents/PortfolioAgent.ts
- Test: src/__tests__/agents/contracts/toolRegistry.spec.ts
- Test: src/__tests__/agents/contracts/fragments.spec.ts
- Test: src/__tests__/PortfolioAgent.spec.ts
- Reference: docs/architecture/smart-assistant-tools.md
- Reference: docs/architecture/new-endpoints.md

Step 1: write failing tests

Assert that TOOLS rows can emit:
- tool
- purpose
- when
- data_domain
- business_scope
- hard_limits
- critical_constraint only if still needed distinctly from hard_limits

Step 2: expand the tool registry type

Use an explicit descriptor shape:

```ts
export interface CompactToolDescriptor {
  purpose: string;
  when: string;
  dataDomain?: string;
  businessScope?: string;
  hardLimits?: string;
  criticalConstraint?: string;
}
```

Step 3: encode verified Kyte semantics from the docs

For example:

```ts
query_kyte_store: {
  purpose: 'Query the merchant\'s Kyte store data for analysis and grounded recommendations',
  when: 'user_asks_about_store_data_or_current_business_state',
  dataDomain: 'sales|customers|inventory|financials|coupons|team',
  businessScope: 'actual_store_state',
  hardLimits: 'read_only',
}
```

Step 4: update buildToolsContract

Emit structured rows only for currently exposed tools. Keep the existing runtime behavior where tool exposure is bundle-driven.

Step 5: run tests

```bash
pnpm test -- src/__tests__/agents/contracts/toolRegistry.spec.ts src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- PASS

Step 6: commit

```bash
git add src/agents/contracts/tools.contract.ts src/agents/contracts/toolRegistry.ts src/agents/PortfolioAgent.ts src/__tests__/agents/contracts/toolRegistry.spec.ts src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "feat: enrich tools contract with structured kyte metadata"
```

---

## Task 6: Split SKILLS into a catalog plus one primary directive overlay

Objective: keep the current multi-skill runtime while isolating the full directive payload to one explicitly selected primary skill.

Files:
- Modify: src/agents/contracts/skills.contract.ts
- Modify: src/agents/runtime/types.ts
- Modify: src/agents/runtime/RuntimeSelection.ts
- Modify: src/agents/PortfolioAgent.ts
- Test: src/__tests__/agents/contracts/skills.contract.spec.ts
- Test: src/__tests__/agents/runtime/RuntimeSelection.spec.ts
- Test: src/__tests__/PortfolioAgent.spec.ts

Step 1: write failing tests

Assert that:
- SKILLS contains one compact row per resolved skill in current runtime order
- the provisional primary-skill directives section contains the full directive body for exactly one skill
- builtin plus user skills can still coexist in resolvedSkills
- the 3-skill cap remains intact
- primarySkillId is explicit and deterministic

Step 2: enrich the catalog rows without lying about missing fields

Do not assume plain ResolvedSkill has builtin-only fields.
Handle the current type split deliberately.

Safer row target:

```ts
const lines = [
  `skill_id=${skill.id}`,
  `skill_name=${skill.name}`,
  `skill_source=${skill.source}`,
  `allowed_tools=${skill.allowedTools.join('|') || 'none'}`,
  // builtin-only enrichments only after narrowing
];
```

For builtin skills only, add:
- activation_conditions
- trigger_semantics
- behavior goal/response style/question policy/tool policy when useful

For user skills, keep the catalog truthful and compact rather than fabricating unsupported metadata.

Step 3: add a dedicated builder for the primary skill overlay

Use explicit inputs rather than raw array indexing at call sites:

```ts
export function buildPrimarySkillDirectives(input: {
  skills: readonly ResolvedSkill[] | null | undefined;
  primarySkillId: string | null;
}): string {
  // resolve the chosen skill once, then render builtin mandate or user rules
}
```

Step 4: keep policy explicit

Document and test:
- resolvedSkills remains the ranked catalog
- primarySkillId identifies which skill receives a full overlay
- primary skill defaults to the highest-ranked resolved skill unless a future runtime rule overrides it
- this does not change tool exposure rules or resolvedSkills coexistence
- the section name for the overlay is whatever the architecture decision checkpoint selected; avoid baking a provisional label into fixtures before that checkpoint closes

Step 5: run tests

```bash
pnpm test -- src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- PASS

Step 6: commit

```bash
git add src/agents/contracts/skills.contract.ts src/agents/runtime/types.ts src/agents/runtime/RuntimeSelection.ts src/agents/PortfolioAgent.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "feat: split skills catalog from primary skill directives"
```

---

## Task 7: Remove dead legacy sections and keep overlays conditional

Objective: simplify the compiler and eliminate section names that no longer correspond to runtime truth.

Files:
- Modify: src/agents/contracts/ContractCompiler.ts
- Modify: src/agents/PortfolioAgent.ts
- Modify: src/agents/contracts/unsupportedAction.contract.ts
- Delete: src/agents/contracts/content/unsupported-action.mandate.md if unused after removal
- Test: src/__tests__/agents/contracts/ContractCompiler.spec.ts
- Test: src/__tests__/agents/contracts/kyteGate.contract.spec.ts
- Test: src/__tests__/agents/contracts/postConnect.contract.spec.ts

Step 1: write failing tests

Assert that:
- UNSUPPORTED_ACTION is not compiled
- PROFILE is not compiled
- HISTORY is omitted when empty
- KYTE_GATE and POST_CONNECT still return empty string when not applicable
- HEARTBEAT remains conditional

Step 2: delete dead compiler branches

Remove unsupportedAction and profile from:
- ContractCompilerInput
- CompiledContract sections shape
- compileSections()
- PortfolioAgent.compile(...) call site

If unsupportedAction.contract.ts becomes unused, delete it.
If unsupported-action.mandate.md becomes unused, delete it too.

Step 3: keep current overlay builders conditional

Do not rewrite KYTE_GATE or POST_CONNECT semantics beyond preserving the existing pattern:
- facts plus directives only when runtime conditions exist
- empty string otherwise

Step 4: run tests

```bash
pnpm test -- src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/agents/contracts/kyteGate.contract.spec.ts src/__tests__/agents/contracts/postConnect.contract.spec.ts
```

Expected:
- PASS

Step 5: commit

```bash
git add src/agents/contracts/ContractCompiler.ts src/agents/PortfolioAgent.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/agents/contracts/kyteGate.contract.spec.ts src/__tests__/agents/contracts/postConnect.contract.spec.ts src/agents/contracts/unsupportedAction.contract.ts src/agents/contracts/content/unsupported-action.mandate.md
git commit -m "refactor: remove dead contract sections and preserve conditional overlays"
```

---

## Task 8: Update ownership docs, acceptance fixtures, and cleanup searches

Objective: align docs, fixtures, and artifact-level tests with the new contract truth, then remove zombie references.

Execution gate: do not rewrite approved fixtures until the checkpoint decisions are closed, Task 3 and Task 4 are both complete, and the primary overlay section name is no longer provisional.

Files:
- Modify: src/agents/contracts/content/README.md
- Modify: src/agents/contracts/content/method-levels.mandate.md if wording claims more authority than the runtime really grants it
- Modify: docs/architecture/smart-assistant-tools.md only if the tool semantics changed materially
- Modify: src/__tests__/agents/contracts/contract-ownership.spec.ts
- Modify: src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
- Modify: src/__tests__/fixtures/approved/* as needed

Step 1: write failing ownership and acceptance assertions

Assert that:
- AGENTS owns operating discipline
- SOUL owns persona and judgment
- TOOLS owns tool/data grounding
- USER owns merchant context
- MEMORY owns continuity facts only
- SKILLS owns the compact catalog
- PRIMARY_SKILL_DIRECTIVES owns the full skill overlay
- METHOD remains facts-only

Step 2: update the content README

Document:
- always-on sections
- conditional overlays
- explicit primary skill directive semantics
- which files own mandates vs runtime facts

Step 3: run narrow verification before fixture updates

```bash
pnpm test -- src/__tests__/agents/contracts/contract-ownership.spec.ts src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- either PASS or fixture-only drift

Step 4: update fixtures only after validating the new artifact shape is intentional and after confirming that HISTORY/LTM decisions plus the final primary overlay section name are already locked in tests

```bash
UPDATE_FIXTURES=1 pnpm test -- src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
```

Step 5: run a cleanup search for zombie references

```bash
rg -n "UNSUPPORTED_ACTION|<memory_rules>|<heartbeat_rules>|PROFILE\>|PRIMARY_SKILL_DIRECTIVES|MEMORY_RULES_BLOCK|HEARTBEAT_RULES_BLOCK|buildUnsupportedActionContract" src docs
```

Expected:
- only intentional references remain

Step 6: run the full targeted suite

```bash
pnpm test -- src/__tests__/agents/contracts src/__tests__/agents/runtime src/__tests__/agents/prompts/fallbackBody.xml.spec.ts src/__tests__/agents/orchestration/ContextAssembler.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
```

Expected:
- PASS

Step 7: commit

```bash
git add src/agents/contracts/content/README.md src/agents/contracts/content/method-levels.mandate.md docs/architecture/smart-assistant-tools.md src/__tests__/agents/contracts/contract-ownership.spec.ts src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts src/__tests__/fixtures/approved
git commit -m "docs: align ownership and fixtures with authoritative bootstrap model"
```

---

## Per-task smoke suite for high-risk files

Run this after every task that touches ContractCompiler, PortfolioAgent, RuntimeSelection, or the shell prompt:

```bash
pnpm test -- \
  src/__tests__/agents/contracts/ContractCompiler.spec.ts \
  src/__tests__/agents/contracts/fragments.spec.ts \
  src/__tests__/agents/runtime/RuntimeSelection.spec.ts \
  src/__tests__/agents/prompts/fallbackBody.xml.spec.ts \
  src/__tests__/PortfolioAgent.spec.ts
```

Hot spots that deserve extra care because multiple tasks modify them:
- src/agents/PortfolioAgent.ts
- src/agents/contracts/ContractCompiler.ts
- src/agents/prompts/portfolio.ts
- src/__tests__/PortfolioAgent.spec.ts
- src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts

---

## Final verification

Run before opening a PR:

```bash
pnpm test -- src/__tests__/agents/contracts src/__tests__/agents/runtime src/__tests__/agents/orchestration src/__tests__/agents/prompts src/__tests__/PortfolioAgent.spec.ts src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
pnpm lint
pnpm typecheck
```

Expected:
- all targeted tests pass
- no lint failures
- no typecheck regressions

If the repo does not expose one of these scripts, run the nearest equivalent and record it in the PR notes.

---

## Review checklist

Before calling this done, verify all of the following manually:

- no second-pass prompt reload exists anywhere
- AGENTS and SOUL are still always-on
- USER replaced PROFILE in the compiled contract
- MEMORY contains no directives block
- SKILLS is a compact catalog only
- the chosen primary skill overlay section name exists only when primarySkillId is set
- runtime still supports up to 3 resolved skills
- tool exposure is still bundle-driven
- shell prompt no longer duplicates memory/heartbeat policy
- Langfuse prompt warnings no longer require removed sections
- empty HISTORY is not emitted, or HISTORY is removed entirely if that was the checkpoint decision
- dead unsupported-action files and references are removed or intentionally retained with justification

---

## Execution notes

- Keep commits small and ordered exactly like the tasks above.
- Recommended execution order is: Task 1, Architecture decision checkpoint, Task 2, Task 3, Task 4 immediately after Task 3, Task 5, Task 6, Task 7, then Task 8.
- Prefer deleting inert code over preserving compatibility shims that no longer affect runtime output.
- Do not add new prompt authority in TypeScript strings when a mandate file already owns that domain.
- Do not claim richer user-skill metadata than the runtime currently knows how to derive.
- If you discover LTM is now redundant with USER + MEMORY, stop and add one explicit decision note before removing it.
- Before finalizing the implementation, use the simplify and request-code-review skills as required by project convention.

Plan saved to docs/plans/2026-03-28-authoritative-bootstrap-and-conditional-overlays.md.
