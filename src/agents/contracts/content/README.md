# Contract Content — Ownership Ledger

Canonical authored behavioral artifacts for the kai contract system.
Each file defines what the model MUST do in a specific runtime context.
TS contract builders load and append these alongside runtime facts (key=value).

## Integrated (loaded by a TS contract builder)

| File | Builder | Branch condition |
|---|---|---|
| `agents.mandate.md` | `agents.contract.ts` | always (operating policies: startup_procedure, orchestration, unsupported_action, vgf_guidance, tool_discipline) |
| `soul.mandate.md` | `soul.contract.ts` | always (persona tone, language matching, brevity policy) |
| `kyte-connected.mandate.md` | `kyteGate.contract.ts` | allowed=true or connected account recovery/plan branches |
| `kyte-unconnected.mandate.md` | `kyteGate.contract.ts` | allowed=false, reason=no_account |
| `kyte-post-connect.mandate.md` | `postConnect.contract.ts` | POST_CONNECT_CONTRACT present |
| `method-levels.data.json` | `method.contract.ts` | always (canonical source for level definitions and trigger categories; method emits facts-only) |
| `memory.mandate.md` | `memory.contract.ts` | always (behavioral policy plus current memory/onboarding facts) |
| `user-skill-policy.mandate.md` | `skills.contract.ts` | always (appended to skills contract section) |

## Authored — Pending Integration

| File | Intended builder | Phase |
|---|---|---|
| `kyte-login-link.mandate.md` | post-tool contract refresh or dedicated login-link renderer | Phase 6 |

## Removed

| File | Reason |
|---|---|
| `heartbeat-proactive-followup.mandate.md` | Heartbeat behavior owned by skills, not contracts |
| `heartbeat-reminder-management.mandate.md` | Heartbeat behavior owned by skills, not contracts |
| `method-levels.mandate.md` | VGF behavioral prose moved to `agents.mandate.md`; METHOD section is now facts-only |
| `unsupported-action.mandate.md` | Policy consolidated into `agents.mandate.md` (`unsupported_action` key); builder now returns '' |

## Notes

- Capability listing has a single canonical mandate: `capability-listing.mandate.md` in this folder.
- Both the capability skill and `capabilityReport.contract.ts` read from that same file to avoid duplicated behavioral sources.

## Authoring Rules

- Each file must define: branch condition, behavioral rules, stopping conditions, repetition limits, and hard guardrails
- No TS code in mandate files — plain text only
- Changes to mandate files require updating acceptance fixtures: `UPDATE_FIXTURES=1 pnpm test -- src/__tests__/acceptance/`
