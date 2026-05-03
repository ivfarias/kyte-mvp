# Phase 6: Kyte Auth/Read-Only Branches onto the Runtime

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Move all remaining ad hoc Kyte auth/post-connect routing out of `PortfolioAgent` and onto `TurnAnalysis` + `RuntimeSelection`, using authored mandate contracts as the behavioral source of truth.

**Architecture:** Three gaps exist in `PortfolioAgent` that bypass the typed runtime:
1. `shouldReplayPendingIntent()` — string-matches `kyte_connected` literally; `RuntimeSelection` never sees it.
2. `buildKytePostConnectReply()` + `POST_CONNECT_GUIDANCE` — inline behavior selection after connect.
3. `resolveKyteLoginLinkReply()` — inline reply construction for login-link branch.

After this phase: `TurnAnalysis` classifies `kyte_connected` turns as `kyte_auth_continuation`. `RuntimeSelection` emits `requiresAuthContinuation` policy flag. `POST_CONNECT_GUIDANCE` and login-link text move into authored mandate files. `PortfolioAgent` reads policy flags only — no string matching, no inline behavior selection.

**Tech Stack:** TypeScript, Vitest, `@openai/agents`, existing contract/mandate file pattern.

---

## Pre-flight

Read these files before starting:
- `src/agents/runtime/types.ts` — `TurnAnalysis`, `RuntimeSelection`, `TurnPrimaryIntent`, policy flags shape
- `src/agents/runtime/TurnAnalysis.ts` — `analyzeTurn`, `resolvePrimaryIntent`
- `src/agents/runtime/RuntimeSelection.ts` — `resolveRuntimeSelection`, `resolvePolicyFlags`
- `src/agents/skills/types.ts` — `BuiltinSkillConditions`, `BuiltinSkillDefinition`
- `src/agents/skills/builtin/kyte.ts` — existing Kyte builtin skills
- `src/agents/contracts/postConnect.contract.ts` — `buildPostConnectContract`, `PostConnectContractContext`
- `src/agents/contracts/kyteGate.contract.ts` — mandate loading pattern to replicate
- `src/agents/contracts/content/README.md` — authoring rules for mandate files
- `src/agents/PortfolioAgent.ts` — `shouldReplayPendingIntent`, `buildKytePostConnectReply`, `resolveKyteLoginLinkReply`, `POST_CONNECT_GUIDANCE` (lines 125, 493–618, 790–858, 1330)
- `src/tools/portfolio/runtimeBundles.ts` — `isLikelyKyteFlowContinuation`, `SHORT_CONFIRMATION_PATTERN`
- `src/__tests__/agents/runtime/TurnAnalysis.spec.ts` — test structure to follow
- `src/__tests__/agents/runtime/RuntimeSelection.spec.ts` — test structure to follow
- `src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts` — acceptance harness pattern
- `src/__tests__/fixtures/approved/auth-continuation-after-login-turn.json` — existing approved fixture for this exact path
- `src/__tests__/fixtures/approved/kyte-no-account-turn.json` — reference for fixture shape

Run `pnpm test` to confirm all 106 tests pass before touching anything.

---

## Task 1: Classify `kyte_connected` in `TurnAnalysis`

### What

Add `kyteAuthContinuation: boolean` to `TurnAnalysis`. Set it when the message is exactly `kyte_connected` AND `hasPendingKyteFlow` is true. Promote the `primaryIntent` to `'kyte_auth_continuation'` for this case (new value in `TURN_PRIMARY_INTENTS`).

### Files

- Modify: `src/agents/runtime/types.ts`
- Modify: `src/agents/runtime/TurnAnalysis.ts`
- Test: `src/__tests__/agents/runtime/TurnAnalysis.spec.ts`

### Step 1: Write failing tests in `TurnAnalysis.spec.ts`

Add a new describe block:

