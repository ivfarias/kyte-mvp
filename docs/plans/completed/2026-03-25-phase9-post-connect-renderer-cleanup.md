# Phase 9: Post-Connect Deterministic Renderer + Dead Code Elimination

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Eliminate the post-connect dual source of truth by introducing a `PostConnectRenderer` following the `CapabilityRenderer` pattern. Remove dead specialist prompt files. Fix the temporal coupling in `preparePortfolioSession`. Shed ~250 lines from `PortfolioAgent`.

**Architecture:** Three problems, one coherent fix:

1. **Post-connect dual truth** — `buildKytePostConnectReply` + `POST_CONNECT_GUIDANCE` produce the output that overrides the LLM. The mandate file `kyte-post-connect.mandate.md` governs nothing. Fix: add `'post_connect'` and `'login_link'` to `DETERMINISTIC_RENDERERS`. Build `PostConnectRenderer` as a pure function. `RuntimeSelection` detects post-connect/login-link conditions from prior turn tool results and sets `deterministicRenderer`. `PortfolioAgent` routes to the renderer like it does for `capability_report` — no LLM call, no override. Delete the mandate file, the guidance map, and the builder methods.

2. **Dead specialist files** — `digital.ts`, `finance.ts`, `operations.ts`, `retail.ts` are imported nowhere. Each pays a Langfuse roundtrip for nothing. Delete them.

3. **Temporal coupling** — The `pendingUserIntent` pre-seed / overwrite pattern in `preparePortfolioSession` is a load-bearing comment. Fix: extract `resolveKyteIntentFromAnalysis` to make the two-assignment sequence unnecessary, or make the dependency explicit in the type system.

**Tech Stack:** TypeScript, Vitest, existing `CapabilityRenderer` / `RuntimeSelection` / `DETERMINISTIC_RENDERERS` pattern.

---

## Pre-flight

Read these files before starting:

- `src/agents/runtime/types.ts` — `DETERMINISTIC_RENDERERS`, `DeterministicRendererKind`, `RuntimeSelection`
- `src/agents/runtime/RuntimeSelection.ts` — `resolveDeterministicRenderer`, `resolvePolicyFlags`
- `src/agents/runtime/CapabilityRenderer.ts` — the exact pattern to replicate for PostConnectRenderer
- `src/agents/PortfolioAgent.ts` — lines 155–180 (`POST_CONNECT_GUIDANCE`), 493–545 (override path in `runPortfolioManager`), 637–865 (`resolveKyteLoginLinkReply`, `resolveKytePostConnectReply`, `buildKytePostConnectReply`, `resolvePostConnectContext`, `findLatestConnectKyteResult`), 995–1020 (temporal coupling in `preparePortfolioSession`)
- `src/agents/contracts/postConnect.contract.ts` — `PostConnectContractContext`, `PostConnectFeature`, `PostConnectGuidanceKey`, `ConnectionKind`
- `src/agents/prompts/digital.ts`, `finance.ts`, `operations.ts`, `retail.ts` — confirm zero imports, then delete
- `src/__tests__/acceptance/runtime-artifacts.acceptance.spec.ts` — acceptance harness pattern
- `src/__tests__/fixtures/approved/auth-continuation-after-login-turn.json` — the key fixture for post-connect
- `src/__tests__/agents/runtime/RuntimeSelection.spec.ts` — test structure
- `config.kyteAuth.accessUrl`, `config.kyteAuth.downloadUrl` — confirm these are in `src/shared/config/config.ts`

Run `pnpm test` to confirm all tests green before touching anything.

---

## Task 1: Add `'post_connect'` and `'login_link'` to `DETERMINISTIC_RENDERERS`

### What

Extend the renderer union in `types.ts`. No logic changes yet — just the type.

### Files

- Modify: `src/agents/runtime/types.ts`

### Step 1: Add the two new renderer kinds

```typescript
export const DETERMINISTIC_RENDERERS = [
  'none',
  'capability_report',
  'post_connect',
  'login_link',
] as const;
```

### Step 2: Run tsc to confirm no downstream breakage

Run: `pnpm exec tsc --noEmit`
Expected: zero errors (existing `=== 'capability_report'` checks still compile; no exhaustive switch on this union).

### Step 3: Commit

```bash
git add src/agents/runtime/types.ts
git commit -m "feat(runtime): add post_connect and login_link to DeterministicRendererKind"
```

---

## Task 2: Build `PostConnectRenderer`

