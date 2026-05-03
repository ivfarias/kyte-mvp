# Kyte Business Assistant (Kai)

Kai is a focused WhatsApp business assistant built on the OpenAI Agents SDK. The system pairs a conversational **PortfolioAgent** (the store owner's personal strategist) with **Specialist Skills** (Finance, Operations, Retail, Digital) that provide domain-specific insights and guidance for small business owners.

## 🏗 Architecture Overview

```
┌───────────────────────────────────────────────┐
│ PortfolioAgent ("Kai")                       │
│ - Orchestrator & Strategic Manager           │
│ - Greets customers in PT/ES/EN               │
│ - Resolves simple requests directly          │
│ - Delegates to Specialist Skills            │
└───────────────────────────────────────────────┘
                     │ Skill Resolution
                     ▼
┌───────────────────────────────────────────────┐
│ Specialist Skills (Builtin)                   │
│ - Finance: Cash flow, payments, budgeting   │
│ - Operations: Inventory, suppliers, routines │
│ - Retail: Loyalty, customer service         │
│ - Digital: Social media, marketing strategy │
│ + Capability: Capability-report generation   │
│ + Kyte (connected): Post-connect flows       │
└───────────────────────────────────────────────┘
```

### Core Components

- **Agents (`src/agents/`)**
  - `PortfolioAgent.ts` drives every WhatsApp conversation, builds context (profile + locale), and orchestrates between direct tool execution and skill delegation.
  - **Contracts (`src/agents/contracts/`)**: Compile-time contract literals (KYTE_GATE_CONTRACT, SKILLS_CONTRACT, TOOLS_CONTRACT, SOUL_CONTRACT, etc.) injected into agent prompts.
  - **Runtime (`src/agents/runtime/`)**: Turn analysis, semantic intent classification, runtime selection, recent context extraction, and capability rendering.
  - **Skill Runtime (`src/agents/skills/`)**: `SkillResolver`, `SkillValidator`, `BuiltinSkillRegistry`, and `BuiltinSkillMatching` manage skill lifecycle and resolution.
  - **Builtin Skills (`src/agents/skills/builtin/`)**
    - `specialists/`: Domain skills for `Finance`, `Operations`, `Retail`, and `Digital`
    - `capability/`: Capability-report generation
    - `kyte/connected/`: Post-connect account flows
    - `heartbeat/`: Reminder scheduling and management
    - `operator/`: Operator-gated skill management
    - `helpers.ts`: Shared builtin skill utilities
  - **Kyte (`src/agents/kyte/`)**: `KyteGateResolver`, `KyteFeatureIntentResolver`, `KyteOfferPlanResolver`, `KyteAccountConnectionService`, and `featureTaxonomy.ts`
  - **Orchestration (`src/agents/orchestration/`)**: `ContextAssembler`, `HeartbeatOrchestrator`, `OnboardingBootstrapPolicy`, and `PortfolioContractLiterals`
- **Tools (`src/tools/`)**
  - `portfolio/`: `get_user_profile`, `update_user_profile`, `suggest_kyte`, `ingest_user_file`, `runtimeBundles`, `exposurePolicy`
  - `shared/`: `connect_kyte_account`, `get_kyte_upgrade_link`, `search_kyte_docs`, `get_kyte_price`
  - `kyte/`: Store query tool
  - `profile/`: User profile tools
  - `heartbeat/`: `schedule_reminder`, `list_reminders`, `delete_reminder`
  - `skills/`: Skill authoring and management (operator-gated): `save_skill_draft`, `test_skill_draft`, `publish_skill`, `delete_skill`, `list_skills`
  - `files/`: File ingestion (CSV, XLSX)
  - `utilities/`: Shared error responses, localization helpers, service validation
- **Persistence & context (`src/infrastructure/persistence/`)**
  - `services/`: `UserProfileService`, `UserProfileRepository`, `CacheService`, `WhatsAppService`, `ConversationThreadManager`, `LocaleManager`, `HeartbeatRuleService`, `ProfileFeatureFlags`, `KyteCapabilityService`, `MediaProcessingService`, `UserSessionService`, `SdkSessionAdapter`, `ProfileCache`
  - `repositories/`: `HeartbeatRuleRepository`
- **WhatsApp ingress**
  - `src/presentation/web/`: Fastify routes and controllers
  - `src/infrastructure/messaging/WhatsAppRouter.ts`: Event routing and deduplication
  - `src/infrastructure/transport/whatsapp/`: Inbound pipeline, chunker, and fallbacks
- **External Clients (`src/infrastructure/external/clients/`)**: Kyte Auth, Memory, Profile, SmartAssistant, Conversation History, and HTTP (with retry policies)
- **Langfuse Observability (`src/infrastructure/langfuse/`)**: Telemetry, prompts, and tracing instrumentation
- **Cron (`src/infrastructure/cron/`)**: `PostInactivityMemoryCron` — extracts and persists conversation memory after user inactivity

### Contract Runtime Notes

- `PortfolioAgent` compiles and injects `KYTE_GATE_CONTRACT` and `SKILLS_CONTRACT` when a Kyte gated feature request is detected.
- Built-in Kyte skills select the correct connect, upgrade, support, clarify, or recovery behavior from deterministic gate facts instead of relying on hard-coded prompt branching.
- Upgrade and reactivation CTAs use a generated `get_kyte_upgrade_link` deeplink.
- Account-connection continuity stores the blocked action in cache under `pendingUserIntent:<wid>` so a later `kyte_connected` turn can replay the original request automatically.
- Deterministic post-connect replies for `new_user`, `existing_user`, and `login_completed` stay owned by `PortfolioAgent`.

### User-Authored Skills (Stage 3)

User-authored skills extend the contract runtime with tenant-scoped, operator-created skills.
- User skills resolve through `SkillResolver` and serialize into `SKILLS_CONTRACT`.
- Built-in skills sort ahead of user-authored skills when both match a turn.
- A global `3`-skill cap is applied across both sources.
- User-authored skills only appear when `ENABLE_USER_SKILLS=1`, the skill is `published`, and its triggers match the turn.
- Operator-only skill-management tools (`save_skill_draft`, `test_skill_draft`, `publish_skill`, `delete_skill`) remain gated to operator contexts.

Architecture notes: [docs/architecture/kai-user-skills.md](docs/architecture/kai-user-skills.md).

### Identity System

Kai uses a **multi-tenant identity system** that manages three distinct identifier types:

- **wid** (WhatsApp ID): Customer identifier (phone number format, e.g., `5511991604758`)
- **aid** (Account ID): Store/tenant identifier (alphanumeric, e.g., `ZCbY4s4BpUcMPj`)
- **uid** (User ID): Internal staff identifier (alphanumeric, e.g., Firebase UID)

All identifiers flow from `AppRunContext` (single source of truth).

## 🔧 Available Tools

| Tool | Description |
| --- | --- |
| `get_user_profile` | Returns the stored business profile. |
| `update_user_profile` | Updates business insights and onboarding answers. |
| `connect_kyte_account` | Connects the user's WhatsApp to their Kyte account. |
| `get_kyte_upgrade_link` | Generates a direct upgrade or reactivation link. |
| `search_kyte_docs` | Queries Kyte documentation for product support. |
| `get_kyte_price` | Retrieves current Kyte pricing and plans. |
| `schedule_reminder` | Creates a reminder for the user via the Heartbeat system. |
| `list_reminders` | Lists active reminders for the user. |
| `delete_reminder` | Removes a scheduled reminder. |
| `ingest_user_file` | Parses files (CSV, XLSX, etc.) provided by the user. |
| `suggest_kyte` | Provides a one-sentence benefit and a Kyte link when relevant. |
| `save_skill_draft` | Saves a draft user-authored skill (operator-gated). |
| `test_skill_draft` | Tests a skill draft against a prompt (operator-gated). |
| `publish_skill` | Publishes a user-authored skill (operator-gated). |
| `delete_skill` | Deletes a user-authored skill (operator-gated). |
| `list_skills` | Lists published user-authored skills (operator-gated). |

All tools rely on shared utility helpers in `src/tools/utilities/` for consistent error responses, localization, and service validation.

## 🌐 Infrastructure & Configuration

1. **Environment**
   - Copy `.env.example` to `.env` and supply: `MONGODB_CONNECTION_STRING`, `OPENAI_API_KEY`, WhatsApp credentials, and Kyte Auth/API details.
2. **Services**
   - `UserProfileService` owns profile + session persistence and conversation history.
   - `WhatsAppService` wires Meta webhooks to the router and handles outbound message chunking.
3. **Routing** (`src/server.ts`)
   - `/health`: Health check.
   - `/api/v2/webhook`: WhatsApp webhook entry point.
   - `/kai`: Direct agent messaging endpoint.
   - `/kai/validate-phone`: Kyte account validation.
   - `/create-conversation-session`: Session initialization.
   - `/api/v2/cron/post-inactivity-memory`: Inactivity memory extraction worker.

## 🚀 Development Workflow

```bash
pnpm install                    # install dependencies
pnpm run dev                    # start Fastify server
pnpm run dev:terminal           # talk to Kai via CLI
pnpm run dev:terminal:trace     # CLI with live trace observability
pnpm run test                   # execute Vitest suite
pnpm run type-check             # type validation
```

### Operator Skill Smoke Tests

For local smoke tests around operator-only skill management, set `DEV_TERMINAL_SKILL_AUTHORING=1` to enable the operator gating helpers in the CLI dev terminal.

### QA Scenarios

Manual test scenarios are available in [docs/qa/](docs/qa/):
- [Kyte Auth & Gating](docs/qa/kyte-auth-and-gating.md)
- [User-Authored Skills](docs/qa/user-skills.md)
- [Dev Terminal Observability](docs/qa/dev-terminal-observability.md)

## 📂 Repository Layout

```
src/
  agents/
    contracts/              # Compile-time contract literals and compiler
    core/                   # OpenAI SDK adapter and runWithPolicies
    kyte/                   # Kyte gating, feature resolution, account connection
    orchestration/          # ContextAssembler, HeartbeatOrchestrator, BootstrapPolicy
    prompts/                # Portfolio prompt sources and utilities
    runtime/                # TurnAnalysis, SemanticIntentClassifier, RuntimeSelection
    skills/                 # SkillResolver, SkillValidator, BuiltinSkillRegistry
      builtin/
        capability/         # Capability-report generation
        heartbeat/          # Reminder scheduling
        kyte/connected/     # Post-connect account flows
        operator/           # Operator-gated skill management
        specialists/       # Finance, Operations, Retail, Digital
    utils/                  # DevTerminal, ToolCallTracker, tracing, lifecycle
  infrastructure/
    cron/                   # PostInactivityMemoryCron
    external/clients/      # Auth, Memory, Profile, SmartAssistant, Conversation, HTTP
    langfuse/              # Telemetry, observability, prompts
    messaging/             # WhatsAppRouter
    persistence/
      repositories/       # HeartbeatRuleRepository
      services/           # UserProfile, Cache, WhatsApp, Locale, Heartbeat, etc.
    transport/whatsapp/   # Inbound pipeline, chunker, fallbacks
  presentation/
    api/heartbeat/         # Heartbeat tick endpoint
    cli/                  # Dev terminal, guards, scenarios, media harness
    web/                  # Fastify routes, controllers, schemas
  shared/
    config/               # Application config
    constants/            # Agent, tool, and domain constants
    conversation/        # Assistant output composition
    errors/               # AppError, error sanitizer, Fastify mapper
    mappers/             # UserProfile and conversation mappers
    types/
      agent/              # AgentContext, Identity schemas
      identity/          # WidSchema, AidSchema, UidSchema
      UserProfile.ts     # User profile types
      AppRunContext.ts   # MutableRunContext, FeatureFlags, ToolContextEnvelope
      Skill.ts           # SkillDefinition, BuiltinSkillDefinition
      HeartbeatRule.ts  # Heartbeat rule types
      TenantScope.ts     # Tenant scoping types
      WhatsAppTypes.ts  # WhatsApp event and message types
    utils/               # Logging, string helpers, safe JSON, validation
      validation/        # Context and identity validators
  tools/
    files/               # File ingestion
    heartbeat/          # Reminder tools
    kyte/               # Store query tool
    portfolio/          # Profile, file, and exposure tools
    profile/            # User profile read/write
    shared/             # Kyte shared tools (connect, upgrade, docs, price)
    skills/             # Skill authoring and management
    utilities/          # Error responses, localization, service validation
    validation/         # Schema validation
```

## 📊 Observability

Langfuse instrumentation is available. Enable it by setting `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, and `AGENTS_TRACING=1`. Tracing tracks tool executions, handoffs, and lifecycle events across all agents.