```typescript
describe('kyte_connected auth continuation', () => {
  it('sets kyteAuthContinuation=true and primaryIntent=kyte_auth_continuation when message is kyte_connected with pending flow', () => {
    const analysis = analyzeTurn({
      message: 'kyte_connected',
      runContext: makeContext(),
      userSkills: [],
      operatorSkillManagement: false,
      cachedPendingUserIntent: 'quero ativar pagamento online',
      heartbeatContext: null,
    });
    expect(analysis.kyteAuthContinuation).toBe(true);
    expect(analysis.primaryIntent).toBe('kyte_auth_continuation');
  });

  it('does NOT set kyteAuthContinuation when there is no pending flow', () => {
    const analysis = analyzeTurn({
      message: 'kyte_connected',
      runContext: makeContext(),
      userSkills: [],
      operatorSkillManagement: false,
      cachedPendingUserIntent: null,
      heartbeatContext: null,
    });
    expect(analysis.kyteAuthContinuation).toBe(false);
    expect(analysis.primaryIntent).not.toBe('kyte_auth_continuation');
  });

  it('does NOT set kyteAuthContinuation for non-kyte_connected messages with pending flow', () => {
    const analysis = analyzeTurn({
      message: 'sim',
      runContext: makeContext(),
      userSkills: [],
      operatorSkillManagement: false,
      cachedPendingUserIntent: 'quero ativar pagamento online',
      heartbeatContext: null,
    });
    expect(analysis.kyteAuthContinuation).toBe(false);
    expect(analysis.primaryIntent).not.toBe('kyte_auth_continuation');
  });

  it('kyteAuthContinuation turns still include kyte bundle activation', () => {
    const analysis = analyzeTurn({
      message: 'kyte_connected',
      runContext: makeContext(),
      userSkills: [],
      operatorSkillManagement: false,
      cachedPendingUserIntent: 'quero ativar pagamento online',
      heartbeatContext: null,
    });
    // kyteFlowContinuation must also be true (kyte_connected matches SHORT_CONFIRMATION_PATTERN)
    expect(analysis.kyteFlowContinuation).toBe(true);
  });
});
```

Run: `pnpm test src/__tests__/agents/runtime/TurnAnalysis.spec.ts`
Expected: FAIL — `kyteAuthContinuation` does not exist, `kyte_auth_continuation` not in union.

### Step 2: Add `'kyte_auth_continuation'` to `TURN_PRIMARY_INTENTS` in `types.ts`

```typescript
export const TURN_PRIMARY_INTENTS = [
  'capability_listing',
  'operator_skill_management',
  'heartbeat_invocation',
  'heartbeat_management',
  'kyte_auth_continuation',   // ← add this BEFORE 'kyte'
  'kyte',
  'research',
  'specialist',
  'general',
] as const;
```

Add `kyteAuthContinuation: boolean` to the `TurnAnalysis` interface:

```typescript
export interface TurnAnalysis {
  // ... existing fields ...
  kyteAuthContinuation: boolean;
  // ... rest ...
}
```

### Step 3: Implement in `TurnAnalysis.ts`

In `resolvePrimaryIntent`, add before the `kyte` check:

```typescript
if (input.kyteAuthContinuation) return 'kyte_auth_continuation';
```

In `analyzeTurn`, compute the new field after `kyteFlowContinuation`:

```typescript
const kyteAuthContinuation =
  hasPendingKyteFlow && latestUserMessage.trim() === 'kyte_connected';
```

Pass it to `resolvePrimaryIntent`:

```typescript
const primaryIntent = resolvePrimaryIntent({
  // ... existing ...
  kyteAuthContinuation,
  // ...
});
```

And include it in the returned `TurnAnalysis` object:

```typescript
return {
  // ... existing ...
  kyteAuthContinuation,
  // ...
};
```

Update `resolvePrimaryIntent`'s input type to include `kyteAuthContinuation: boolean`.

### Step 4: Run tests

Run: `pnpm test src/__tests__/agents/runtime/TurnAnalysis.spec.ts`
Expected: all new tests PASS.

### Step 5: Run full suite to catch type errors

Run: `pnpm test`
Expected: may see failures in RuntimeSelection or acceptance tests that need `kyteAuthContinuation` — note them, do not fix yet.

### Step 6: Commit

```bash
git add src/agents/runtime/types.ts src/agents/runtime/TurnAnalysis.ts src/__tests__/agents/runtime/TurnAnalysis.spec.ts
git commit -m "feat(runtime): add kyteAuthContinuation classification and kyte_auth_continuation primary intent"
```

---

## Task 2: Add `requiresAuthContinuation` to `RuntimeSelection` policy flags

### What

Emit `requiresAuthContinuation: boolean` in `policyFlags` when `primaryIntent === 'kyte_auth_continuation'`. This is the signal `PortfolioAgent` will read instead of string-matching `kyte_connected`.

### Files

- Modify: `src/agents/runtime/types.ts`
- Modify: `src/agents/runtime/RuntimeSelection.ts`
- Test: `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`

### Step 1: Write failing tests in `RuntimeSelection.spec.ts`

Add a describe block for the new flag:

