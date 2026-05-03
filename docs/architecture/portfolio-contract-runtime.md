# Portfolio Contract Runtime

## Overview

Kai now runs on a contract-first portfolio runtime.
`PortfolioAgent` is the only live orchestrator for user turns.
It owns deterministic runtime state, assembles model-facing contracts, resolves built-in and user-authored skills, segments the tool surface for the current turn, and preserves reply-precedence rules that must not drift into prompts.

The architectural rule is simple:

- contracts carry deterministic truth for the model
- tools perform work
- skills guide the model on when and how to use tools
- sub-agents are reserved for truly isolated autonomous work loops, not routine portfolio guidance

## What Belongs In `PortfolioAgent`

`PortfolioAgent` owns:

- persistence of conversation history and session metadata
- context assembly for `history`, `memory`, `ltm`, and `profile`
- runtime tool segmentation by additive bundles
- skill resolution for built-in and user-authored skills
- Kyte gate resolution and post-connect contract assembly
- model-assisted post-connect guidance via POST_CONNECT contract directives
- deterministic exact-reply override for mixed-intent clarification
- replay continuity for cached blocked intents after `kyte_connected`

`PortfolioAgent` does not own model-facing domain policy as raw prompt prose.
That policy should live in contracts or built-in skills.

## Contract Ownership

The compiled system item is built from small deterministic sections:

- `AGENTS_CONTRACT`: orchestration topology only
  - current value is `single_orchestrator`
  - `transfer_targets=none` because expertise handoffs are no longer live
- `SOUL_CONTRACT`: persona plus universal guardrails only
- `TOOLS_CONTRACT`: only the tools exposed for this specific turn
- `SKILLS_CONTRACT`: resolved built-in and user-authored skill guidance
- `KYTE_GATE_CONTRACT`: deterministic Kyte access facts for the turn
- `POST_CONNECT`: deterministic follow-up guidance after successful account connection
- `METHOD_CONTRACT`: VGF progression state
- `HEARTBEAT_CONTRACT`: deterministic reminder invocation facts
- `MEMORY`, `LTM`, `PROFILE`, `HISTORY`: serialized runtime context

If a fact changes because of runtime state, cache state, or tool results, it belongs in a dedicated contract section or in runtime code, not in prompt prose.

## Tool, Skill, And Sub-Agent Taxonomy

- Tool: typed capability with stable input/output that performs work
- Skill: model guidance layer that tells Kai how and when to use tools
- Sub-agent: separate autonomous worker with its own reasoning/execution loop; avoid unless isolation materially improves correctness or cost

Examples in the current runtime:

- `connect_kyte_account` is a tool
- `kyte_feature_access_connect` is a built-in skill
- `expertise_finance_advisor` is a built-in specialist skill
- legacy expertise agent classes still exist in the repository as migration references, but they are not part of the live orchestration topology

## Tool Segmentation

The portfolio runtime does not expose a global tool menu on every turn.
Tools are grouped into additive bundles and only the needed bundles are activated:

- `core`
  - `get_user_profile`
  - `update_user_profile`
  - `suggest_kyte`
  - `ingest_user_file`
- `kyte`
  - `search_kyte_docs`
  - `get_kyte_price`
  - `connect_kyte_account`
  - `get_kyte_upgrade_link`
- `heartbeat`
  - `schedule_reminder`
  - `list_reminders`
  - `delete_reminder`
- `operator_skill_management`
  - `list_skills`
  - `save_skill_draft`
  - `test_skill_draft`
  - `publish_skill`
  - `delete_skill`
- `research_tools`
  - `web_search`
  - `code_interpreter`

Bundle composition is additive.
A legitimate turn may activate more than one family, such as `heartbeat` plus `operator_skill_management`.

## Heartbeat Model

Heartbeat remains a deterministic runtime capability, not a prompt-only behavior:

- `HEARTBEAT_CONTRACT` carries invocation facts such as `action_type`, `action`, `rule_id`, and trigger source
- heartbeat tools perform reminder work
- built-in heartbeat skills carry the behavioral guidance for proactive follow-up and reminder management

This keeps scheduling facts deterministic while still giving the model explicit behavioral policy.

## Checklist

- [x] `PortfolioAgent` is the only live orchestrator
- [x] `AGENTS_CONTRACT` carries topology, not persona or routing prose
- [x] `SOUL_CONTRACT` carries persona and universal guardrails only
- [x] `TOOLS_CONTRACT` reflects per-turn exposure, not the full registry
- [x] `SKILLS_CONTRACT` is the shared behavior surface for built-in and user-authored skills
- [x] expertise guidance lives in built-in specialist skills instead of live expertise handoffs
- [x] heartbeat behavior lives in built-in skills while heartbeat facts remain deterministic
