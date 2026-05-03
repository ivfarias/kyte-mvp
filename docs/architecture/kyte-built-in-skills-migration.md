# Kyte Built-In Skills Migration

## Overview

Stage 2 moves Kyte feature-gating behavior onto the built-in skill runtime without rewriting the Stage 1 flow.
The migration is parity-first: the goal is to preserve the already-stable connect, upgrade, replay, and post-connect behaviors while changing how the model learns which Kyte path applies on a turn.

Stage 1 shipped the safe version first:

1. `PortfolioAgent` resolved deterministic access facts in code
2. those facts were serialized into `KYTE_GATE_CONTRACT`
3. replay and post-connect continuity stayed in runtime state instead of prompt text

Stage 2 keeps that foundation and adds `SKILLS_CONTRACT` as a model-facing selector layer.

## Why Stage 2 Is Parity-First

This stage intentionally does not treat the migration as a behavior rewrite.
The risky part of the Stage 1 rollout was never choosing between connect vs upgrade vs clarify copy.
The risky part was preserving the operational behavior around continuity, reply precedence, and cache mutation.

Stage 2 therefore keeps the proven side effects inside `PortfolioAgent` and only migrates skill selection:

- gate resolution still happens before model execution
- blocked-intent continuity still uses `pendingUserIntent:<wid>`
- `kyte_connected` replay still runs as a second controlled portfolio pass
- login-link precedence still overrides generic post-connect copy
- deterministic post-connect guidance still comes from runtime facts, not prompt improvisation

This makes the migration testable as "same behavior, new selector path" instead of "new behavior and new architecture at once."

## Responsibilities That Stay In PortfolioAgent

`PortfolioAgent` remains the owner of all runtime state and reply-precedence logic that affects user-visible correctness:

- resolving `kyteFeatureGate` from message + profile facts
- persisting and clearing `pendingUserIntent:<wid>`
- deciding whether a `kyte_connected` turn should replay the cached blocked goal
- deriving deterministic login-link replies from `connect_kyte_account`
- deriving deterministic post-connect replies from connect results plus the blocked goal
- preserving the read-only policy that Kai never claims an in-product Kyte action was executed remotely

The built-in skill runtime does not mutate cache, run replay, or decide final reply precedence.

## How KYTE_GATE And SKILLS Work Together

The compiled contract now exposes both fragments on the same portfolio turn:

- `KYTE_GATE_CONTRACT` contains deterministic access facts such as `allowed`, `reason`, `required_plan`, `offered_plan`, and `intent_mode`
- `SKILLS_CONTRACT` contains the resolved built-in skill rules that correspond to those facts

For Kyte Stage 2, the active built-in skills are:

- `kyte_feature_access_connect`
- `kyte_feature_access_upgrade`
- `kyte_feature_support`
- `kyte_feature_intent_clarify`
- `kyte_feature_recovery_fallback`

`KYTE_GATE_CONTRACT` answers "what is true about access on this turn?"
`SKILLS_CONTRACT` answers "given those facts, what behavior rules should the model follow?"

This keeps the policy split explicit:

- deterministic state stays in code and contracts
- user-facing behavior guidance stays in skills
- mutable operational continuity stays in runtime/cache state

## Why The Kyte Support Expertise Path Was Removed Last

The legacy `KyteSupportAgent` stayed in the live runtime only until the portfolio + skill path proved parity.
Removing it earlier would have mixed two kinds of risk:

- migration risk from introducing `SKILLS_CONTRACT`
- deletion risk from removing an existing execution path

Stage 2 therefore removed the old expertise path only after:

- the Stage 1 parity matrix was locked in tests
- the portfolio prompt was trimmed so `SKILLS` became authoritative
- allowed, denied, clarify, recovery, login-link, post-connect, and replay behaviors were all covered on the new path

Once parity held, the legacy Kyte support handoff, registry entry, prompt, tracing metadata, and startup-schema registration could be deleted safely.

## How This Prepares Stage 3

Stage 3 user-authored skills should target the same runtime path introduced here.
That means:

- no second skill-selection system should be introduced for user-authored skills
- runtime-conditioned built-in skills and user-authored skills should resolve into the same `SKILLS_CONTRACT` surface
- `PortfolioAgent` should continue owning the side effects that depend on deterministic runtime state

The Stage 2 result is a stable split:

- `PortfolioAgent` owns facts, continuity, and reply precedence
- the skill runtime owns behavior selection
- later stages can extend the selector layer without reopening the Stage 1 safety work
