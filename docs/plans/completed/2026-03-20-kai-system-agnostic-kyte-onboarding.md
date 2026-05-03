# Kai System-Agnostic Kyte Onboarding Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Make Kai’s Kyte-gated flow business-assistant-first by moving more behavior into deterministic orchestration: preserve the user’s blocked goal through connection, return structured post-connect guidance, narrow tool exposure on gated turns, and keep prompt changes thin and non-salesy.

**Architecture:** Keep the Stage 1 gate and auth/runtime boundaries intact, but stop relying on prompt prose for most of the post-connect behavior. Introduce a small contract/runtime layer, similar to the existing `KYTE_GATE` fragment: a deterministic `POST_CONNECT` contract plus runtime reply policy in `PortfolioAgent`. Use env-backed access/download URLs and cached blocked intent as runtime inputs. Prefer orchestration-level tool narrowing over prompt-only instructions. Do not introduce Stage 2 skills or broad docs-search orchestration in this pass.

**Tech Stack:** TypeScript, Vitest, OpenAI Agents runtime, `PortfolioAgent`, `ContractCompiler`, `KYTE_GATE` contract pattern, env-backed config in `src/shared/config/config.ts`.

---

### Task 1: Add a deterministic POST_CONNECT contract fragment

**Files:**
- Create: `src/agents/contracts/postConnect.contract.ts`
- Modify: `src/agents/contracts/ContractCompiler.ts`
- Test: `src/__tests__/agents/contracts/postConnect.contract.spec.ts`
- Test: `src/__tests__/agents/contracts/ContractCompiler.spec.ts`

**Step 1: Write the failing contract tests**

Create `src/__tests__/agents/contracts/postConnect.contract.spec.ts` with cases like:

```ts
import { describe, expect, it } from 'vitest';
import { buildPostConnectContract } from '../../../agents/contracts/postConnect.contract.js';

describe('buildPostConnectContract', () => {
  it('returns an empty string when there is no post-connect context', () => {
    expect(buildPostConnectContract({ context: null })).toBe('');
  });

  it('renders only deterministic post-connect fields', () => {
    const contract = buildPostConnectContract({
      context: {
        connectionKind: 'new_user',
        pendingIntent: 'quero pagamento online com pdv',
        feature: 'online_payment',
        guidanceKey: 'payments_and_pos',
        accessUrl: 'https://app.kyte.com/acessar',
        downloadUrl: 'https://example.com/download-kyte',
      },
    });

    expect(contract).toContain('POST_CONNECT_CONTRACT');
    expect(contract).toContain('connection_kind=new_user');
    expect(contract).toContain('feature=online_payment');
    expect(contract).toContain('guidance_key=payments_and_pos');
    expect(contract).toContain('has_pending_intent=true');
    expect(contract).toContain('has_access_url=true');
    expect(contract).toContain('has_download_url=true');
    expect(contract).not.toContain('quero pagamento online com pdv');
  });
});
```

Update `src/__tests__/agents/contracts/ContractCompiler.spec.ts` so the compiled contract includes a `POST_CONNECT` section when provided.

**Step 2: Run tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/postConnect.contract.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
```

Expected: FAIL because the contract fragment and compiler section do not exist yet.

**Step 3: Write the minimal implementation**

Create `src/agents/contracts/postConnect.contract.ts`:

```ts
export interface PostConnectContractContext {
  connectionKind: 'new_user' | 'existing_user' | 'login_completed';
  pendingIntent?: string | null;
  feature?: string | null;
  guidanceKey?: string | null;
  accessUrl?: string | null;
  downloadUrl?: string | null;
}

