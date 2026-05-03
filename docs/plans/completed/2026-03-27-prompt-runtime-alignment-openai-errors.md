# Prompt Runtime Alignment and OpenAI Error Hardening Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Reduce OpenAI request fragility by aligning Kai's prompt/context layering with the intended OpenClaw-style bootstrap model, removing duplicated history and oversized per-turn mandates, and adding deterministic handling for the repeated mixed-intent no-account failure path.

**Architecture:** Implement this in two tracks. Track 1 fixes observability first so every fallback turn records the exact model input and caught exception locally. Track 2 simplifies runtime prompt composition: one continuity mechanism, compact bootstrap files (`AGENTS`, `SOUL`, `TOOLS`), compact per-turn overlays (`SKILLS`, `KYTE_GATE`, `METHOD` facts only), and a deterministic mixed-intent clarification path that bypasses the model when the app already knows the correct next question.

**Tech Stack:** TypeScript ESM, Vitest, OpenAI Agents SDK for JS/TS, existing Kai contract compiler/runtime artifacts, Context7-verified OpenClaw/OpenAI docs.

---

## Background: Execute This In a Dedicated Worktree

Use a fresh worktree before implementation. This refactor changes runtime behavior, fixtures, and prompt assembly; do not do it in a dirty shared workspace.

Recommended workspace root:

```bash
git worktree add ../kai-prompt-runtime-alignment -b codex/prompt-runtime-alignment
cd ../kai-prompt-runtime-alignment
pnpm install
```

Expected:
- new worktree created successfully
- branch `codex/prompt-runtime-alignment` checked out
- dependencies already satisfied or installed without errors

---

## Background: Verified Facts You Must Preserve

1. `compiledContracts` is part of the actual model input. `rawInputTurns` is a dev-session artifact only. Do not treat them as two separate prompt sections.
2. History is currently duplicated. Kai compiles a `HISTORY` section into the system prompt and also appends sanitized prior turns as actual input items.
3. The failing branch is the mixed-intent, no-account “catalog online / vender por WhatsApp” path:
   - `primaryIntent=kyte`
   - `feature=online_catalog_orders`
   - `specialistPlusKyte=true`
   - `requiresMixedIntentClarification=true`
4. `requiresMixedIntentClarification` is only prompt text today. It is not a deterministic renderer.
5. `WhatsAppRouter` catches exceptions and converts them into the generic fallback response, which means current local dev sessions can lose the actual exception unless we capture it explicitly.

---

## Background: Key File Map

| File | Role |
|---|---|
| `src/agents/PortfolioAgent.ts` | Builds pre-run input, compiles the contract system item, calls the model, and writes runtime-turn artifacts |
| `src/shared/utils/history.ts` | Filters and windows history before it is appended to model input |
| `src/agents/contracts/ContractCompiler.ts` | Wraps and orders `HISTORY`, `AGENTS`, `SOUL`, `TOOLS`, `SKILLS`, `KYTE_GATE`, `METHOD`, etc. |
| `src/agents/contracts/agents.contract.ts` | Current AGENTS section builder |
| `src/agents/contracts/soul.contract.ts` | Current SOUL section builder |
| `src/agents/contracts/tools.contract.ts` | Current TOOLS section builder |
| `src/agents/contracts/skills.contract.ts` | Current SKILLS section builder; currently injects full builtin mandates |
| `src/agents/contracts/method.contract.ts` | Current METHOD section builder; currently injects full VGF mandate |
| `src/agents/contracts/unsupportedAction.contract.ts` | Conditional unsupported-action policy block |
| `src/agents/runtime/TurnAnalysis.ts` | Detects `specialistPlusKyte` and other runtime facts |
| `src/agents/runtime/RuntimeSelection.ts` | Chooses active bundles, exposed tools, policy flags, deterministic renderer |
| `src/agents/utils/DevSessionCollector.ts` | Writes `runtime-turns.json`; currently rewrites repeated references as `"[Circular]"` |
| `src/infrastructure/messaging/WhatsAppRouter.ts` | Catches runtime exceptions and returns the user-facing fallback string |
| `src/infrastructure/transport/whatsapp/fallbacks.ts` | Defines `processMessageError` fallback text |
| `src/__tests__/PortfolioAgent.spec.ts` | Best place for request-shape and retry-path regression coverage |
| `src/__tests__/agents/runtime/RuntimeSelection.spec.ts` | Best place for deterministic-branch selection coverage |
| `src/__tests__/agents/contracts/fragments.spec.ts` | Existing fragment-level tests for `AGENTS`, `SOUL`, `TOOLS` |
| `src/__tests__/agents/contracts/skills.contract.spec.ts` | Existing SKILLS contract tests |
| `src/__tests__/agents/contracts/method.contract.spec.ts` | Existing METHOD contract tests |
| `src/__tests__/agents/utils/DevSessionCollector.spec.ts` | Existing runtime-turn JSON export tests |
| `src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts` | Fixture-level artifact approval tests |
| `src/__tests__/fixtures/approved/mixed-intent-kyte-digital-turn.json` | Existing approved mixed-intent fixture that will change |