### What

Pure function, no LLM, no async IO. Mirrors `CapabilityRenderer`. Takes a `PostConnectRenderInput` and returns the final user-facing string.

The strings it produces must exactly match what `buildKytePostConnectReply` and `resolveKyteLoginLinkReply` produce today — this is a pure extraction, not a behavior change. Copy the string logic verbatim from `PortfolioAgent` into the renderer.

### Files

- Create: `src/agents/runtime/PostConnectRenderer.ts`
- Test: `src/__tests__/agents/runtime/PostConnectRenderer.spec.ts`

### Step 1: Write the tests first

```typescript
import { describe, expect, it } from 'vitest';
import { renderPostConnect } from '../../../agents/runtime/PostConnectRenderer.js';

describe('renderPostConnect', () => {
  describe('login_link renderer', () => {
    it('renders login link reply', () => {
      const result = renderPostConnect({
        kind: 'login_link',
        link: 'https://pos.auth.kyteapp.com?wid=123&_r=...',
        retry: false,
      });
      expect(result).toBe('Abra este link para finalizar a conexão: https://pos.auth.kyteapp.com?wid=123&_r=...');
    });

    it('prepends retry prefix when retry=true', () => {
      const result = renderPostConnect({
        kind: 'login_link',
        link: 'https://pos.auth.kyteapp.com?wid=123',
        retry: true,
      });
      expect(result).toContain('Seu acesso ainda esta sendo ativado.');
      expect(result).toContain('https://pos.auth.kyteapp.com?wid=123');
    });
  });

  describe('post_connect renderer', () => {
    it('renders new_user with inventory_control guidance', () => {
      const result = renderPostConnect({
        kind: 'post_connect',
        connectionKind: 'new_user',
        guidanceKey: 'inventory_control',
        accessUrl: 'https://pos.kyte.com.br',
        downloadUrl: null,
      });
      expect(result).toContain('Sua conta na Kyte foi conectada.');
      expect(result).toContain('estoque');
      expect(result).toContain('https://pos.kyte.com.br');
    });

    it('renders login_completed with online_payment guidance', () => {
      const result = renderPostConnect({
        kind: 'post_connect',
        connectionKind: 'login_completed',
        guidanceKey: 'online_payment',
        accessUrl: 'https://pos.kyte.com.br',
        downloadUrl: null,
      });
      expect(result).toContain('Sua conexao com a Kyte foi concluida.');
      expect(result).toContain('pagamento online');
    });

    it('renders payments_and_pos guidance', () => {
      const result = renderPostConnect({
        kind: 'post_connect',
        connectionKind: 'new_user',
        guidanceKey: 'payments_and_pos',
        accessUrl: 'https://pos.kyte.com.br',
        downloadUrl: 'https://kyte.app.link/download',
      });
      expect(result).toContain('PDV');
      expect(result).toContain('Se precisar instalar o app');
      expect(result).toContain('https://kyte.app.link/download');
    });

    it('renders generic fallback when guidanceKey is null', () => {
      const result = renderPostConnect({
        kind: 'post_connect',
        connectionKind: 'existing_user',
        guidanceKey: null,
        accessUrl: null,
        downloadUrl: null,
      });
      expect(result).toContain('Sua conta da Kyte ja esta conectada aqui.');
      expect(result).toContain('Abra a Kyte e');
    });

    it('returns single formatted sentence', () => {
      const result = renderPostConnect({
        kind: 'post_connect',
        connectionKind: 'new_user',
        guidanceKey: 'online_payment',
        accessUrl: null,
        downloadUrl: null,
      });
      // Should be at most 2 sentences, no trailing whitespace
      expect(result.trim()).toBe(result);
    });
  });
});
```