```typescript
describe('policyFlags.requiresAuthContinuation', () => {
  it('is true when primaryIntent is kyte_auth_continuation', () => {
    const analysis = analyzeTurn({
      message: 'kyte_connected',
      runContext: makeContext(),
      userSkills: [],
      operatorSkillManagement: false,
      cachedPendingUserIntent: 'quero ativar pagamento online',
      heartbeatContext: null,
    });
    const selection = resolveRuntimeSelection({
      analysis,
      userSkills: [],
      operatorSkillManagement: false,
      enableUserSkills: false,
    });
    expect(selection.policyFlags.requiresAuthContinuation).toBe(true);
  });

  it('is false for normal kyte turns', () => {
    const analysis = analyzeTurn({
      message: 'quero ativar pagamento online',
      runContext: makeContext(),
      userSkills: [],
      operatorSkillManagement: false,
      cachedPendingUserIntent: null,
      heartbeatContext: null,
    });
    const selection = resolveRuntimeSelection({
      analysis,
      userSkills: [],
      operatorSkillManagement: false,
      enableUserSkills: false,
    });
    expect(selection.policyFlags.requiresAuthContinuation).toBe(false);
  });
});
```

Run: `pnpm test src/__tests__/agents/runtime/RuntimeSelection.spec.ts`
Expected: FAIL — `requiresAuthContinuation` not in type.

### Step 2: Add `requiresAuthContinuation` to `policyFlags` in `types.ts`

```typescript
export interface RuntimeSelection {
  // ...
  policyFlags: {
    requiresToolProof: boolean;
    requiresCapabilityEvidence: boolean;
    requiresMixedIntentClarification: boolean;
    requiresAuthContinuation: boolean;   // ← add
  };
}
```

### Step 3: Implement in `RuntimeSelection.ts` inside `resolvePolicyFlags`

```typescript
const requiresAuthContinuation =
  input.analysis.primaryIntent === 'kyte_auth_continuation';

return {
  requiresToolProof,
  requiresCapabilityEvidence,
  requiresMixedIntentClarification,
  requiresAuthContinuation,
};
```

### Step 4: Run tests

Run: `pnpm test src/__tests__/agents/runtime/RuntimeSelection.spec.ts`
Expected: new tests PASS.

### Step 5: Fix any existing `expectPolicyFlags` helper calls

The helper in `RuntimeSelection.spec.ts` likely asserts exact shape. Update the `overrides` defaults to include `requiresAuthContinuation: false` so existing tests don't need individual changes:

```typescript
function expectPolicyFlags(
  selection: RuntimeSelection,
  overrides: Partial<RuntimeSelection['policyFlags']> = {}
): void {
  expect(selection.policyFlags).toEqual({
    requiresToolProof: false,
    requiresCapabilityEvidence: false,
    requiresMixedIntentClarification: false,
    requiresAuthContinuation: false,
    ...overrides,
  });
}
```

### Step 6: Run full suite

Run: `pnpm test`
Expected: only acceptance fixture failures remain (known — acceptance tests will need fixture re-approval after all tasks complete).

### Step 7: Commit

```bash
git add src/agents/runtime/types.ts src/agents/runtime/RuntimeSelection.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts
git commit -m "feat(runtime): emit requiresAuthContinuation policy flag from RuntimeSelection"
```

---

## Task 3: Author post-connect and login-link mandate files

### What

Extract `POST_CONNECT_GUIDANCE` and login-link reply text from `PortfolioAgent` into authored mandate files that the `postConnect.contract.ts` builder will load. This gives the LLM authored behavioral guidance instead of a hardcoded string.

### Files

- Create: `src/agents/contracts/content/kyte-post-connect.mandate.md`
- Create: `src/agents/contracts/content/kyte-login-link.mandate.md`
- Modify: `src/agents/contracts/content/README.md`

### Step 1: Create `kyte-post-connect.mandate.md`

This mandate gives the LLM the behavioral rules for post-connect responses. Do NOT replicate the exact strings — give the behavioral policy that produces correct output across all `connectionKind`/`feature` combinations.

```markdown
# Kyte Post-Connect Branch — Behavioral Mandate

## Branch Condition
POST_CONNECT_CONTRACT is present with a successful connection_kind.

## Opening Line Policy
- `connection_kind=new_user` → open with: "Sua conta na Kyte foi conectada."
- `connection_kind=login_completed` → open with: "Sua conexao com a Kyte foi concluida."
- `connection_kind=existing_user` → open with: "Sua conta da Kyte ja esta conectada aqui."

## Next-Step Guidance

Use `guidance_key` from POST_CONNECT_CONTRACT to determine the next step:

- `guidance_key=inventory_control` → "Abra [access_url] e siga para as configuracoes de estoque dentro do app."
- `guidance_key=online_payment` → "Abra [access_url] e siga para as configuracoes de pagamento online dentro do app."
- `guidance_key=payments_and_pos` → "Abra [access_url] e siga para as configuracoes de pagamento online e PDV dentro do app."
- `guidance_key=none` AND `connection_kind=new_user` → "Abra [access_url] e conclua o cadastro inicial e finalize a configuracao necessaria dentro do app."
- `guidance_key=none` AND other → "Abra [access_url] e verifique esse recurso e conclua a configuracao necessaria dentro do app."

Replace `[access_url]` with `has_access_url=true` → the real URL from context, else use "a Kyte".

## Download URL
If `has_download_url=true`, append one sentence: "Se precisar instalar o app, use [download_url]."

## Formatting Rules
- Combine opening line + next-step guidance into ONE flowing sentence when possible.
- Maximum 2 sentences total.
- No markdown formatting — this is a WhatsApp response.

## Hard Guardrail
Never claim Kai configured, set up, or changed any Kyte setting.
Kai confirms what the connection result reported, then directs the user to finish setup inside the app.
Do not invent a next step if no guidance_key applies — use the generic fallback above.
```