export function buildPostConnectContract(input: { context: PostConnectContractContext | null }): string {
  if (!input.context) return '';

  return [
    'POST_CONNECT_CONTRACT',
    `connection_kind=${input.context.connectionKind}`,
    `feature=${input.context.feature ?? 'none'}`,
    `guidance_key=${input.context.guidanceKey ?? 'none'}`,
    `has_pending_intent=${Boolean(input.context.pendingIntent)}`,
    `has_access_url=${Boolean(input.context.accessUrl)}`,
    `has_download_url=${Boolean(input.context.downloadUrl)}`,
  ].join('\n');
}
```

Update `src/agents/contracts/ContractCompiler.ts`:
- add `postConnect?: string | null` to `ContractCompilerInput`
- add `postConnect` to `CompiledContract['sections']`
- insert a `POST_CONNECT` section in `compileSections(...)`

Do not include raw `pendingIntent` text in the contract.

**Step 4: Run tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/postConnect.contract.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/agents/contracts/postConnect.contract.ts src/agents/contracts/ContractCompiler.ts src/__tests__/agents/contracts/postConnect.contract.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
git commit -m "feat: add post-connect contract fragment"
```

### Task 2: Add env-backed download URL and post-connect runtime inputs

**Files:**
- Modify: `src/shared/config/config.ts`
- Test: `src/shared/config/__tests__/config.kyteAuth.test.ts`

**Step 1: Write the failing config tests**

Add to `src/shared/config/__tests__/config.kyteAuth.test.ts`:

```ts
it('preserves an empty download URL safely when env var is absent', async () => {
  delete process.env.KYTE_DOWNLOAD_URL;
  vi.resetModules();
  const { config } = await import('../config.js');
  expect(config.kyteAuth.downloadUrl).toBe('');
});

it('reads KYTE_DOWNLOAD_URL from env', async () => {
  process.env.KYTE_DOWNLOAD_URL = 'https://example.com/download-kyte';
  vi.resetModules();
  const { config } = await import('../config.js');
  expect(config.kyteAuth.downloadUrl).toBe('https://example.com/download-kyte');
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm test -- src/shared/config/__tests__/config.kyteAuth.test.ts
```

Expected: FAIL because `downloadUrl` does not exist yet.

**Step 3: Write the minimal config change**

Extend `kyteAuth` in `src/shared/config/config.ts`:

```ts
kyteAuth: {
  apiUrl: normalizeKyteAuthApiUrl(parsed.KYTE_AUTH_API_URL),
  serverKey: (parsed.KYTE_SERVER_KEY || '').trim(),
  adminEmail: (parsed.KYTE_ADMIN_EMAIL || 'kai@kyte.com').trim(),
  whatsappNumber: (parsed.KAI_WHATSAPP_NUMBER || '19894445983').trim(),
  accessUrl: (parsed.KYTE_ACCESS_URL || '').trim(),
  downloadUrl: (parsed.KYTE_DOWNLOAD_URL || '').trim(),
},
```

Do not change any auth behavior.

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm test -- src/shared/config/__tests__/config.kyteAuth.test.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/shared/config/config.ts src/shared/config/__tests__/config.kyteAuth.test.ts
git commit -m "feat: add kyte download url config"
```

### Task 3: Refactor PortfolioAgent to derive structured post-connect context

**Files:**
- Modify: `src/agents/PortfolioAgent.ts`
- Test: `src/__tests__/PortfolioAgent.spec.ts`

**Step 1: Write the failing orchestration tests**

Add tests in `src/__tests__/PortfolioAgent.spec.ts` for a structured post-connect path:

```ts
it('builds deterministic post-connect guidance from connection result plus cached pending intent', async () => {
  config.kyteAuth.accessUrl = 'https://app.kyte.com/acessar';
  config.kyteAuth.downloadUrl = 'https://example.com/download-kyte';

  // mock pendingUserIntent: "quero um sistema de pagamento online com pdv"
  // mock connect_kyte_account => { connected: true, connection_kind: 'new_user' }

  expect(response).toContain('pagamento');
  expect(response).toContain('PDV');
  expect(response).toContain('https://example.com/download-kyte');
  expect(response).not.toContain('Depois, me diga o que voce quer consultar por aqui');
});

