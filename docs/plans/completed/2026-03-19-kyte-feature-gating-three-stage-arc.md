# Kyte Feature Gating Three-Stage Arc

This plan was split into three phases so the full arc is explicit without forcing all of it into one implementation batch.

Why the split:
- The original version combined three changes in one pass:
  - shipping deterministic Kyte gating
  - introducing built-in skill primitives
  - removing the Kyte expertise-agent path
- That architecture is coherent, but it is too much surface area for one implementation batch.
- The safer delivery path is:
  - Stage 1: ship gating, offer-plan policy, replay continuity, and direct portfolio handling
  - Stage 2: migrate that behavior into reusable built-in skills and remove the legacy Kyte support agent path
  - Stage 3: enable profile-backed user-authored skills on the same runtime path

The intent behind the split:
- We still want the end-state to be one orchestrator plus built-in skills.
- We do not want to block feature delivery on the full built-in skill infrastructure landing first.
- We do not want to delete the Kyte support agent path in the same pass where we are proving the gating loop.
- We do want the later user-authored skills feature to plug into the same runtime path, but that should come after the built-in path is proven.

Decision record:
- Access checks stay deterministic and code-driven.
- `requiredPlan` and `offeredPlan` are separate concepts.
- `pendingUserIntent` must persist across turns via cache.
- Stage 1 keeps the built-in-skills future in mind, but does not require it.
- Stage 2 reuses the same `KYTE_GATE` contract and tools rather than redesigning the flow.
- Stage 3 should reuse the built-in skill runtime from Stage 2 rather than introducing a second skill system.
- The existing user-skills plan is the right destination for Stage 3, but it should not be treated as a prerequisite for Stage 1.

Implementation plans:
- Stage 1: [2026-03-19-kyte-feature-gating-stage-1-safe-rollout.md](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/docs/plans/2026-03-19-kyte-feature-gating-stage-1-safe-rollout.md)
- Stage 2: [2026-03-19-kyte-feature-gating-stage-2-built-in-skills-migration.md](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/docs/plans/2026-03-19-kyte-feature-gating-stage-2-built-in-skills-migration.md)
- Stage 3: [2026-03-19-kyte-feature-gating-stage-3-user-authored-skills.md](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/docs/plans/2026-03-19-kyte-feature-gating-stage-3-user-authored-skills.md)

Phase semantics:
- Stage 1 is the business-value rollout.
- Stage 2 is the architecture consolidation.
- Stage 3 is the extensibility layer for profile-backed, user-authored skills.

Three-stage arc:
1. Stage 1 proves the user-facing Kyte gating loop with minimal architectural change.
2. Stage 2 moves the proven behavior into the shared built-in skill runtime and removes the legacy Kyte support path.
3. Stage 3 adds profile-backed, user-authored skills on top of the same runtime so built-in and user skills share one execution model.

Dependency guidance:
- Stage 1 does not depend on Stage 2 or Stage 3.
- Stage 2 should land before Stage 3 if we want user-authored skills to reuse the same runtime path cleanly.
- Stage 3 may proceed in parallel only if it is explicitly refactored to target the Stage 2 built-in skill runtime instead of inventing a separate path.

Recommended execution order:
1. Implement Stage 1 and verify the live gating loop works end to end.
2. Let the product/UX team validate the copy, offer policy, and replay behavior.
3. Implement Stage 2 once the Stage 1 behavior is stable and accepted.
4. Rebase or update [2026-03-19-kyte-feature-gating-stage-3-user-authored-skills.md](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/docs/plans/2026-03-19-kyte-feature-gating-stage-3-user-authored-skills.md) so its runtime assumptions explicitly target the Stage 2 built-in skill path.
5. Implement Stage 3 after the shared skill runtime is stable.
