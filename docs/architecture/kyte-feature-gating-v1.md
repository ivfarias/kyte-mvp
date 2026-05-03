# Kyte Feature Gating V1

## Overview

Stage 1 ships a deterministic Kyte feature-gating loop inside `PortfolioAgent` without introducing the built-in skill runtime yet.
The goal is to make feature access checks, upgrade/reactivation policy, and replay continuity explicit in code before the later Stage 2 skill migration.

## Why The Gate Lives Outside Prompt Text

The access decision is resolved before model execution in code, not inferred from natural-language prompt text.

`PortfolioAgent` now:

1. resolves high-confidence Phase 1 Kyte feature intent from the latest user message
2. checks access with `KyteCapabilityService`
3. derives `requiredPlan` and `offeredPlan`
4. serializes only the deterministic model-facing gate facts into `KYTE_GATE_CONTRACT`
5. injects that contract into the compiled runtime prompt

This keeps the decision path deterministic, testable, and reusable by later stages.

## Why Stage 1 Handles The Flow Directly In Portfolio

Stage 1 intentionally keeps the behavior portfolio-native:

- no built-in skill runtime is required yet
- the legacy `KyteSupportAgent` can remain on disk temporarily
- the user-facing gating loop can be validated with lower migration risk

The prompt is still responsible for response behavior, but it consumes a deterministic `KYTE_GATE` fact instead of inventing access policy.

## Required Plan vs Offered Plan

These are intentionally different values:

- `requiredPlan`: the minimum plan that unlocks the requested feature
- `offeredPlan`: the plan Kai should pitch in the upgrade/reactivation CTA

`offeredPlan` may be higher than `requiredPlan` when an explicit commercial policy exists, but it must never be lower.
This lets product/commercial policy evolve without weakening the underlying feature gate.

## Why Pending User Intent Is Cache-Backed

When a user is blocked on account connection, the original action request must survive across turns.

Stage 1 stores that request in cache under `pendingUserIntent:<wid>` with a 30-minute TTL so that:

- the blocked intent is preserved after `connect_kyte_account`
- a later `kyte_connected` turn can replay the original request automatically
- Kai does not need to ask the user to repeat what they already asked for

Replay is treated as a second model run and wrapped in its own observability span.
The cached replay intent remains runtime-only state; it is not serialized into `KYTE_GATE_CONTRACT`.

## Why Auth Locks Stay Runtime-Only

Stage 1 account-connection concurrency is enforced by runtime cache locks such as `kyteAuthLock:<wid>`.
Those locks are operational state, not model context, so they must stay outside contracts and prompts.
Stage 2 should reuse the same runtime lock and continuity services rather than re-encoding them into model-visible fragments.

## Phase 1 Rollout Scope

Stage 1 is intentionally limited to the rollout allowlist:

- `inventory_control`
- `online_catalog_orders`
- `online_payment`
- `delivery_options`
- `product_variations`
- `open_orders_management`
- `customer_credit`

The taxonomy may know about future features such as `supplier_management`, but Stage 1 gate resolution must still return `null` for any feature outside the allowlist.

## Deferred To Stage 2

Stage 1 does not:

- introduce built-in skill primitives
- migrate Kyte behavior into `SKILLS_CONTRACT`
- remove `KyteSupportAgent` from the live runtime

Those changes belong to Stage 2, after the direct gated flow is validated end to end.