---

## Background: External Architecture Checks You Must Use

Before implementing each task, verify against Context7:

1. **OpenClaw**
   - Final system prompt should be layered from base prompt, skill-specific prompts, bootstrap context, and per-run overrides.
   - Injected workspace/bootstrap files should be capped per-file and in total.
   - Context assembly and compaction are explicit runtime responsibilities.

2. **OpenAI Agents SDK for JS/TS**
   - Prefer native `Agent.instructions` for stable base behavior.
   - Prefer typed `RunContext` for runtime data instead of re-encoding runtime state into prompt text when tools can already read it.
   - Prefer SDK guardrails and handoffs where they fit instead of inventing parallel control-flow layers.

Do **not** remove Kai custom logic merely because the SDK has a primitive. Only replace custom code when the native primitive can cover the same behavior without losing product constraints.

---

## Task 1: Capture the Exact Failing Request and Caught Exception

**Why first:** Do not refactor prompt composition while the local artifact still loses the exact request and the actual exception. Fix attribution first.

**Files:**
- Modify: `src/agents/utils/DevSessionCollector.ts`
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/infrastructure/messaging/WhatsAppRouter.ts`
- Test: `src/__tests__/agents/utils/DevSessionCollector.spec.ts`
- Test: `src/__tests__/PortfolioAgent.spec.ts`
- Create: `src/__tests__/infrastructure/messaging/WhatsAppRouter.spec.ts`

**Step 1: Write the failing tests**

Add regression tests for:
- runtime-turn export persists a full `modelInputSnapshot` field without `"[Circular]"` placeholders
- runtime-turn export persists a `runError` object with `name`, `message`, and `stack`
- `WhatsAppRouter` still returns the fallback response but also records the caught exception into the active dev-session collector
- `PortfolioAgent` persists the full final `input` array, not only `pre.items`

Use this target shape in tests:

```ts
expect(parsed[0]).toEqual(
  expect.objectContaining({
    modelInputSnapshot: expect.arrayContaining([
      expect.objectContaining({ role: 'system' }),
      expect.objectContaining({ role: 'user' }),
    ]),
    runError: expect.objectContaining({
      name: expect.any(String),
      message: expect.any(String),
    }),
  })
);
```

**Step 2: Run the tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/agents/utils/DevSessionCollector.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/infrastructure/messaging/WhatsAppRouter.spec.ts
```

Expected:
- FAIL
- missing `modelInputSnapshot` / `runError`
- router test proves fallback is returned without collector persistence

**Step 3: Implement the minimal observability changes**

1. Extend `RuntimeTurnEntry` and `RuntimeTurnCompletion` with:

```ts
modelInputSnapshot?: AgentInputItem[];
runError?: {
  name: string;
  message: string;
  stack?: string;
};
```

2. Add a dedicated clone helper in `DevSessionCollector.ts` that converts `AgentInputItem[]` into a JSON-safe plain structure before write-time. Do **not** rely on the generic `safeStringify()` cycle replacement for this field.
3. In `PortfolioAgent.ts`, store the full `input` value that is actually passed to `runAgentWithDevTerminalSupport`, not `pre.items`.
4. In `WhatsAppRouter.ts`, when the catch block runs, record the caught error into the active collector before returning the fallback.

**Step 4: Run the tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/agents/utils/DevSessionCollector.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/infrastructure/messaging/WhatsAppRouter.spec.ts
```

Expected:
- PASS
- snapshot includes system + user items
- router fallback still unchanged
- collector now contains a real error object

**Step 5: Commit**

```bash
git add src/agents/utils/DevSessionCollector.ts src/agents/PortfolioAgent.ts src/infrastructure/messaging/WhatsAppRouter.ts src/__tests__/agents/utils/DevSessionCollector.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/infrastructure/messaging/WhatsAppRouter.spec.ts
git commit -m "test: capture exact local model input and router errors"
```

---

## Task 2: Remove Duplicate History and Keep One Continuity Mechanism

**Why second:** Current prompt bloat is not just “too much text”; it is provable duplication. Remove the duplication before changing other sections.

**Files:**
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/agents/contracts/ContractCompiler.ts`
- Modify: `src/shared/utils/history.ts`
- Test: `src/__tests__/PortfolioAgent.spec.ts`
- Test: `src/__tests__/agents/contracts/ContractCompiler.spec.ts`
- Test: `src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts`
- Fixture updates: `src/__tests__/fixtures/approved/*.json` for any fixture whose compiled contract currently includes populated `HISTORY`