### Step 2: Create `kyte-login-link.mandate.md`

```markdown
# Kyte Login Link Branch — Behavioral Mandate

## Branch Condition
`connect_kyte_account` tool returned `action=send_login_link` with a valid link.

## Required Response
Deliver the login link to the user as a single clear sentence.
Template: "Abra este link para finalizar a conexao: [link]"

If `retry=true`, prepend: "Seu acesso ainda esta sendo ativado."

## Formatting Rules
- Include the exact link from the tool result.
- One or two sentences maximum.
- No markdown formatting.

## Hard Guardrail
Do not describe what will happen after the link is clicked.
Do not claim any Kyte configuration happened.
The link is a handoff to the Kyte auth flow — Kai's role ends at delivering it.
```

### Step 3: Update `README.md` — mark these as authored pending integration

Add to the "Authored — Pending Integration" table:

```markdown
| `kyte-post-connect.mandate.md` | `postConnect.contract.ts` | Phase 6 |
| `kyte-login-link.mandate.md` | `kyteGate.contract.ts` or `postConnect.contract.ts` | Phase 6 |
```

### Step 4: Commit

```bash
git add src/agents/contracts/content/kyte-post-connect.mandate.md \
        src/agents/contracts/content/kyte-login-link.mandate.md \
        src/agents/contracts/content/README.md
git commit -m "feat(contracts): author kyte-post-connect and kyte-login-link mandate files"
```

---

## Task 4: Wire mandate files into `postConnect.contract.ts`

### What

Load `kyte-post-connect.mandate.md` (and `kyte-login-link.mandate.md` where appropriate) in `buildPostConnectContract`, following the same eager-loading pattern as `kyteGate.contract.ts`. The post-connect contract now includes facts + mandate.

### Files

- Modify: `src/agents/contracts/postConnect.contract.ts`
- Modify: `src/agents/contracts/content/README.md` (move rows from pending → integrated)
- Test: `src/__tests__/agents/contracts/postConnect.contract.spec.ts`

### Step 1: Read the existing test file

Read `src/__tests__/agents/contracts/postConnect.contract.spec.ts` in full before writing anything.

### Step 2: Write failing tests

Add tests that assert the mandate content appears in the built contract output:

```typescript
it('includes post-connect mandate when context is present', () => {
  const result = buildPostConnectContract({
    context: {
      connectionKind: 'new_user',
      feature: 'online_payment',
      guidanceKey: 'online_payment',
      pendingIntent: 'quero ativar pagamento online',
      accessUrl: 'https://pos.kyte.com.br',
      downloadUrl: null,
    },
  });
  expect(result).toContain('POST_CONNECT_CONTRACT');
  expect(result).toContain('connection_kind=new_user');
  // Mandate content marker
  expect(result).toContain('Post-Connect Branch');
});

it('returns empty string when context is null (no change)', () => {
  const result = buildPostConnectContract({ context: null });
  expect(result).toBe('');
});
```

Run: `pnpm test src/__tests__/agents/contracts/postConnect.contract.spec.ts`
Expected: FAIL on the mandate assertion — mandate not yet loaded.

### Step 3: Update `postConnect.contract.ts`

Add eager mandate loading at module level (same pattern as `kyteGate.contract.ts`):

```typescript
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const POST_CONNECT_MANDATE = readFileSync(
  path.join(__dirname, 'content', 'kyte-post-connect.mandate.md'),
  'utf8'
).trim();
```

Append the mandate to the return value of `buildPostConnectContract` when context is non-null:

```typescript
export function buildPostConnectContract(input: {
  context: PostConnectContractContext | null;
}): string {
  if (!input.context) return '';

  const factsBlock = [
    'POST_CONNECT_CONTRACT',
    `connection_kind=${input.context.connectionKind}`,
    `feature=${input.context.feature ?? 'none'}`,
    `guidance_key=${input.context.guidanceKey ?? 'none'}`,
    `has_pending_intent=${Boolean(input.context.pendingIntent)}`,
    `has_access_url=${Boolean(input.context.accessUrl)}`,
    `has_download_url=${Boolean(input.context.downloadUrl)}`,
  ].join('\n');

  return `${factsBlock}\n---\n${POST_CONNECT_MANDATE}`;
}
```