it('keeps login-link override behavior ahead of post-connect fallback logic', async () => {
  expect(response).toBe(`Abra este link para finalizar a conexão: ${exactLink}`);
});
```

Also add a contract-oriented test asserting that the system input now contains `POST_CONNECT_CONTRACT` when appropriate.

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts
```

Expected: FAIL because `PortfolioAgent` still passes only raw `pendingIntent`/`accessUrl` into hardcoded string helpers.

**Step 3: Write the minimal implementation**

In `src/agents/PortfolioAgent.ts`:

1. Add a small internal type:

```ts
interface PostConnectContext {
  connectionKind: 'new_user' | 'existing_user' | 'login_completed';
  pendingIntent?: string | null;
  feature?: string | null;
  guidanceKey?: string | null;
  accessUrl?: string;
  downloadUrl?: string;
}
```

2. Add a resolver, for example:

```ts
private resolvePostConnectContext(input: {
  connectionKind: 'new_user' | 'existing_user' | 'login_completed';
  pendingIntent?: string | null;
}): PostConnectContext
```

It should:
- pull `accessUrl` and `downloadUrl` from `config.kyteAuth`
- derive a small deterministic `guidanceKey` from `pendingIntent`
- derive a rollout `feature` only when high-confidence regex matches exist

3. Update the contract-building path so `buildContractSystemItem(...)` includes:

```ts
postConnect: buildPostConnectContract({ context: resolvedPostConnectContext }),
```

4. Replace:

```ts
private buildKyteNewUserReply(accessUrl?: string): string
private buildKyteConnectedReply(connectionKind: ..., pendingIntent?: string | null): string
```

with deterministic helpers that consume `PostConnectContext`.

Do not remove replay behavior. Do not expose raw `pendingIntent` in contracts.

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/agents/PortfolioAgent.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "refactor: structure kyte post-connect context"
```

### Task 4: Narrow tool exposure on gated turns at the orchestration layer

**Files:**
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/tools/portfolio/index.ts` or the relevant portfolio tool definitions if needed
- Test: `src/__tests__/PortfolioAgent.spec.ts`
- Test: `src/__tests__/tools/portfolio-tools.spec.ts`

**Step 1: Write the failing tool-policy tests**

Add tests showing that when the turn is a Kyte gated action with `reason=no_account`, the active tool surface is narrowed to the minimal set needed for that branch.

Examples:

```ts
it('narrows visible tools for no-account gated turns', async () => {
  // assert the tool contract contains connect_kyte_account
  // assert it does not contain unrelated transfer tools or suggest_kyte for this branch
});

it('keeps the full tool surface for non-gated general business turns', async () => {
  // assert normal tool contract still includes general-purpose tools
});
```

**Step 2: Run tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/tools/portfolio-tools.spec.ts
```

Expected: FAIL because the gated branch still exposes the standard portfolio tool set.

**Step 3: Write the minimal orchestration change**

Prefer runtime narrowing over prompt-only instructions.

Implementation options, in this order:
1. If the current tool wrappers already support `isEnabled(runContext, agent)`, add a small turn policy to the run context and use it to disable unrelated tools on the gated branch.
2. If not, add a small filtered portfolio agent variant for Kyte-gated turns with only the minimal safe tools.

The minimal no-account gated branch should expose only what is needed for:
- `connect_kyte_account`
- `get_kyte_upgrade_link` when applicable
- essential read/context tools already required by the branch

Do not widen the tool surface for this pass.

**Step 4: Run tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/tools/portfolio-tools.spec.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/agents/PortfolioAgent.ts src/tools/portfolio/index.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/tools/portfolio-tools.spec.ts
git commit -m "refactor: narrow tools for kyte gated turns"
```

### Task 5: Thin the prompt and soul persona instead of encoding policy in prose

**Files:**
- Modify: `src/agents/prompts/portfolio.ts`
- Modify: `src/agents/prompts/kyte_support.ts`
- Modify: `src/agents/PortfolioAgent.ts`
- Test: `src/__tests__/PortfolioAgent.spec.ts`