**Step 1: Write the failing tests**

Add/extend tests so that:
- normal runtime input does **not** contain the same prior conversation twice
- compiled contracts for ordinary turns do not carry a populated `HISTORY` section when replayable message items are already appended separately
- acceptance fixtures fail if `compiledContracts` still duplicates the transcript

Minimal assertion shape:

```ts
expect(compiledContract).not.toContain('user: pergunta anterior');
expect(JSON.stringify(runInput)).toContain('pergunta anterior');
expect(JSON.stringify(runInput).match(/Resposta anterior\./g)?.length ?? 0).toBe(1);
```

**Step 2: Run the tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
```

Expected:
- FAIL
- current build still duplicates transcript text

**Step 3: Implement the minimal continuity cleanup**

1. Keep replayable message history as structured message items appended in `buildPreInputItems()`.
2. Stop compiling populated `HISTORY` into the contract for normal LLM turns.
3. If a tiny history summary is still needed for a deterministic branch later, introduce it as a separate optional field with a strict budget. Do **not** keep the full transcript in both places.
4. Keep reasoning-item filtering in `history.ts`, but do not add another transcript layer on top of filtered history.

**Step 4: Run the tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
```

Expected:
- PASS
- fixtures updated with smaller compiled contracts
- no duplicate transcript text in model input

**Step 5: Commit**

```bash
git add src/agents/PortfolioAgent.ts src/agents/contracts/ContractCompiler.ts src/shared/utils/history.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts src/__tests__/fixtures/approved
git commit -m "refactor: remove duplicated history from runtime prompt"
```

---

## Task 3: Replace Monolithic AGENTS/SOUL/METHOD Policy With a Real Bootstrap Layer

**Why now:** Once history duplication is gone, the next biggest structural problem is that stable operating policy is scattered across AGENTS, SOUL, METHOD, and UNSUPPORTED_ACTION instead of being treated as a compact bootstrap layer.

**Files:**
- Create: `src/agents/contracts/content/agents.mandate.md`
- Create: `src/agents/contracts/content/soul.mandate.md`
- Modify: `src/agents/contracts/agents.contract.ts`
- Modify: `src/agents/contracts/soul.contract.ts`
- Modify: `src/agents/contracts/method.contract.ts`
- Modify: `src/agents/contracts/unsupportedAction.contract.ts`
- Test: `src/__tests__/agents/contracts/fragments.spec.ts`
- Test: `src/__tests__/agents/contracts/method.contract.spec.ts`
- Test: `src/__tests__/agents/contracts/ContractCompiler.spec.ts`

**Design constraints for this task:**
- `AGENTS` = operating policy, not personality
- `SOUL` = persona/tone/values/boundaries
- `METHOD` = current VGF facts only; move enduring method doctrine out of the per-turn overlay
- `UNSUPPORTED_ACTION` policy belongs with operating policy, not persona

**Step 1: Write the failing tests**

Add tests that assert:
- `buildAgentsContract()` includes a stable mandate loaded from `agents.mandate.md`
- `buildSoulContract()` includes persona/tone/boundaries loaded from `soul.mandate.md`
- `buildMethodContract()` no longer injects the entire VGF mandate block
- unsupported-action guidance is no longer a standalone large conditional section when the same behavior can live in AGENTS

Use assertions like:

```ts
expect(buildAgentsContract(input)).toContain('startup_procedure');
expect(buildSoulContract(input)).toContain('persona=Kai');
expect(buildMethodContract(input)).not.toContain('## Level 0 — Foundation');
```

**Step 2: Run the tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/agents/contracts/method.contract.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
```

Expected:
- FAIL
- AGENTS and SOUL too thin
- METHOD still contains full mandate text

**Step 3: Implement the bootstrap-layer refactor**

1. Create concise, capped markdown mandates for AGENTS and SOUL in `src/agents/contracts/content/`.
2. Load both at module init, same pattern used by other contract builders.
3. Move stable VGF operating guidance into `agents.mandate.md`.
4. Change `buildMethodContract()` to emit facts only:

```ts
return [
  '<facts>',
  ...factLines,
  '</facts>',
].join('\n');
```

5. Fold unsupported-action behavior into AGENTS and either delete `unsupportedAction.contract.ts` entirely or reduce it to an empty/no-op compatibility shim.

**Step 4: Run the tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/agents/contracts/method.contract.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
```