### Step 4: Run tests

Run: `pnpm test src/__tests__/agents/contracts/postConnect.contract.spec.ts`
Expected: PASS.

Run: `pnpm test`
Expected: full suite passes EXCEPT acceptance fixtures (known — will fix in Task 6).

### Step 5: Update README.md

Move `kyte-post-connect.mandate.md` from "pending" to "integrated" table.

### Step 6: Commit

```bash
git add src/agents/contracts/postConnect.contract.ts \
        src/__tests__/agents/contracts/postConnect.contract.spec.ts \
        src/agents/contracts/content/README.md
git commit -m "feat(contracts): wire kyte-post-connect mandate into postConnect.contract builder"
```

---

## Task 5: Migrate `PortfolioAgent` to read policy flags only

### What

Replace the three inline behavior selection helpers in `PortfolioAgent` with policy-flag reads. The agent no longer decides what a `kyte_connected` message means or how to construct post-connect replies — the runtime already decided.

### Files

- Modify: `src/agents/PortfolioAgent.ts`

### Step 1: Read the exact methods being replaced

In `PortfolioAgent.ts`, locate and understand:
- `shouldReplayPendingIntent` (around line 1330) — checks `message.trim() === 'kyte_connected'`
- `buildKytePostConnectReply` (around line 830) — constructs post-connect string from `POST_CONNECT_GUIDANCE`
- `resolveKyteLoginLinkReply` (around line 635) — builds `send_login_link` reply string
- `POST_CONNECT_GUIDANCE` constant (around line 125) — the hardcoded behavior map being replaced

**Do not touch the tool-call detection or result extraction logic** (`findLatestConnectKyteResult`, `extractConnectKytePayload`, etc.) — those stay.

### Step 2: Replace `shouldReplayPendingIntent` with flag read

Current:
```typescript
private shouldReplayPendingIntent(
  message: string,
  cachedPendingUserIntent: string | null,
  connectResult: { payload: ConnectKytePayload } | null
): boolean {
  if (message.trim() !== 'kyte_connected') return false;
  if (!cachedPendingUserIntent) return false;
  return connectResult?.payload.connected === true;
}
```

Replace with a method that reads the runtime policy flag:

```typescript
private shouldReplayPendingIntent(
  runtimeSelection: RuntimeSelection,
  cachedPendingUserIntent: string | null,
  connectResult: { payload: ConnectKytePayload } | null
): boolean {
  if (!runtimeSelection.policyFlags.requiresAuthContinuation) return false;
  if (!cachedPendingUserIntent) return false;
  return connectResult?.payload.connected === true;
}
```

Update the call site in `runPortfolioManager` (was passing `message`, now pass `prepared.runtimeSelection`):

```typescript
const shouldReplayPendingIntent = allowReplay &&
  this.shouldReplayPendingIntent(
    prepared.runtimeSelection,     // ← was: message
    prepared.cachedPendingUserIntent,
    latestNewConnectResult
  );
```

### Step 3: Remove `POST_CONNECT_GUIDANCE` and inline the post-connect reply text

The `buildKytePostConnectReply` method currently constructs the reply from `POST_CONNECT_GUIDANCE`. Since the mandate now lives in `postConnect.contract.ts` and will guide the LLM, this method is no longer needed for the LLM path.

However, `resolveKytePostConnectReply` / `exactPostConnectReply` still provides a deterministic bypass (the LLM response is overridden). This is by design from prior phases — the post-connect turn bypasses LLM to avoid hallucination.

**Decision:** Keep the deterministic override in place for this phase. What changes is:
- Remove `POST_CONNECT_GUIDANCE` constant (the authored mandate file replaces the behavioral intent)
- Keep `buildKytePostConnectReply` but simplify it — it constructs a short deterministic confirmation, the mandate guides LLM in future non-override paths

Actually: read the acceptance fixture `auth-continuation-after-login-turn.json`. The `finalOutput` is `"Sua conexao com a Kyte foi concluida. Abra a Kyte e siga para as configuracoes de pagamento online e PDV dentro do app."` which is the deterministic override string. This tells us the LLM response was replaced.

**Scope clarification for this task:** The behavior stays deterministic (override path stays). What moves:
1. `shouldReplayPendingIntent` now reads `requiresAuthContinuation` flag ✅ (Step 2)
2. `POST_CONNECT_GUIDANCE` map stays but is now a private implementation detail that matches the authored mandate — not the behavioral source of truth. Add a comment to this effect:

