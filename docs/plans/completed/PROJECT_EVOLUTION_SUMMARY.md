# Project Evolution & Architecture Strategy Summary

Based on the planning documents from March 2026, the project has been undergoing a significant architectural evolution. The primary objective is to transition Kai from a multi-agent system with loose prompt-driven behaviors to a **single-orchestrator, contract-first runtime** driven by deterministic logic and reusable skills.

## Core Strategic Goals

1.  **Consolidate Orchestration:** Move away from specialized "Expertise Agents" (e.g., `KyteSupportAgent`) and centralize logic within `PortfolioAgent`.
2.  **Contract-Driven Runtime:** Shift behavioral truth from prompt prose to explicit, compiled contract fragments (e.g., `KYTE_GATE`, `SKILLS`, `POST_CONNECT`).
3.  **Skill-Native Architecture:** Implement a unified skill runtime to handle both built-in product behaviors and future user-authored customizations.
4.  **Robust Kyte Integration:** Secure, deterministic, and read-only integration with Kyte's platform features.

## Key Implementation Tracks

### 1. Kyte Integration & Feature Gating (The "Three-Stage Arc")

A phased approach was designed to roll out feature gating safely before refactoring the underlying architecture.

*   **Stage 1: Safe Rollout:**
    *   Implemented deterministic gate resolution (`KyteFeatureIntentResolver`, `KyteGateResolver`).
    *   Introduced the `KYTE_GATE` contract to expose access state to the model.
    *   Established a read-only policy: Kai guides users but never claims to perform remote writes/activations.
    *   Added persistent intent caching (`pendingUserIntent`) and replay continuity for seamless authentication flows.
    *   **Result:** A business-value rollout without architectural dependencies.

*   **Stage 2: Built-in Skills Migration:**
    *   Refactored Stage 1 behaviors into a reusable **Built-in Skill Runtime**.
    *   Moved specific behaviors (connect, upgrade, support) into atomic skill definitions (`kyte_feature_access_connect`, etc.).
    *   Decommissioned the legacy `KyteSupportAgent`, making `PortfolioAgent` the sole orchestrator.
    *   Ensured parity with Stage 1 behavior via rigorous testing.

*   **Stage 3: User-Authored Skills:**
    *   Extended the skill runtime to support tenant-scoped, user-authored skills stored in `UserProfile`.
    *   Implemented merged resolution (Built-in > User) and validation guardrails.
    *   Added operator-gated tools for authoring and publishing skills.

### 2. Runtime Architecture Consolidation

The runtime was hardened to support the single-orchestrator model.

*   **Contract Runtime:**
    *   **`AGENTS` & `SOUL` Contracts:** Narrowed to strictly define orchestration topology and persona/guardrails.
    *   **`POST_CONNECT` Contract:** Created to handle post-authentication guidance deterministically, removing improvisation.
    *   **Tool Segmentation:** Implemented **Runtime Bundles** (core, kyte, heartbeat, etc.) to conditionally expose tools based on context, reducing the prompt context window and safety risks.

*   **Service Extraction:**
    *   Extracted `KyteAccountConnectionService` from the tool layer to separate orchestration from business logic.
    *   Implemented a proper **Cache Lock** primitive to handle concurrent authentication requests safely.

### 3. Observability & Developer Experience

Improvements were made to ensure the new complex runtime is debuggable.

*   **Dev Terminal Overhaul:**
    *   Implemented `DevSessionCollector` to generate structured JSON reports and terminal summaries of sessions.
    *   Enhanced lifecycle observability to track tool calls and handoffs accurately without relying on history fallbacks.
    *   Added "System-Agnostic" onboarding traces to verify behavior without live API dependencies.

### 4. Codebase Health

*   **Simplify & Review:** A risk-tiered strategy (Critical -> High -> Medium -> Stable) was adopted to systematically simplify code and conduct reviews, ensuring production readiness for the new architecture.

## Summary of Completed Capabilities

| Capability | Description |
| :--- | :--- |
| **Auth V3** | Unified auth flow with locking, caching, and merged account handling. |
| **Gating** | Deterministic access control mapped to Kyte plans (Free, Pro, Grow, Prime). |
| **Skills** | A unified runtime for Built-in (Kyte, Heartbeat) and User-defined behaviors. |
| **Contracts** | Model context constructed via typed fragments (`SKILLS`, `KYTE_GATE`, `METHOD`). |
| **Orchestration** | `PortfolioAgent` as the single source of truth, managing continuity and precedence. |

This evolution moves the codebase towards a **"One Orchestrator + Deterministic Contracts + Reusable Skills"** architecture, aligning with the long-term vision of an extensible, safe, and observable business assistant.