Run: `pnpm test src/__tests__/agents/runtime/PostConnectRenderer.spec.ts`
Expected: FAIL (file doesn't exist yet).

### Step 2: Implement `PostConnectRenderer.ts`

The string logic is a direct extraction from `PortfolioAgent.buildKytePostConnectReply` and `resolveKyteLoginLinkReply`. Copy verbatim, do not change behavior.

```typescript
import { formatOneSentence } from '../../shared/utils/formatting.js';
import type { PostConnectGuidanceKey } from '../contracts/postConnect.contract.js';
import type { ConnectionKind } from '../kyte/KyteAccountConnectionService.js';

/**
 * PostConnectRenderer — deterministic post-connect and login-link renderer.
 *
 * Pure function: no LLM, no async IO.
 * Produces the exact user-facing string for post-connect and login-link turns.
 * This is the single source of truth for post-connect output.
 */

const POST_CONNECT_GUIDANCE: Record<
  PostConnectGuidanceKey,
  Record<ConnectionKind, string>
> = {
  payments_and_pos: {
    new_user: 'conclua o cadastro inicial e siga para as configuracoes de pagamento online e PDV dentro do app.',
    existing_user: 'siga para as configuracoes de pagamento online e PDV dentro do app.',
    login_completed: 'siga para as configuracoes de pagamento online e PDV dentro do app.',
  },
  inventory_control: {
    new_user: 'conclua o cadastro inicial e siga para as configuracoes de estoque dentro do app.',
    existing_user: 'siga para as configuracoes de estoque dentro do app.',
    login_completed: 'siga para as configuracoes de estoque dentro do app.',
  },
  online_payment: {
    new_user: 'conclua o cadastro inicial e siga para as configuracoes de pagamento online dentro do app.',
    existing_user: 'siga para as configuracoes de pagamento online dentro do app.',
    login_completed: 'siga para as configuracoes de pagamento online dentro do app.',
  },
};

export type PostConnectRenderInput =
  | {
      kind: 'login_link';
      link: string;
      retry: boolean;
    }
  | {
      kind: 'post_connect';
      connectionKind: ConnectionKind;
      guidanceKey: PostConnectGuidanceKey | null | undefined;
      accessUrl: string | null | undefined;
      downloadUrl: string | null | undefined;
    };

export function renderPostConnect(input: PostConnectRenderInput): string {
  if (input.kind === 'login_link') {
    const prefix = input.retry ? 'Seu acesso ainda esta sendo ativado. ' : '';
    return `${prefix}Abra este link para finalizar a conexão: ${input.link.trim()}`;
  }

  const { connectionKind, guidanceKey, accessUrl, downloadUrl } = input;

  const opening =
    connectionKind === 'new_user'
      ? 'Sua conta na Kyte foi conectada.'
      : connectionKind === 'login_completed'
        ? 'Sua conexao com a Kyte foi concluida.'
        : 'Sua conta da Kyte ja esta conectada aqui.';

  const accessTarget = typeof accessUrl === 'string' ? accessUrl.trim() : '';
  const downloadTarget = typeof downloadUrl === 'string' ? downloadUrl.trim() : '';
  const accessInstruction = accessTarget ? `Abra ${accessTarget} e ` : 'Abra a Kyte e ';

  const guidance =
    guidanceKey && POST_CONNECT_GUIDANCE[guidanceKey]
      ? POST_CONNECT_GUIDANCE[guidanceKey][connectionKind]
      : connectionKind === 'new_user'
        ? 'conclua o cadastro inicial e finalize a configuracao necessaria dentro do app.'
        : 'verifique esse recurso e conclua a configuracao necessaria dentro do app.';

  const downloadInstruction = downloadTarget
    ? ` Se precisar instalar o app, use ${downloadTarget}.`
    : '';

  return formatOneSentence(`${opening} ${accessInstruction}${guidance}${downloadInstruction}`);
}
```

### Step 3: Run tests

Run: `pnpm test src/__tests__/agents/runtime/PostConnectRenderer.spec.ts`
Expected: all PASS.

### Step 4: Commit

```bash
git add src/agents/runtime/PostConnectRenderer.ts \
        src/__tests__/agents/runtime/PostConnectRenderer.spec.ts
git commit -m "feat(runtime): add PostConnectRenderer — deterministic post-connect and login-link output"
```

---

## Task 3: Wire `PostConnectRenderer` into `RuntimeSelection`

### What

`resolveDeterministicRenderer` currently only checks `capabilityListRequest`. It needs to also detect post-connect and login-link conditions.

**Important constraint:** `RuntimeSelection` currently has no access to prior turn tool results — it only sees `TurnAnalysis`. The post-connect detection (`findLatestConnectKyteResult`) happens *after* the LLM run in `runPortfolioManager`, which is too late to set `deterministicRenderer` at `RuntimeSelection` time.

**The correct fix:** Move the connect-result detection *earlier* — into `preparePortfolioSession`, before `ensureRuntimeArtifacts`. The detected result becomes part of the context that `analyzeTurn` or `RuntimeSelection` can read.

Specifically: scan `prior` (loaded history) in `preparePortfolioSession` for a connect result. If found, pass it as an override input to `ensureRuntimeArtifacts` so `RuntimeSelection` can set the renderer before the LLM runs.

This also solves the temporal coupling problem (Point 4): rather than pre-seeding `agentContext` with `pendingUserIntent` before the runtime artifacts are computed, we pass the connect result as an explicit typed input.

### Files

- Modify: `src/agents/runtime/types.ts` — add `postConnectContext` to `TurnAnalysis` or as a `RuntimeSelection` input
- Modify: `src/agents/runtime/RuntimeSelection.ts` — `resolveDeterministicRenderer` reads post-connect condition
- Modify: `src/agents/PortfolioAgent.ts` — detect connect result from prior history, pass to runtime
- Test: `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`

### Step 1: Add `postConnectContext` to `RuntimeSelection` input

Rather than threading through `TurnAnalysis` (which doesn't need to know about tool results), add it as a direct input to `resolveRuntimeSelection`:

In `RuntimeSelection.ts`, update the input type:

```typescript
import type { PostConnectRenderInput } from './PostConnectRenderer.js';

export function resolveRuntimeSelection(input: {
  analysis: TurnAnalysis;
  userSkills: readonly SkillDefinition[];
  operatorSkillManagement: boolean;
  enableUserSkills: boolean;
  detectedPostConnect?: PostConnectRenderInput | null;   // ← add
}): RuntimeSelection {
```

### Step 2: Update `resolveDeterministicRenderer` to accept context

```typescript
function resolveDeterministicRenderer(
  analysis: TurnAnalysis,
  detectedPostConnect?: PostConnectRenderInput | null
): RuntimeSelection['deterministicRenderer'] {
  if (analysis.capabilityListRequest) return 'capability_report';
  if (detectedPostConnect?.kind === 'login_link') return 'login_link';
  if (detectedPostConnect?.kind === 'post_connect') return 'post_connect';
  return 'none';
}
```

Pass `input.detectedPostConnect` when calling `resolveDeterministicRenderer`.

Also store `detectedPostConnect` on `RuntimeSelection` so `PortfolioAgent` can retrieve the render input without re-computing it:

```typescript
export interface RuntimeSelection {
  // ... existing fields ...
  detectedPostConnect: PostConnectRenderInput | null;
}
```

### Step 3: Detect connect result in `PortfolioAgent.preparePortfolioSession`

After loading `prior` history, scan it for a connect result using the existing `findLatestConnectKyteResult` logic — but now as a free function (extract it from the class or call it as a module-level helper):

```typescript
// In preparePortfolioSession, after loading prior:
const detectedPostConnect = detectPostConnectFromHistory(prior, {
  pendingIntent: cachedPendingUserIntent,
  accessUrl: config.kyteAuth.accessUrl,
  downloadUrl: config.kyteAuth.downloadUrl,
});
```

Pass `detectedPostConnect` into `ensureRuntimeArtifacts` (and then into `resolveRuntimeSelection`).

This **also** eliminates the temporal coupling: the `pendingUserIntent` pre-seed is needed only to detect `hasPendingKyteFlow`. After this change, `detectedPostConnect` is resolved from `prior` directly — it doesn't depend on `agentContext.pendingUserIntent`. The two-assignment pattern becomes unnecessary for the post-connect case.

### Step 4: Write tests

```typescript
// RuntimeSelection.spec.ts
it('sets deterministicRenderer to login_link when detectedPostConnect is login_link', () => {
  const analysis = analyzeTurn({ message: 'kyte_connected', ... cachedPendingUserIntent: '...' ... });
  const selection = resolveRuntimeSelection({
    analysis,
    userSkills: [],
    operatorSkillManagement: false,
    enableUserSkills: false,
    detectedPostConnect: { kind: 'login_link', link: 'https://...', retry: false },
  });
  expect(selection.deterministicRenderer).toBe('login_link');
  expect(selection.detectedPostConnect?.kind).toBe('login_link');
});

it('sets deterministicRenderer to post_connect when detectedPostConnect is post_connect', () => {
  const selection = resolveRuntimeSelection({
    analysis: analyzeTurn({ message: 'kyte_connected', ... }),
    userSkills: [],
    operatorSkillManagement: false,
    enableUserSkills: false,
    detectedPostConnect: {
      kind: 'post_connect',
      connectionKind: 'login_completed',
      guidanceKey: 'online_payment',
      accessUrl: 'https://pos.kyte.com.br',
      downloadUrl: null,
    },
  });
  expect(selection.deterministicRenderer).toBe('post_connect');
});

it('sets deterministicRenderer to none when no post-connect detected', () => {
  const selection = resolveRuntimeSelection({
    analysis: analyzeTurn({ message: 'quero estoque', ... }),
    userSkills: [],
    operatorSkillManagement: false,
    enableUserSkills: false,
    detectedPostConnect: null,
  });
  expect(selection.deterministicRenderer).toBe('none');
});
```

Run: `pnpm test src/__tests__/agents/runtime/RuntimeSelection.spec.ts`
Expected: PASS.

### Step 5: Run full suite

Run: `pnpm test`
Expected: may see fixture divergences — fix in Task 5.

### Step 6: Commit

```bash
git add src/agents/runtime/types.ts \
        src/agents/runtime/RuntimeSelection.ts \
        src/agents/runtime/PostConnectRenderer.ts \
        src/__tests__/agents/runtime/RuntimeSelection.spec.ts
git commit -m "feat(runtime): wire PostConnectRenderer into RuntimeSelection via detectedPostConnect"
```

---

## Task 4: Route `PortfolioAgent` to renderer, delete dead methods

### What

In `runPortfolioManager`, add the two new renderer cases before the LLM call. Then delete `POST_CONNECT_GUIDANCE`, `buildKytePostConnectReply`, `resolveKytePostConnectReply`, `resolveKyteLoginLinkReply`, `resolvePostConnectContext`, `parsePostConnectConnectionKind`, and the override path (lines 505–530). The `findLatestConnectKyteResult` and `classifyTurnHistory` stay — they're still used for `hasSuccessfulToolProof` and history classification.

Also delete `kyte-post-connect.mandate.md` and `kyte-login-link.mandate.md` — they governed nothing. Update `README.md` to remove them.

### Files

- Modify: `src/agents/PortfolioAgent.ts`
- Delete: `src/agents/contracts/content/kyte-post-connect.mandate.md`
- Delete: `src/agents/contracts/content/kyte-login-link.mandate.md`
- Modify: `src/agents/contracts/content/README.md`
- Modify: `src/agents/contracts/postConnect.contract.ts` — remove mandate loading (it's no longer used by the renderer; the renderer is standalone)

### Step 1: Add renderer dispatch in `runPortfolioManager`

Add after the capability report renderer check and before the LLM run:

```typescript
// Post-connect and login-link turns: skip LLM entirely
if (
  prepared.runtimeSelection.deterministicRenderer === 'post_connect' ||
  prepared.runtimeSelection.deterministicRenderer === 'login_link'
) {
  const detectedPostConnect = prepared.runtimeSelection.detectedPostConnect;
  if (detectedPostConnect) {
    const renderedOutput = renderPostConnect(detectedPostConnect);

    // Clear pending intent on post-connect completion
    if (detectedPostConnect.kind === 'post_connect') {
      this.clearPendingUserIntent(input.cache, tenantScope.wid);
    }

    try {
      getActiveCollector()?.completeRuntimeTurn(effectiveRequestId, {
        compiledContracts: undefined,
        rawInputTurns: [],
        toolCalls: [],
        toolResults: [],
        finalOutput: renderedOutput,
      });
    } catch (captureErr) {
      this.logger?.warn?.('[runPortfolioManager] post-connect renderer capture failed', { error: captureErr });
    }

    return renderedOutput;
  }
}
```

### Step 2: Remove the override path from post-LLM output assembly

Delete these lines in `runPortfolioManager` (the override block):
```typescript
const exactLoginLinkReply = this.resolveKyteLoginLinkReply(latestNewConnectResult);
const exactPostConnectReply = this.resolveKytePostConnectReply(latestNewConnectResult, { ... });
this.logKyteLoginLinkDiagnostics({ ... });
const finalOutput = exactLoginLinkReply ?? exactPostConnectReply ?? composeAssistantFinalMessage(finalTextStr);
```

Replace with:
```typescript
const finalOutput = composeAssistantFinalMessage(finalTextStr);
```

Remove the `!exactLoginLinkReply && !exactPostConnectReply` guards in the tool-proof block.

Remove:
```typescript
if (!exactLoginLinkReply && exactPostConnectReply && postConnectPendingUserIntent) {
  this.clearPendingUserIntent(cache, prepared.tenantScope.wid);
}
```

(Clearing now happens in the renderer dispatch above.)

### Step 3: Delete the dead methods

Remove from `PortfolioAgent`:
- `private static readonly POST_CONNECT_GUIDANCE` (lines 158–180)
- `private resolveKyteLoginLinkReply()`
- `private resolveKytePostConnectReply()`
- `private buildKytePostConnectReply()`
- `private resolvePostConnectContext()`
- `private parsePostConnectConnectionKind()`
- `private logKyteLoginLinkDiagnostics()`
- `private summarizeKyteToolItem()`
- `private previewDiagnosticValue()`
- `private redactDiagnosticUrls()`

Also remove:
- `postConnectPendingUserIntent` variable
- `const exactLoginLinkReply` / `const exactPostConnectReply` references

Remove unused imports: `PostConnectGuidanceKey`, `PostConnectConnectionKind`, `type PostConnectContext`, and `buildPostConnectContract` if it's no longer called (check — it may still be used in `buildContractSystemItem`).

**Check `buildContractSystemItem`:** it calls `buildPostConnectContract({ context: postConnectContext })`. After this change, post-connect turns skip the LLM entirely, so the contract is never compiled for them. However, `buildContractSystemItem` is still called for all *other* turns. The `postConnectContext` detection inside `buildContractSystemItem` was based on prior-history scans — those can now be removed since post-connect turns skip LLM. Simplify `buildContractSystemItem` to remove the `resolvePostConnectContext` call and `buildPostConnectContract` injection (the renderer handles post-connect; the contract layer doesn't need to).

### Step 4: Delete mandate files

```bash
git rm src/agents/contracts/content/kyte-post-connect.mandate.md
git rm src/agents/contracts/content/kyte-login-link.mandate.md
```

Update `README.md`: remove both rows from the table. Add a note:
```markdown
### Removed — Phase 9

| `kyte-post-connect.mandate.md` | Removed. Post-connect output is now deterministic via `PostConnectRenderer`. |
| `kyte-login-link.mandate.md` | Removed. Login-link output is now deterministic via `PostConnectRenderer`. |
```

### Step 5: Run tests

Run: `pnpm test`
Expected: unit tests pass. Acceptance fixture for `auth-continuation-after-login-turn` will diverge — it previously showed the LLM path with the override; now it should show `deterministicRenderer: 'post_connect'` and skip the LLM entirely. Fix in Task 5.

### Step 6: Commit

```bash
git add -A
git commit -m "refactor(portfolio): route post-connect and login-link through PostConnectRenderer, delete dead override path"
```

---

## Task 5: Delete dead specialist prompt files

### What

`digital.ts`, `finance.ts`, `operations.ts`, `retail.ts` are imported nowhere. Each calls `resolveLangfuseTextPrompt` on every specialist turn for no purpose. Delete them.

Verify zero imports first:

```bash
grep -rn "from.*prompts/digital\|from.*prompts/finance\|from.*prompts/operations\|from.*prompts/retail" src/ --include="*.ts" | grep -v "^src/agents/prompts/"
```

Expected: no output. If any imports exist, investigate before deleting.

### Files

- Delete: `src/agents/prompts/digital.ts`
- Delete: `src/agents/prompts/finance.ts`
- Delete: `src/agents/prompts/operations.ts`
- Delete: `src/agents/prompts/retail.ts`

### Step 1: Delete

```bash
git rm src/agents/prompts/digital.ts \
       src/agents/prompts/finance.ts \
       src/agents/prompts/operations.ts \
       src/agents/prompts/retail.ts
```

### Step 2: Run tsc + tests

Run: `pnpm exec tsc --noEmit && pnpm test`
Expected: zero errors, all tests pass.

### Step 3: Commit

```bash
git commit -m "chore: delete dead specialist prompt files — digital, finance, operations, retail"
```

---

## Task 6: Fix temporal coupling in `preparePortfolioSession`

### What

The load-bearing comment at lines 1007–1010 documents an ordering constraint that's invisible to refactoring:

```typescript
// NOTE: pre-seeding pendingUserIntent before ensureRuntimeArtifacts is load-bearing —
// analyzeTurn reads it via extractPendingUserIntent to compute hasPendingKyteFlow.
// The second assignment below overwrites with the kyte gate's resolved intent.
// Do not insert extractPendingUserIntent() calls between these two lines.
rawAgentContext.pendingUserIntent = cachedPendingUserIntent;
const agentContext = buildAgentContext(rawAgentContext) as MutableRunContext;
...
const { turnAnalysis, runtimeSelection } = this.ensureRuntimeArtifacts(agentContext);
const kyteFeatureGate = turnAnalysis.kyteFeatureGate;
agentContext.pendingUserIntent = kyteFeatureGate?.pendingUserIntent ?? cachedPendingUserIntent;
```

The fix: pass `cachedPendingUserIntent` as an explicit typed parameter to `ensureRuntimeArtifacts` rather than relying on `agentContext` mutation ordering. `ensureRuntimeArtifacts` passes it directly to `analyzeTurn`.

### Files

- Modify: `src/agents/PortfolioAgent.ts`

### Step 1: Update `ensureRuntimeArtifacts` signature

Change from reading `cachedPendingUserIntent` off `mutableContext` to accepting it as an explicit parameter:

```typescript
private ensureRuntimeArtifacts(
  runContext: Record<string, unknown>,
  cachedPendingUserIntent: string | null  // ← explicit param
): RuntimeArtifacts {
```

Inside `ensureRuntimeArtifacts`, pass it directly to `analyzeTurn` instead of calling `this.extractPendingUserIntent(mutableContext)`:

```typescript
const turnAnalysis = analyzeTurn({
  // ...
  cachedPendingUserIntent,  // explicit, not from agentContext
  // ...
});
```

### Step 2: Update `preparePortfolioSession` call site

Remove the pre-seed assignment:
```typescript
// DELETE THIS:
rawAgentContext.pendingUserIntent = cachedPendingUserIntent;
```

Pass it explicitly:
```typescript
const { turnAnalysis, runtimeSelection } = this.ensureRuntimeArtifacts(
  agentContext,
  cachedPendingUserIntent   // ← explicit
);
```

The post-analysis overwrite stays (it's needed to update `agentContext.pendingUserIntent` for tool context):
```typescript
agentContext.pendingUserIntent = kyteFeatureGate?.pendingUserIntent ?? cachedPendingUserIntent;
```

Delete the load-bearing comment — it no longer applies.

### Step 3: Run tests

Run: `pnpm test`
Expected: all pass.

### Step 4: Commit

```bash
git add src/agents/PortfolioAgent.ts
git commit -m "refactor(portfolio): eliminate temporal coupling in preparePortfolioSession — pass cachedPendingUserIntent explicitly to ensureRuntimeArtifacts"
```

---

## Task 7: Re-approve acceptance fixtures

### What

The `auth-continuation-after-login-turn.json` fixture will have changed significantly:
- `deterministicRenderer` was `'none'` (LLM ran, override applied) — now will be `'post_connect'`
- `toolCalls` and `toolResults` were empty (no tools called in the acceptance test) — still empty, but now the renderer path fires
- `compiledContracts` was the full system prompt — now may be empty/undefined (renderer skips LLM)
- `finalOutput` was the deterministic string — must still match exactly

All other fixtures gain `detectedPostConnect: null` if it's included in the recorded artifact.

### Step 1: Run acceptance tests to see divergences

Run: `pnpm test src/__tests__/acceptance/`

### Step 2: Verify `auth-continuation-after-login-turn` fixture expectations

The test asserts:
```typescript
expect(fixture.finalOutput).toContain('pagamento');
expect(fixture.finalOutput).toContain('PDV');
```

These must still pass after the renderer change. Confirm the `PostConnectRenderer` with `guidanceKey: 'payments_and_pos'` and `connectionKind: 'login_completed'` produces output containing both.

### Step 3: Re-approve

Run: `UPDATE_FIXTURES=1 pnpm test -- src/__tests__/acceptance/`

Review the git diff carefully:
- `auth-continuation-after-login-turn.json`: `deterministicRenderer` should be `'post_connect'`, `finalOutput` should contain 'pagamento' and 'PDV'
- All other fixtures: unchanged or minimal additions

### Step 4: Run full suite

Run: `pnpm test`
Expected: all pass.

### Step 5: Commit

```bash
git add src/__tests__/fixtures/approved/
git commit -m "test(acceptance): re-approve fixtures for PostConnectRenderer deterministic path"
```

---

## Task 8: Final verification

### Step 1: Full suite + type check

```bash
pnpm test && pnpm exec tsc --noEmit
```

### Step 2: Line count audit

```bash
wc -l src/agents/PortfolioAgent.ts
```

Expected: substantially below 1516 (target ~1250 or less).

### Step 3: Dead code audit

```bash
# No mandate files for non-existent renderers
ls src/agents/contracts/content/ | grep kyte-post-connect
# Expected: no output

# No dead specialist files
ls src/agents/prompts/
# Expected: portfolio.ts, utils.ts only (and index if present)

# No override path in PortfolioAgent
grep -n "exactLoginLinkReply\|exactPostConnectReply\|POST_CONNECT_GUIDANCE\|buildKytePostConnectReply\|resolveKyteLoginLinkReply" src/agents/PortfolioAgent.ts
# Expected: zero matches

# Temporal coupling comment gone
grep -n "load-bearing\|Do not insert extractPendingUserIntent" src/agents/PortfolioAgent.ts
# Expected: zero matches

# Renderer dispatch present
grep -n "post_connect\|login_link" src/agents/PortfolioAgent.ts
# Expected: renderer dispatch block present
```

### Step 4: Push and PR

```bash
git push origin feat/phase9-post-connect-renderer-cleanup
gh pr create \
  --title "Phase 9: PostConnectRenderer, dead code elimination, temporal coupling fix" \
  --body "Resolves the three structural problems identified in the critical architecture assessment.

## What changed

### PostConnectRenderer (the main fix)
- Added \`'post_connect'\` and \`'login_link'\` to \`DETERMINISTIC_RENDERERS\`
- Created \`PostConnectRenderer.ts\` — pure function, no LLM, exact same strings as before
- \`RuntimeSelection\` detects post-connect/login-link from prior history, sets \`deterministicRenderer\`
- \`PortfolioAgent\` routes to renderer before the LLM call — model is never invoked on these turns
- Deleted \`kyte-post-connect.mandate.md\` and \`kyte-login-link.mandate.md\` (governed nothing)
- Deleted \`POST_CONNECT_GUIDANCE\`, \`buildKytePostConnectReply\`, \`resolveKyteLoginLinkReply\`, \`resolveKytePostConnectReply\`, \`resolvePostConnectContext\`, and diagnostic logging helpers from PortfolioAgent
- Net: ~250 lines removed from PortfolioAgent

### Dead code elimination
- Deleted \`digital.ts\`, \`finance.ts\`, \`operations.ts\`, \`retail.ts\` — zero imports, Langfuse roundtrip for nothing

### Temporal coupling fix
- \`ensureRuntimeArtifacts\` now accepts \`cachedPendingUserIntent\` as an explicit typed parameter
- Removed load-bearing comment and pre-seed mutation from \`preparePortfolioSession\`

## Acceptance criteria
- \`auth-continuation-after-login-turn\` fixture: \`deterministicRenderer: post_connect\`, output contains 'pagamento' and 'PDV'
- \`pnpm test\` all pass
- \`tsc --noEmit\` clean
- PortfolioAgent.ts < 1300 lines
"
```

---

## Acceptance Criteria

Phase 9 is done when ALL of the following are true:

1. `DETERMINISTIC_RENDERERS` includes `'post_connect'` and `'login_link'`.
2. `PostConnectRenderer.ts` exists as a pure function with full test coverage.
3. `RuntimeSelection.deterministicRenderer` is `'post_connect'` or `'login_link'` on auth-continuation turns with a connect result.
4. `PortfolioAgent.runPortfolioManager` dispatches to `renderPostConnect` before the LLM call for those turns.
5. `POST_CONNECT_GUIDANCE`, `buildKytePostConnectReply`, `resolveKyteLoginLinkReply`, `resolveKytePostConnectReply`, `resolvePostConnectContext` are deleted from `PortfolioAgent`.
6. `kyte-post-connect.mandate.md` and `kyte-login-link.mandate.md` are deleted.
7. `digital.ts`, `finance.ts`, `operations.ts`, `retail.ts` are deleted.
8. Temporal coupling comment is gone; `ensureRuntimeArtifacts` takes explicit `cachedPendingUserIntent`.
9. `auth-continuation-after-login-turn.json` fixture shows `deterministicRenderer: 'post_connect'`.
10. `pnpm test` all pass. `tsc --noEmit` clean. `PortfolioAgent.ts` < 1300 lines.

## Non-Negotiable Constraints

- Output strings from `PostConnectRenderer` must match exactly what `buildKytePostConnectReply` produced before — this is behavior-preserving, not behavior-changing.
- Do NOT modify `PROJECT_EVOLUTION_SUMMARY.md`.
- Do NOT modify the plan files.
- All changes within the `kai/` subdirectory only.
- Completion mode: PR (repo has CI and reviewer bots).