```typescript
/**
 * Deterministic post-connect reply strings for the override path.
 * The behavioral policy these implement is authored in:
 *   src/agents/contracts/content/kyte-post-connect.mandate.md
 * Any changes to these strings must be reflected in the mandate file and
 * vice versa. The mandate file is the canonical behavioral source of truth.
 */
private static readonly POST_CONNECT_GUIDANCE: Record<...> = { ... };
```

Move `POST_CONNECT_GUIDANCE` from module-level `const` to a `private static readonly` on the class.

### Step 4: Run full suite

Run: `pnpm test`
Expected: all non-acceptance tests PASS. Acceptance fixture for `auth-continuation-after-login-turn` may now diverge due to the `TurnAnalysis` shape change (`kyteAuthContinuation` field added) — note which fixtures fail.

### Step 5: Commit

```bash
git add src/agents/PortfolioAgent.ts
git commit -m "refactor(portfolio): replace inline kyte_connected string-match with requiresAuthContinuation policy flag"
```

---

## Task 6: Update acceptance fixtures and add new auth-continuation fixture

### What

The `TurnAnalysis` shape changed (new `kyteAuthContinuation` field, new `primaryIntent` value). All approved fixtures that include `turnAnalysis` need to be re-approved. The `auth-continuation-after-login-turn.json` fixture now reflects `kyteAuthContinuation: true` and `primaryIntent: kyte_auth_continuation`.

### Files

- Modify: `src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts`
- Modify: `src/__tests__/fixtures/approved/*.json` (re-approve via UPDATE_FIXTURES)

### Step 1: Check which acceptance tests now fail

Run: `pnpm test src/__tests__/acceptance/`
Note all fixture divergences. Expected causes:
- `kyteAuthContinuation` field missing from all fixtures (new field always present in `TurnAnalysis`)
- `auth-continuation-after-login-turn.json` has wrong `primaryIntent` and missing `kyteAuthContinuation: true`
- `requiresAuthContinuation` missing from `runtimeSelection.policyFlags` in all fixtures

### Step 2: Verify the `auth-continuation` acceptance case drives the right path

In `runtime-artifacts.acceptance.spec.ts`, find the `auth continuation after connect/login` test case. Confirm that:
- `message` is `'kyte_connected'`
- `cache` has `cachedPendingUserIntent` set to a Kyte action message

The test should now produce `kyteAuthContinuation: true` and `primaryIntent: kyte_auth_continuation` in the fixture. If it doesn't, the `cachedPendingUserIntent` may not be reaching `analyzeTurn` — check the `preparePortfolioSession` path in `PortfolioAgent`.

### Step 3: Re-approve all fixtures

Run: `UPDATE_FIXTURES=1 pnpm test -- src/__tests__/acceptance/`

This rewrites all approved fixtures. Review the git diff:
- Every fixture should gain `kyteAuthContinuation: false` in `turnAnalysis` (except auth-continuation)
- Every fixture should gain `requiresAuthContinuation: false` in `runtimeSelection.policyFlags`
- `auth-continuation-after-login-turn.json` should show `kyteAuthContinuation: true`, `primaryIntent: kyte_auth_continuation`, `requiresAuthContinuation: true`
- `postConnect` compiled contract section should now include mandate text for fixtures where post-connect fires

If any fixture shows unexpected changes (e.g., wrong `primaryIntent`, wrong `finalOutput`), stop and investigate before approving.

### Step 4: Run full suite after re-approval

Run: `pnpm test`
Expected: 106+ tests pass, 0 failures.

### Step 5: Commit approved fixtures

```bash
git add src/__tests__/fixtures/approved/
git commit -m "test(acceptance): re-approve fixtures for kyteAuthContinuation, requiresAuthContinuation, and post-connect mandate wiring"
```

---

## Task 7: Wire `kyte_auth_continuation` into `BuiltinSkillConditions` (optional runtime matching)

### What

Add a `requiresAuthContinuation` condition to `BuiltinSkillConditions` so that a new `kyte_auth_continuation_connect` builtin skill can be selected by `RuntimeSelection` for `kyte_connected` turns. This replaces the last remaining behavioral decision in `PortfolioAgent`: which skill governs a `kyte_connected` turn.

**Current state:** `kyte_connected` turns activate the `kyte` bundle and `kyte_feature_access_connect` skill (via `kyteFlowContinuation = true`). That works but the skill isn't semantically correct for a post-auth turn.

**Only add this task if RuntimeSelection.spec.ts shows `resolvedSkillIds` for `kyte_connected` resolves to `kyte_feature_access_connect`.** If it already resolves a more appropriate skill, skip.