Expected:
- PASS
- bootstrap sections are compact but meaningful
- METHOD facts survive without shipping the full doctrine every turn

**Step 5: Commit**

```bash
git add src/agents/contracts/content/agents.mandate.md src/agents/contracts/content/soul.mandate.md src/agents/contracts/agents.contract.ts src/agents/contracts/soul.contract.ts src/agents/contracts/method.contract.ts src/agents/contracts/unsupportedAction.contract.ts src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/agents/contracts/method.contract.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
git commit -m "refactor: create compact bootstrap policy layer"
```

---

## Task 4: Convert TOOLS and SKILLS Into Compact Directories

**Why now:** The current TOOLS and SKILLS sections are valid data, but they are too verbose and, for builtin skills, they currently inline full mandates that should not be re-sent every turn.

**Files:**
- Modify: `src/agents/contracts/tools.contract.ts`
- Modify: `src/agents/contracts/skills.contract.ts`
- Modify: `src/agents/contracts/toolRegistry.ts`
- Test: `src/__tests__/agents/contracts/fragments.spec.ts`
- Test: `src/__tests__/agents/contracts/skills.contract.spec.ts`
- Test: `src/__tests__/agents/contracts/toolRegistry.spec.ts`
- Test: `src/__tests__/PortfolioAgent.spec.ts`
- Fixture updates: `src/__tests__/fixtures/approved/*.json` for prompt-size changes

**Design constraints for this task:**
- TOOLS = exposed tools for **this turn only**
- SKILLS = compact summary of active behavior overlays for **this turn only**
- Do not inline full builtin skill mandates in SKILLS
- Keep user-skill policy support intact

**Step 1: Write the failing tests**

Add tests that assert:
- tools render as compact directory rows, not free-form paragraphs
- builtin skills render as compact summary facts, not full markdown mandates
- user skill policy remains when user-authored skills are active

Suggested output shape:

```ts
expect(contract).toContain('tool=connect_kyte_account');
expect(contract).toContain('when=only_after_real_email');
expect(contract).not.toContain('# Digital Advisor — Behavioral Mandate');
expect(contract).toContain('skill_id=expertise_digital_advisor');
```

**Step 2: Run the tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/contracts/toolRegistry.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- FAIL
- tools still render as `name: description`
- builtin skills still inline large mandate blocks

**Step 3: Implement the minimal directory refactor**

1. Update `toolRegistry.ts` so each tool descriptor has the compact fields needed by the contract builder:

```ts
{
  name: 'connect_kyte_account',
  purpose: 'Create or reconnect Kyte access',
  when: 'only after the user provides a real email or sends kyte_connected',
  criticalConstraint: 'never invent or assume an email address',
}
```

2. Change `buildToolsContract()` to emit compact, deterministic rows.
3. Change `buildSkillsContract()` so builtin skills emit summary facts only:
   - `skill_id`
   - `goal`
   - `allowed_tools`
   - `response_style`
   - `question_policy`
   - `top_rules`
4. Keep `<policy>` only for user-authored skills.

**Step 4: Run the tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/contracts/toolRegistry.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- PASS
- large builtin mandates disappear from compiled contracts
- user-skill policy coverage remains intact

**Step 5: Commit**

```bash
git add src/agents/contracts/tools.contract.ts src/agents/contracts/skills.contract.ts src/agents/contracts/toolRegistry.ts src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/contracts/toolRegistry.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/fixtures/approved
git commit -m "refactor: compress tool and skill prompt directories"
```

---

## Task 5: Add a Deterministic Mixed-Intent No-Account Clarification Path

**Why this is part of the error fix:** The repeated failing branch is already fully recognized locally. The app should not pay the cost and fragility of a full model run just to ask a known clarification question.

**Files:**
- Create: `src/agents/runtime/MixedIntentClarificationRenderer.ts`
- Modify: `src/agents/runtime/types.ts`
- Modify: `src/agents/runtime/RuntimeSelection.ts`
- Modify: `src/agents/PortfolioAgent.ts`
- Test: `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`
- Test: `src/__tests__/PortfolioAgent.spec.ts`
- Test: `src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts`
- Fixture update: `src/__tests__/fixtures/approved/mixed-intent-kyte-digital-turn.json`

**Target behavior:**
- For `specialistPlusKyte=true` and `kyteReason=no_account`, ask one deterministic clarification question.
- Do not run the model.
- Do not expose extra prompt text just to get that one question.

**Step 1: Write the failing tests**

