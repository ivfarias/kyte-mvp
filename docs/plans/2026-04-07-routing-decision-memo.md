# Routing Decision Memo

**Question:** Should Kai keep its current deterministic-first router, move to a hybrid router, or move to a model-first router?

**Decision horizon:** near-term architecture choice for routing, skill activation, and tool-bundle exposure.

**Evidence base:**

- [forensic-audit-final.md](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/docs/plans/forensic-audit-final.md)
- [TurnAnalysis.ts](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/src/agents/runtime/TurnAnalysis.ts)
- [SkillResolver.ts](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/src/agents/skills/SkillResolver.ts)
- [RuntimeSelection.ts](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/src/agents/runtime/RuntimeSelection.ts)
- [KyteFeatureIntentResolver.ts](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/src/agents/kyte/KyteFeatureIntentResolver.ts)
- [runtimeBundles.ts](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/src/tools/portfolio/runtimeBundles.ts)

## Executive Summary

The current router is deterministic-first, not model-first. That is proven. What is not proven is that this is already harming users badly enough to justify a full rewrite.

The best decision today is **Hybrid Router**.

Reason:

- it addresses the real weakness in the current system, which is semantic brittleness
- it preserves the real strengths of the current system, which are predictability, bounded tool exposure, and testability
- it avoids making a large architectural bet before production telemetry proves the current router is materially failing

## Current State

Today the routing stack works like this:

1. `TurnAnalysis` computes deterministic candidates and primary intent first.
2. `SemanticIntentClassifier` runs only on a narrow subset of turns.
3. `RuntimeSelection` resolves skills from candidate IDs, runtime booleans, priorities, and a hard cap.
4. Kyte feature routing depends on fixed taxonomy scoring before capability gating.
5. Tool-bundle exposure depends on gates and regex/continuation heuristics.

Practical meaning:

- the model can influence some ambiguous turns
- the model does not act as the main routing judge
- phrase and taxonomy matching still control many first-pass outcomes

## What The Current Structure Lacks

The main weakness is not control. It is semantic recall.

What it lacks:

- robust handling of paraphrases that do not match trigger wording
- graceful handling of mixed-intent turns outside a few explicit arbitration cases
- a semantic path for Kyte feature discovery when taxonomy terms are weak or absent
- a way for the model to rank candidate skills/tools before deterministic caps remove options

What it still does well:

- bounds tool exposure
- keeps routing understandable
- is easier to regression-test
- makes failures easier to localize

## Bad UX Risk

The code proves the following failure modes are plausible:

- semantically valid intent can miss a route because wording misses trigger/taxonomy terms
- similar requests can route differently based on phrasing
- a relevant skill can fail to activate before the model has a chance to help
- Kyte capability/tool paths can stay hidden when feature intent is real but phrased differently

What is **not** proven:

- that these failures are frequent in production
- that users are already being harmed enough to justify a full rewrite

## Hybrid Router

### What it means

Move semantic judgment earlier, but keep deterministic rules as guardrails.

Example shape:

- deterministic rules produce candidate skills/tools/bundles
- model ranks or selects among candidates
- deterministic constraints still gate unsafe or impossible actions
- fallback to deterministic-only when semantic confidence is low

### Technical justification

This targets the actual weakness without discarding the actual strengths.

It improves:

- semantic recall
- mixed-intent handling
- routing consistency across paraphrases

Without losing:

- bounded tool exposure
- deterministic safety rails
- explainable routing traces

### Benefits

- best balance of flexibility and control
- reduces literal-trigger brittleness
- lets you instrument semantic value before committing to a full rewrite
- lower risk than model-first routing

### Costs

- more moving parts
- more tracing/observability work
- harder tests than pure deterministic routing
- possible conflicts between model preference and deterministic caps unless contracts are explicit

### When this is the right choice

- if you want better semantic behavior
- if you do not yet have proof that full model-first routing is worth the cost/risk
- if you want an incremental path with rollback safety

## Option B: Model-First Router

### What it means

Make the model the primary judge of:

- turn intent
- skill activation
- tool-bundle exposure
- possibly candidate ordering

Deterministic logic becomes mostly guardrails and hard constraints.

### Technical justification

Choose this only if:

- semantic coverage is the main product requirement
- deterministic routing is demonstrably blocking product quality
- you are willing to pay higher debugging and reliability costs

### Benefits

- strongest semantic generalization
- lowest dependence on brittle trigger inventories
- best fit for users who express intent in diverse ways

### Costs

- highest latency/cost
- weakest determinism
- hardest to debug and verify
- greater risk of over-triggering or inconsistent routing unless guardrails are very strong

### When this is the right choice

- only after telemetry shows the current router or a hybrid router is still materially underperforming

## Recommendation

Choose **Hybrid Router**.

Reasoning:

- Option C solves the wrong problem too early; the repo does not yet prove production harm large enough to justify that risk.
- Option B directly addresses the proven design gap: semantic judgment is too late and too narrow, while keeping deterministic safety boundaries.

## Suggested Rollout

### Phase 1: Observability First

Add routing traces for:

- deterministic primary intent
- whether `classifyIntent` ran
- whether semantic override changed the result
- chosen skills before and after capping
- whether Kyte taxonomy matched
- exposed tool bundles

Success criterion:

- a week of traces can tell you where deterministic routing and semantic arbitration disagree

### Phase 2: Hybridize One Boundary At A Time

Start with the highest-value weak point:

- semantic ranking of skill candidates before final capping, or
- semantic fallback for Kyte feature routing when taxonomy misses

Success criterion:

- improved routing coverage without widening tool exposure incorrectly

### Phase 3: Re-evaluate

After telemetry and one hybrid phase, decide:

- keep hybrid
- expand hybridization
- or justify a model-first router with evidence

## Decision Criteria

Use these to revisit the decision:

- Do traces show frequent deterministic misses for semantically clear requests?
- Are trigger and taxonomy lists growing faster than the team can maintain well?
- Do users frequently rephrase before Kai routes correctly?
- Does semantic arbitration materially outperform deterministic-first behavior on sampled turns?
- Can the team support the testing and observability burden of a less deterministic router?

## Bottom Line

The current router lacks semantic flexibility more than it lacks correctness. It can create bad UX through brittle phrasing dependence, but that harm is still a plausible risk, not a proven production fact.

That makes **hybrid routing** the technically justified next move:

- not because model-first is fashionable
- not because deterministic routing is proven broken
- but because the current design’s main weakness is narrow semantic recall, and a hybrid design is the lowest-risk way to address it.