### Files

- Modify: `src/agents/skills/types.ts`
- Modify: `src/agents/skills/builtin/kyte.ts`
- Modify: `src/agents/runtime/RuntimeSelection.ts`
- Test: `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`

### Step 1: Add `requiresAuthContinuation` to `BuiltinSkillConditions`

```typescript
export interface BuiltinSkillConditions {
  kyteGateAllowed?: boolean;
  kyteGateReasons?: readonly BuiltinSkillKyteReason[];
  intentModes?: readonly BuiltinSkillIntentMode[];
  requiresHeartbeatInvocation?: boolean;
  heartbeatActionTypes?: readonly BuiltinSkillHeartbeatActionType[];
  requiresOperatorSkillManagement?: boolean;
  requiresAuthContinuation?: boolean;   // ← add
}
```

### Step 2: Add `kyte_auth_continuation_connect` skill to `kyte.ts`

```typescript
{
  id: 'kyte_auth_continuation_connect',
  name: 'Kyte auth continuation connect',
  source: 'builtin',
  priority: 310,   // higher than kyte_feature_access_connect
  allowedTools: ['connect_kyte_account'],
  when: {
    requiresAuthContinuation: true,
  },
  behavior: {
    goal: 'complete the pending Kyte account connection flow after auth callback',
    responseStyle: 'supportive',
    questionPolicy: 'avoid_questions_when_possible',
    toolPolicy: 'use_tools_only_when_needed',
  },
  rules: [
    'the user has returned from the Kyte auth flow — complete the connection',
    'call connect_kyte_account without email to finalize the login',
    'confirm what the tool result reported, then direct the user to their pending feature',
    'never claim Kai configured anything inside Kyte',
  ],
},
```

### Step 3: Add `requiresAuthContinuation` condition check to `matchesRuntimeConditions` in `RuntimeSelection.ts`

```typescript
if (conditions?.requiresAuthContinuation !== undefined) {
  const isAuthContinuation = analysis.primaryIntent === 'kyte_auth_continuation';
  if (isAuthContinuation !== conditions.requiresAuthContinuation) {
    return false;
  }
}
```

### Step 4: Write tests

```typescript
it('resolves kyte_auth_continuation_connect skill for kyte_connected turns', () => {
  const analysis = analyzeTurn({
    message: 'kyte_connected',
    runContext: makeContext(),
    userSkills: [],
    operatorSkillManagement: false,
    cachedPendingUserIntent: 'quero ativar pagamento online',
    heartbeatContext: null,
  });
  const selection = resolveRuntimeSelection({
    analysis,
    userSkills: [],
    operatorSkillManagement: false,
    enableUserSkills: false,
  });
  expect(selection.resolvedSkills.map(s => s.id)).toContain('kyte_auth_continuation_connect');
});
```

Run: `pnpm test src/__tests__/agents/runtime/RuntimeSelection.spec.ts`
Expected: PASS.

### Step 5: Re-approve acceptance fixtures

Run: `UPDATE_FIXTURES=1 pnpm test -- src/__tests__/acceptance/`

Verify `auth-continuation-after-login-turn.json` now shows `resolvedSkillIds: ['kyte_auth_continuation_connect']`.

### Step 6: Run full suite

Run: `pnpm test`
Expected: all tests pass.

### Step 7: Commit

```bash
git add src/agents/skills/types.ts src/agents/skills/builtin/kyte.ts src/agents/runtime/RuntimeSelection.ts \
        src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/fixtures/approved/
git commit -m "feat(runtime): add requiresAuthContinuation skill condition and kyte_auth_continuation_connect builtin skill"
```

---

## Task 8: Update `BuiltinSkillRegistry` spec and add integration guard

### What

Ensure the registry spec explicitly asserts `kyte_auth_continuation_connect` is registered, and add a guard test confirming all `BuiltinSkillConditions.requiresAuthContinuation = true` skills resolve ONLY on `kyte_auth_continuation` turns (not on normal kyte-flow-continuation turns).

### Files

- Modify: `src/__tests__/agents/skills/BuiltinSkillRegistry.spec.ts`
- Modify: `src/__tests__/integration/kyte-flow-continuity.spec.ts`

### Step 1: Add registry assertion

In `BuiltinSkillRegistry.spec.ts`:

```typescript
it('registers the kyte_auth_continuation_connect skill', () => {
  const skills = getBuiltinSkills();
  expect(skills.map(s => s.id)).toContain('kyte_auth_continuation_connect');
});
```

### Step 2: Add continuity guard in `kyte-flow-continuity.spec.ts`

