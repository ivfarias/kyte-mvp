# Kai User Skills

## Overview

Stage 3 adds tenant-scoped, user-authored skills to the contract-first portfolio runtime.
The goal is extension, not replacement: user skills use the same `PortfolioAgent` assembly path, the same `SKILLS_CONTRACT` surface, and the same resolver family that now handles built-in Kyte, heartbeat, operator, and specialist skills.

## Why User Skills Are Structured Profile Data

User-authored skills are stored as validated profile data, not raw prompt files.
That choice is deliberate:

- the profile API is already the tenant-scoped persistence boundary
- `SkillDefinitionSchema` provides bounded structure for triggers, behavior, and allowed tools
- the runtime can validate and sanitize stored skills before model exposure
- operators can manage skills through normal profile updates instead of filesystem state

This keeps storage portable across environments and avoids introducing a second packaging or deployment system in Stage 3.

## Runtime Model

Stage 3 does not add a second resolver or a second prompt format.
The runtime path remains:

1. `PortfolioAgent` assembles deterministic runtime context
2. built-in and user-authored skills resolve through the shared resolver
3. matching results serialize through the existing `SKILLS_CONTRACT`
4. the compiled contract is injected through the current portfolio contract assembly

That preserves the current split:

- `PortfolioAgent` owns runtime facts, continuity, and reply precedence
- the skill runtime owns behavior selection

The live topology is now:

- `AGENTS_CONTRACT`
  - `orchestration=single_orchestrator`
  - `transfer_targets=none`

Specialist guidance such as finance, operations, retail, and digital now resolves as built-in skills instead of live expertise handoffs.

## Ordering And Cap Rules

Built-in skills remain first-class and sort ahead of user-authored skills when both match.
That is intentional safety policy, especially for Kyte gating, heartbeat turns, operator flows, and specialist-advisor turns.

The merged resolver applies a global cap of `3` resolved skills per turn.
That means a safety-critical turn can legitimately leave no room for user-authored skills if built-ins already consume the cap.

## Feature Flags And Operator Gating

Two gates must both be respected:

- runtime exposure of user-authored skills depends on `ENABLE_USER_SKILLS`
- skill-management tools are operator-only and require either:
  - `flags.canManageSkills === true`
  - `metadata.canManageSkills === true`
  - the dedicated dev flag `flags.skillManagementDevMode === true` or `metadata.skillManagementDevMode === true`

Non-operator contexts must not receive the skill-management tools, and user-authored skills must not be allowed to request those internal tools through `allowedTools`.

The operator flow also has a built-in guidance layer:

- `operator_skill_authoring` resolves only when operator access is enabled
- it pushes the safe sequence `list_skills -> save_skill_draft -> test_skill_draft -> publish_skill`
- it must not leak to shopper contexts

## Dev Terminal Smoke Path

`src/presentation/cli/dev-terminal.ts` exports `buildDevTerminalContext()` for local smoke tests and operator-only workflows.
When `DEV_TERMINAL_SKILL_AUTHORING=1` is set, the helper enables the dedicated skill-management dev flag automatically.

Example:

```ts
const ctx = buildDevTerminalContext({
  userId: '5511999999999',
  skillAuthoring: true,
});
```

That helper is intentionally small.
Stage 3 does not add a new interactive skill-authoring runtime to the CLI itself.
It only provides a clean context builder for local smoke tests and follow-up tooling.

## What Stage 3 Does Not Do

Stage 3 intentionally does not add:

- raw prompt packs on disk
- tool execution graphs for authored skills
- subagent orchestration inside authored skills
- export/import packaging for authored skills

User-authored skills also do not replace built-in safety or specialist skills.
They coexist on the same resolver surface and are still bounded by tool allowlists, publication state, and the global resolved-skill cap.

Those can be explored later as separate follow-up work once the shared-runtime contract is proven stable.