**Step 1: Write the failing prompt/persona tests**

Update `src/__tests__/PortfolioAgent.spec.ts` so it expects:

```ts
expect(instructions).toContain('You are Kai (she/her), a smart assistant for small business owners.');
expect(instructions).not.toContain('Smart Assistant at Kyte');
expect(instructions).toContain('ask for email only when account access is required to proceed now');
expect(instructions).not.toContain('first give one short, positive sentence explaining that Kyte can do the requested feature');
```

Also update the compiled `SOUL` contract assertions so the persona no longer defines Kai primarily as a Kyte sales/support identity.

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts
```

Expected: FAIL on old prompt/persona wording.

**Step 3: Write the minimal prompt and soul changes**

In `src/agents/prompts/portfolio.ts`:
- keep the gate rules concise
- make them consultative instead of promotional
- remove unnecessary prose that duplicates deterministic orchestration

In `src/agents/prompts/kyte_support.ts`:
- keep read-only/write-prohibition rules
- do not add mandatory docs lookup for this flow

In `src/agents/PortfolioAgent.ts` `buildContractSystemItem(...)`, replace:

```ts
persona: 'Kai — Smart Assistant at Kyte (she/her)...'
```

with a business-assistant-first persona that still acknowledges Kyte as the underlying product context when relevant, not as Kai’s entire identity.

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/agents/prompts/portfolio.ts src/agents/prompts/kyte_support.ts src/agents/PortfolioAgent.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "refactor: make kai prompts business first"
```

### Task 6: Add deterministic post-connect guidance templates for rollout features

**Files:**
- Modify: `src/agents/PortfolioAgent.ts`
- Test: `src/__tests__/PortfolioAgent.spec.ts`

**Step 1: Write the failing reply-policy tests**

Add tests covering:

```ts
it('gives concrete next steps for online payment and pdv requests after connection', async () => {
  expect(response).toMatch(/pagamento online/i);
  expect(response).toMatch(/PDV|ponto de venda/i);
  expect(response).toMatch(/cadastro|configura/i);
});

it('falls back to neutral setup guidance when no feature template matches', async () => {
  expect(response).toContain('concluir a configuracao');
  expect(response).not.toContain('Depois, me diga o que voce quer consultar por aqui');
});
```

Keep current guardrails:

```ts
expect(response).not.toMatch(/ativ(ei|ar)|ativo|configurei|liberei/i);
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts
```

Expected: FAIL because there is no structured feature-aware post-connect reply policy yet.

**Step 3: Write the minimal implementation**

In `src/agents/PortfolioAgent.ts`, add a small deterministic map keyed by `guidanceKey`, for example:

```ts
const POST_CONNECT_GUIDANCE: Record<string, string> = {
  payments_and_pos: 'Abra a Kyte, conclua o cadastro inicial e siga para as configuracoes de pagamento e PDV dentro do app.',
  inventory_control: 'Abra a Kyte, conclua o cadastro inicial e siga para as configuracoes de estoque dentro do app.',
};
```

Resolve this through `PostConnectContext.guidanceKey`, not by scattering ad-hoc string checks across multiple reply helpers.

**Step 4: Run targeted tests**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/agents/PortfolioAgent.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "feat: add deterministic kyte post-connect guidance"
```

### Task 7: Add product-behavior regression coverage and trace diagnostics

**Files:**
- Modify: `src/__tests__/PortfolioAgent.spec.ts`
- Optional Modify: `src/agents/utils/devTerminal.ts`
- Optional Test: `src/__tests__/agents/utils/devTerminal.spec.ts`
- Modify: `docs/architecture/kyte-feature-gating-v1.md`

**Step 1: Write the failing regression cases**

Add explicit regression tests for the product failures we just observed:

```ts
it('does not jump straight into a Kyte-first sales ask for a gated business request', async () => {
  // assert first-turn wording is neutral and consultative
});