```typescript
describe('kyte_auth_continuation isolation', () => {
  it('kyte_auth_continuation_connect does NOT activate on non-kyte_connected continuations', () => {
    const analysis = analyzeTurn({
      message: 'sim',
      runContext: makeCtx(),
      userSkills: [],
      operatorSkillManagement: false,
      cachedPendingUserIntent: 'quero ativar pagamento online',
      heartbeatContext: null,
    });
    const selection = resolveRuntimeSelection({
      analysis,
      userSkills: [],
      operatorSkillManagement: false,
      enableUserSkills: false,
    });
    expect(selection.resolvedSkills.map(s => s.id)).not.toContain('kyte_auth_continuation_connect');
  });
});
```

Run: `pnpm test src/__tests__/integration/kyte-flow-continuity.spec.ts`
Expected: PASS.

### Step 3: Run full suite

Run: `pnpm test`
Expected: all tests pass, count >= 769 (770 minus 1 skipped).

### Step 4: Commit

```bash
git add src/__tests__/agents/skills/BuiltinSkillRegistry.spec.ts \
        src/__tests__/integration/kyte-flow-continuity.spec.ts
git commit -m "test(runtime): assert kyte_auth_continuation_connect registration and isolation"
```

---

## Task 9: Final verification and branch push

### Step 1: Full suite

Run: `pnpm test`
Expected: all tests pass, zero failures.

### Step 2: TypeScript type check

Run: `pnpm exec tsc --noEmit`
Expected: zero type errors.

### Step 3: Confirm no remaining ad hoc routing in PortfolioAgent

Grep for the patterns that were ad hoc before this phase:

```bash
grep -n "kyte_connected\|POST_CONNECT_GUIDANCE\|shouldReplayPendingIntent" src/agents/PortfolioAgent.ts
```

Expected:
- `kyte_connected` — should NOT appear as a string comparison. If it does, find the line and confirm it is NOT a routing decision (e.g., it may appear in logging or diagnostics only).
- `POST_CONNECT_GUIDANCE` — should appear only as the `private static readonly` with the authoring comment.
- `shouldReplayPendingIntent` — should use `runtimeSelection.policyFlags.requiresAuthContinuation` (not `message.trim() === 'kyte_connected'`).

### Step 4: Acceptance matrix check

Confirm approved fixtures exist for all Kyte auth branches:

```bash
ls src/__tests__/fixtures/approved/ | grep kyte
```

Expected: at minimum:
- `kyte-no-account-turn.json` ✓
- `kyte-plan-too-low-turn.json` ✓
- `kyte-subscription-expired-turn.json` ✓
- `kyte-incomplete-profile-turn.json` ✓
- `connected-kyte-readonly-turn.json` ✓
- `auth-continuation-after-login-turn.json` ✓ (now with `kyteAuthContinuation: true`)
- `mixed-intent-kyte-digital-turn.json` ✓

### Step 5: Push branch

```bash
git push origin HEAD
```

---

## Acceptance Criteria

Phase 6 is done when ALL of the following are true:

1. `TurnAnalysis.kyteAuthContinuation` is `true` for `kyte_connected` turns with pending flow, `false` everywhere else.
2. `TurnAnalysis.primaryIntent` is `'kyte_auth_continuation'` for those turns.
3. `RuntimeSelection.policyFlags.requiresAuthContinuation` is `true` for those turns, `false` everywhere else.
4. `PortfolioAgent.shouldReplayPendingIntent` reads `requiresAuthContinuation` — no string comparison of `kyte_connected`.
5. `kyte-post-connect.mandate.md` and `kyte-login-link.mandate.md` exist and are loaded by `buildPostConnectContract`.
6. `POST_CONNECT_GUIDANCE` is documented as implementing the mandate, not as the behavioral source of truth.
7. `kyte_auth_continuation_connect` skill is registered and resolves ONLY on `kyte_auth_continuation` turns.
8. All approved fixtures updated: `kyteAuthContinuation` and `requiresAuthContinuation` fields present.
9. `auth-continuation-after-login-turn.json` shows `primaryIntent: kyte_auth_continuation`, `kyteAuthContinuation: true`, `requiresAuthContinuation: true`.
10. `pnpm test` passes all tests. `tsc --noEmit` passes with zero errors.

## Non-Negotiable Constraints

- Do NOT modify `.clawdbot/config.json`, `active-tasks.json`, or `scripts/*.sh`.
- Do NOT touch `PROJECT_EVOLUTION_SUMMARY.md`.
- Do NOT rewrite or downgrade any contract mandate files that already pass acceptance.
- Do NOT change `resolveKyteLoginLinkReply` behavior — the deterministic override stays. Only the string-match routing moves to the policy flag.
- All changes within the `kai/` subdirectory only.
- Completion mode: PR (this repo has CI and reviewer bots).
