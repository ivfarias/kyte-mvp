# Semantic Intent Routing vs OpenAI Agents SDK Primitives

Date: 2026-03-27
Scope: TurnAnalysis + RuntimeSelection semantic-intent cleanup

Important: Context7 MCP was not available in this execution environment, so SDK-reference verification below is based on existing project usage patterns and direct code inspection only.

| Concern | Current Kai logic | Native SDK primitive | Decision |
|---|---|---|---|
| Runtime user/app state threading | `AppRunContext` propagated through runtime analysis and selection | `RunContext` | Keep custom shape; continue passing app state through runtime context
| Mixed-intent classification (Kyte + specialist arbitration) | Custom semantic classifier with strict JSON schema and arbitration relationship (`single_topic` / `mixed_goal` / `unclear`) | No direct primitive that replaces this domain arbitration | Keep custom
| Deterministic renderer selection | RuntimeSelection derives deterministic branches (`capability_report`, `login_link`, `post_connect`, `mixed_intent_clarification`) | No direct primitive; this is app policy | Keep custom
| Tool invocation policy flags | `policyFlags` computed from runtime artifacts and gate reason | Guardrails can constrain tool calls, but not replace all runtime gating logic here | Keep custom now; evaluate future guardrail migration for narrowly tool-scoped checks
| Specialist takeover flow | Contract composition with resolved skills | `handoffs` / agents-as-tools | Defer; outside this refactor

## Findings

1. No dead custom branch was found in `TurnAnalysis.ts` or `RuntimeSelection.ts` that can be safely replaced by a native SDK primitive without changing behavior.
2. The semantic arbitration refactor is compatible with current architecture: deterministic protocol turns stay deterministic, and semantic arbitration is narrow/scoped.
3. No additional SDK-driven code rewrites were applied in this pass.

## Follow-up

When Context7 MCP is available, re-run this audit against `/openai/openai-agents-js` and attach direct references for each primitive comparison above.