it('does not lose the original blocked goal after connect', async () => {
  // assert the post-connect reply continues the pending intent
});

it('does not reset the conversation after a successful connect', async () => {
  expect(response).not.toContain('Depois, me diga o que voce quer consultar por aqui');
});
```

If `devTerminal` diagnostics are useful, add one targeted spec ensuring the diagnostics summarize post-connect policy inputs without leaking secrets.

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/utils/devTerminal.spec.ts
```

Expected: FAIL until the new behavior is covered.

**Step 3: Write the minimal instrumentation/docs change**

1. Keep the existing `[KYTE_TRACE]` diagnostics.
2. Add a concise post-connect diagnostic payload only if it helps debug:
   - `connectionKind`
   - `guidanceKey`
   - `hasPendingIntent`
   - `hasAccessUrl`
   - `hasDownloadUrl`
3. Update `docs/architecture/kyte-feature-gating-v1.md` with a short section clarifying:
   - Kai is business-assistant-first
   - Stage 1 uses deterministic post-connect contracts and runtime reply policy
   - gated turns should narrow tool exposure
   - blocked intent continuity is preserved through connection without asking the user to restate it

**Step 4: Run targeted tests**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/utils/devTerminal.spec.ts
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/__tests__/PortfolioAgent.spec.ts src/agents/utils/devTerminal.ts src/__tests__/agents/utils/devTerminal.spec.ts docs/architecture/kyte-feature-gating-v1.md
git commit -m "test: add kyte onboarding behavior regressions"
```

### Task 8: Final verification sweep

**Files:**
- Verify only

**Step 1: Run the focused suite**

```bash
pnpm test -- src/__tests__/agents/contracts/postConnect.contract.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/shared/config/__tests__/config.kyteAuth.test.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected: PASS.

**Step 2: Run adjacent guardrail tests**

```bash
pnpm test -- src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts src/__tests__/tools/shared/getKyteUpgradeLink.tool.spec.ts src/__tests__/tools/portfolio-tools.spec.ts src/__tests__/agents/utils/devTerminal.spec.ts
```

Expected: PASS.

**Step 3: Run type-check**

```bash
pnpm run type-check
```

Expected: PASS.

**Step 4: Commit verification-safe final state**

```bash
git status --short
git add src/agents/contracts/postConnect.contract.ts src/agents/contracts/ContractCompiler.ts src/agents/PortfolioAgent.ts src/agents/prompts/portfolio.ts src/agents/prompts/kyte_support.ts src/shared/config/config.ts src/shared/config/__tests__/config.kyteAuth.test.ts src/__tests__/agents/contracts/postConnect.contract.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/tools/portfolio-tools.spec.ts src/agents/utils/devTerminal.ts src/__tests__/agents/utils/devTerminal.spec.ts docs/architecture/kyte-feature-gating-v1.md
git commit -m "feat: make kai kyte onboarding contract driven"
```

Only do this final commit if prior task commits are being intentionally squashed or have not yet been created.

## Notes For Execution

- Do not widen the scope into Stage 2 skills, docs-search orchestration, or `KyteSupportAgent` migration.
- Do not remove the exact login-link override behavior.
- Do not break the runtime-only `pendingUserIntent:<wid>` replay contract.
- Keep `POST_CONNECT_CONTRACT` deterministic and small; do not serialize raw user prose into it.
- Prefer orchestration-level tool narrowing over prompt-only guidance.
- Keep replies read-only: Kai can connect access, provide links, explain steps, and guide the next action, but cannot claim activation/configuration inside Kyte.
- Keep the implementation deterministic enough to test without live API calls.

Plan complete and saved to `docs/plans/2026-03-20-kai-system-agnostic-kyte-onboarding.md`. Two execution options:

**1. Subagent-Driven (this session)** - I dispatch fresh subagent per task, review between tasks, fast iteration

**2. Parallel Session (separate)** - Open new session with executing-plans, batch execution with checkpoints

**Which approach?**
