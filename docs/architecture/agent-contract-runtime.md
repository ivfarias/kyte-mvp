# Agent Contract Runtime

## Overview

Kai's orchestration runtime uses a contract-compiled execution path by default.
The runtime composes prompt/system context from independent contract fragments and injects the compiled artifact as a system message before agent execution.

## Contract Fragments

The contract layer is split into deterministic fragments:

- `agents` (`src/agents/contracts/agents.contract.ts`)
- `soul` (`src/agents/contracts/soul.contract.ts`)
- `tools` (`src/agents/contracts/tools.contract.ts`)
- `method` (`src/agents/contracts/method.contract.ts`)
- `heartbeat` (`src/agents/contracts/heartbeat.contract.ts`, optional)

Each fragment is built by a pure function and compiled at runtime.
Kyte gating follows the same rule: `KYTE_GATE_CONTRACT` contains only deterministic gate facts the model needs for the current turn.

## Compile Flow

1. `OnboardingBootstrapPolicy` applies one-shot onboarding seeding/acknowledgement when needed.
2. `ContextAssembler` windows history (default 12 messages) and assembles `memory`, `business`, `ltm`, and `profile` literals.
3. `PortfolioAgent.resolveToolDescriptors` derives tool descriptors from runtime tool registration (including `isEnabled` checks).
4. `PortfolioAgent` optionally builds `HEARTBEAT_CONTRACT` from `metadata.heartbeat` when invocation comes from heartbeat rules.
5. `ContractCompiler` sanitizes injected literals and enforces prompt budgets:
   - per section: `bootstrapMaxChars`
   - total payload: `bootstrapTotalMaxChars`
6. The compiled contract system item is prepended before user input on every run.

## Kyte Runtime Boundary

Stage 1 keeps the boundary explicit:

- deterministic Kyte gate facts stay in `KYTE_GATE_CONTRACT`
- mutable continuity state such as `pendingUserIntent:<wid>` stays in runtime cache
- mutable concurrency state such as `kyteAuthLock:<wid>` stays in runtime cache

These runtime/cache services are intended to carry forward unchanged when Stage 2 moves Kyte behavior into built-in skills.

## Runtime Hardening

`runWithPolicies` (`src/agents/core/runWithPolicies.ts`) wraps OpenAI run calls with:

- bounded retry for tool-related transient failures
- mapped error codes for max-turn and guardrail exceptions
- trace grouping keyed by `requestId:sessionId`
- typed handoff payload slot for run-context propagation

## Tenant Safety

Tenant isolation protections include:

- `assertTenantScopeMatch` in `UserSessionService`
- scope checks when reusing existing conversation sessions
- scope checks in `ConversationThreadManager` load/save API paths
- scope propagation from `PortfolioAgent` and WhatsApp ingress session setup

## WhatsApp Budget Guard

`WhatsAppController` enforces request budget (`45s`) and queues remaining messages to async background handling to avoid Vercel timeout overruns.

## Tenant Safety Checklist

- [x] Session reuse validates `aid/uid/wid` scope
- [x] Conversation append path validates scope before remote write
- [x] Scope is passed from orchestration context where available
- [x] Mismatch throws `TENANT_SCOPE_MISMATCH`