Add tests that assert:
- `resolveRuntimeSelection()` returns a new deterministic renderer, e.g. `mixed_intent_clarification`
- `PortfolioAgent.processMessage()` returns a localized clarification question without calling `runAgentWithDevTerminalSupport`

Suggested expected text:

```ts
expect(response).toBe(
  'Posso te ajudar por dois caminhos: com a ferramenta para catálogo no Kyte ou com dicas práticas para vender melhor no WhatsApp. Qual você quer seguir primeiro?'
);
expect(runAgentSpy).not.toHaveBeenCalled();
```

**Step 2: Run the tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
```

Expected:
- FAIL
- renderer still `none`
- model run still attempted

**Step 3: Implement the deterministic branch**

1. Add `mixed_intent_clarification` to the deterministic renderer union in `runtime/types.ts`.
2. In `RuntimeSelection.ts`, return that renderer when:
   - `analysis.mixedIntent.specialistPlusKyte === true`
   - `kyteReason === 'no_account'`
3. Create `MixedIntentClarificationRenderer.ts` to emit a localized question from runtime facts.
4. In `PortfolioAgent.ts`, short-circuit before the model run when that renderer is selected.
5. Keep runtime-turn artifacts for deterministic turns so acceptance fixtures stay useful.

**Step 4: Run the tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
```

Expected:
- PASS
- no model run for the repeated mixed-intent branch
- approved fixture now reflects deterministic output

**Step 5: Commit**

```bash
git add src/agents/runtime/MixedIntentClarificationRenderer.ts src/agents/runtime/types.ts src/agents/runtime/RuntimeSelection.ts src/agents/PortfolioAgent.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts src/__tests__/fixtures/approved/mixed-intent-kyte-digital-turn.json
git commit -m "feat: add deterministic mixed-intent clarification path"
```

---

## Task 6: Re-approve Runtime Fixtures and Run the Full Focused Suite

**Why last:** The earlier tasks intentionally change prompt composition, runtime artifacts, and one deterministic branch. Re-approve fixtures only after all behavior changes are complete.

**Files:**
- Modify: `src/__tests__/fixtures/approved/*.json` only where diffs are intentional
- Test: `src/__tests__/PortfolioAgent.spec.ts`
- Test: `src/__tests__/agents/contracts/*.spec.ts`
- Test: `src/__tests__/agents/runtime/*.spec.ts`
- Test: `src/__tests__/agents/utils/*.spec.ts`
- Test: `src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts`

**Step 1: Run the full focused suite before re-approving**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts src/__tests__/agents/runtime src/__tests__/agents/utils src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
```

Expected:
- some fixture mismatches are still failing
- no unexpected functional failures outside known snapshot changes

**Step 2: Re-approve fixtures intentionally**

Update only the fixture files whose prompt/runtime output changed for reasons covered by Tasks 1-5.

Checklist:
- prompt is smaller
- no duplicated history
- no builtin skill full mandates
- METHOD is facts-only
- mixed-intent no-account fixture is deterministic
- failure artifacts include exact model input + error when appropriate

**Step 3: Run the focused suite again**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts src/__tests__/agents/runtime src/__tests__/agents/utils src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
```

Expected:
- PASS

**Step 4: Run one local reproduction in dev terminal**

Replay the known mixed-intent message:

```text
Tô precisando criar um catálogo online pra vender por whatsapp
```

Expected:
- deterministic clarification question
- no generic fallback
- no tool call
- if any failure still happens, the dev-session captures exact input and the caught exception

**Step 5: Commit**

```bash
git add src/__tests__/fixtures/approved src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts src/__tests__/agents/runtime src/__tests__/agents/utils src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts
git commit -m "test: reapprove prompt-runtime fixtures after alignment refactor"
```

---

## Completion Criteria

Do not call this work complete until all of the following are true:

1. Failing local dev turns capture the exact model input and the actual caught exception.
2. History is represented only once in the real model request.
3. AGENTS and SOUL are meaningful bootstrap layers, not thin labels.
4. METHOD is facts-only and no longer ships the full VGF doctrine per turn.
5. TOOLS and SKILLS are compact turn-local directories.
6. The repeated mixed-intent no-account catalog branch no longer depends on a full model run.
7. Focused runtime, contract, and acceptance tests all pass.

---

Plan complete and saved to `docs/plans/2026-03-27-prompt-runtime-alignment-openai-errors.md`. Two execution options:

**1. Subagent-Driven (this session)** - I dispatch fresh subagent per task, review between tasks, fast iteration

**2. Parallel Session (separate)** - Open new session with executing-plans, batch execution with checkpoints

**Which approach?**
