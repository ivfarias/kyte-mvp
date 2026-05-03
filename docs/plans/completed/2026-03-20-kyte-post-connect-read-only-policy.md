# Kyte Post-Connect Read-Only Policy Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Fix Kyte post-connection behavior so new-user success responses give the correct access/onboarding next step, and Kai never claims to activate or write anything inside Kyte.

**Architecture:** This repo does not use literal `agents.md`, `soul.md`, `memory.md`, or `tools.md` files. The equivalent runtime layers are: compiled contracts in `src/agents/contracts/*`, Langfuse-backed prompt fallbacks in `src/agents/prompts/*`, tool contracts in `src/tools/shared/*`, and final-response policy in `src/agents/PortfolioAgent.ts`. The implementation must update all relevant layers so the read-only Kyte policy is enforced by runtime behavior, not only by prompt wording.

**Tech Stack:** TypeScript, Vitest, Zod, OpenAI Agents SDK, Langfuse prompt management, existing `PortfolioAgent` contract runtime.

---

## Codebase Findings

- `PortfolioAgent` compiles a runtime contract from `agents`, `soul`, `tools`, `kyteGate`, `method`, `memory`, `ltm`, `profile`, and `history` in [src/agents/PortfolioAgent.ts](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/src/agents/PortfolioAgent.ts).
- The “persona / guardrails” equivalent of `soul.md` is [src/agents/contracts/soul.contract.ts](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/src/agents/contracts/soul.contract.ts).
- The “tools.md” equivalent is the runtime tool descriptor contract in [src/agents/contracts/tools.contract.ts](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/src/agents/contracts/tools.contract.ts), fed by actual tool registration from [src/tools/portfolio/index.ts](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/src/tools/portfolio/index.ts).
- Prompt behavior still matters because `portfolioInstructions()` and `kyteSupportInstructions()` use Langfuse prompts with local fallback text in [src/agents/prompts/portfolio.ts](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/src/agents/prompts/portfolio.ts) and [src/agents/prompts/kyte_support.ts](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/src/agents/prompts/kyte_support.ts).
- Current post-connect behavior is under-specified because `connect_kyte_account` returns only `{ connected: true, subscription }`, so `PortfolioAgent` cannot distinguish:
  - new-user creation
  - existing-account merge
  - login-link completion
- Because of that missing signal, the model currently improvises the next step after successful connection.
- Current tool descriptions do not explicitly state “read-only / no remote write”.
- The final user-facing link reply for `send_login_link` is already handled at runtime in [src/agents/PortfolioAgent.ts](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/src/agents/PortfolioAgent.ts), which is the correct place to keep deterministic formatting for high-risk post-tool messaging.
- There is already a config namespace pattern in [src/shared/config/config.ts](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/src/shared/config/config.ts). The future “access Kyte” URL should be configuration-backed, not hardcoded into prompt text.

## Non-Negotiable Requirements

- Kai must never imply that it can write, activate, configure, enable, or change data inside Kyte.
- Kai may connect an account, generate a login link, generate an upgrade link, explain steps, and later read Kyte state.
- New-user connection success must have its own deterministic response path.
- Existing-user connection success must have its own deterministic response path.
- The access URL used for new-user guidance must come from config, not hardcoded prompt copy.
- Because the final access URL is not available yet, implementation must support a missing URL safely:
  - with URL configured: include the link and teach the user what to do
  - without URL configured: give the same guidance text without inventing a link
- Langfuse prompt sync must be included if prompt text changes.

---

### Task 1: Add failing tests for post-connect outcome classification

**Files:**
- Modify: `src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`
- Test: `src/infrastructure/external/clients/auth/__tests__/subscriptionMapper.test.ts`

**Step 1: Write the failing tool tests for explicit connection outcome**

Add tests to `src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts` covering:
- new user creation returns a structured result that identifies the outcome as `new_user`
- existing-account merge returns a structured result that identifies the outcome as `existing_user`
- pending-login completion returns a structured result that identifies the outcome as `login_completed`

Use expectations shaped like:

```ts
expect(result).toMatchObject({
  connected: true,
  connection_kind: 'new_user',
});
```

and

```ts
expect(result).toMatchObject({
  connected: true,
  connection_kind: 'existing_user',
});
```

**Step 2: Write the failing agent tests for deterministic post-connect messaging**

Add tests to `src/__tests__/PortfolioAgent.spec.ts` covering:
- when `connect_kyte_account` returns `connected + connection_kind=new_user`, Kai must not say “ativar”, “ativo”, “configurei”, “liberei”, or imply remote write
- when `connect_kyte_account` returns `connected + connection_kind=new_user`, Kai must provide onboarding/access guidance rather than asking to check plan or activate feature
- when `connect_kyte_account` returns `connected + connection_kind=existing_user`, Kai must still avoid write promises and must frame the next step as guidance / verification / reading
- when `connect_kyte_account` returns `send_login_link`, existing exact-link override behavior must still win

Suggested assertion style:

```ts
expect(response).not.toMatch(/ativ(ei|ar)|configurei|liberei/i);
expect(response).toContain('acessar');
expect(response).toContain('Kyte');
```

**Step 3: Run tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- FAIL because `connect_kyte_account` does not yet return `connection_kind`
- FAIL because `PortfolioAgent` still allows model-authored post-connect copy

**Step 4: Commit the failing tests**

```bash
git add src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "test: cover kyte post-connect outcome handling"
```

---

### Task 2: Add explicit tool-level connection outcome contract

**Files:**
- Modify: `src/tools/shared/connectKyteAccount.tool.ts`
- Modify: `src/tools/shared/getKyteUpgradeLink.tool.ts`
- Modify: `src/infrastructure/external/clients/auth/subscriptionMapper.ts`
- Test: `src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts`

**Step 1: Define explicit result shapes in `connectKyteAccount.tool.ts`**

Refactor the tool result shape so successful outcomes are explicit:

```ts
type ConnectKyteAccountResult =
  | {
      connected: true;
      connection_kind: 'new_user' | 'existing_user' | 'login_completed';
      subscription: ProfileSubscriptionPayload;
    }
  | { action: 'send_login_link'; link: string; retry?: true }
  | { error: 'email_required' | 'auth_in_progress' | 'service_unavailable'; message: string };
```

Rules:
- Scenario A (new user creation) returns `connection_kind: 'new_user'`
- Scenario B (existing merged account) returns `connection_kind: 'existing_user'`
- Scenario C continuation (`pendingKyteLogin`) returns `connection_kind: 'login_completed'`
- Duplicate-on-create recovery that falls back to login link remains `send_login_link`

**Step 2: Tighten tool descriptions to reflect read-only scope**

Update descriptions so they never imply write operations:
- `connect_kyte_account`: “connect/create access” only
- `get_kyte_upgrade_link`: “generate subscription deeplink” only

Do not describe these tools as activating or configuring Kyte features.

**Step 3: Run focused tests**

Run:

```bash
pnpm test -- src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts
```

Expected:
- PASS

**Step 4: Commit**

```bash
git add src/tools/shared/connectKyteAccount.tool.ts src/tools/shared/getKyteUpgradeLink.tool.ts src/infrastructure/external/clients/auth/subscriptionMapper.ts src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts
git commit -m "feat: add explicit kyte connection outcomes"
```

---

### Task 3: Add config-backed access URL for new-user guidance

**Files:**
- Modify: `src/shared/config/config.ts`
- Modify: `src/shared/config/__tests__/config.kyteAuth.test.ts`
- Optional env doc touch: `.env.example` or repo env docs if present

**Step 1: Add the new config field**

Add a dedicated config field for the Kyte access URL. Prefer keeping it close to other Kyte-specific config:

```ts
kyteAuth: {
  apiUrl: ...,
  serverKey: ...,
  adminEmail: ...,
  whatsappNumber: ...,
  accessUrl: (parsed.KYTE_ACCESS_URL || '').trim(),
}
```

Do not hardcode the product URL in prompt text.

**Step 2: Add config tests**

Add tests for:
- env value is exposed when present
- empty string is preserved safely when missing

**Step 3: Run tests**

Run:

```bash
pnpm test -- src/shared/config/__tests__/config.kyteAuth.test.ts
```

Expected:
- PASS

**Step 4: Commit**

```bash
git add src/shared/config/config.ts src/shared/config/__tests__/config.kyteAuth.test.ts
git commit -m "feat: add kyte access url config"
```

---

### Task 4: Move post-connect success messaging into deterministic runtime policy

**Files:**
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`

**Step 1: Write the failing runtime tests first**

In `src/__tests__/PortfolioAgent.spec.ts`, add explicit cases for:
- `connected + connection_kind=new_user` with configured access URL
- `connected + connection_kind=new_user` without configured access URL
- `connected + connection_kind=existing_user`
- `connected + connection_kind=login_completed`

Expected behaviors:
- `new_user`:
  - direct deterministic message, not model-authored
  - includes access link only when config exists
  - explains user should access the app/site and complete setup there
  - may mention trial, but only if the tool payload or product policy explicitly supports it
  - must not mention plan-checking unless that is the actual next read-only step
- `existing_user` / `login_completed`:
  - deterministic, read-only-safe phrasing
  - if there is cached blocked intent, replay remains in control
  - if there is no replay, guide the user to what Kai can do next without promising activation

**Step 2: Implement a dedicated post-connect formatter in `PortfolioAgent.ts`**

Add a helper parallel to `resolveKyteLoginLinkReply`, for example:

```ts
private resolveKytePostConnectReply(items: AgentInputItem[], context: { accessUrl?: string; pendingIntent?: string | null }): string | null
```

Rules:
- detect `connected: true` tool results
- branch on `connection_kind`
- build the final user-visible message in code, not by trusting model paraphrase
- keep `send_login_link` exact-link behavior unchanged

Priority order:
1. exact login-link reply
2. exact post-connect reply
3. model-authored `finalText`

**Step 3: Preserve replay behavior**

Do not break the existing `kyte_connected` continuation flow.
If replay is about to happen, the replayed intent should still win over generic post-connect copy.

**Step 4: Run focused tests**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/PortfolioAgent.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "feat: make kyte post-connect replies deterministic"
```

---

### Task 5: Encode the read-only Kyte policy in contract and prompt layers

**Files:**
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/agents/prompts/portfolio.ts`
- Modify: `src/agents/prompts/kyte_support.ts`
- Test: `src/__tests__/PortfolioAgent.spec.ts`
- Optional: `src/__tests__/agents/contracts/ContractCompiler.spec.ts`

**Step 1: Add soul guardrails in `PortfolioAgent.ts`**

Extend the `buildSoulContract()` input in `PortfolioAgent.buildContractSystemItem()` with explicit Kyte read-only rules, for example:

```ts
'Never claim that Kai can activate, configure, enable, or write data inside Kyte.',
'Kai may connect access, generate links, explain steps, and read account information when available.',
'When Kyte requires in-product action, tell the user what to do inside Kyte instead of implying the action was performed remotely.',
```

This is the real `soul.md` equivalent in this codebase.

**Step 2: Add prompt fallback rules**

Update `src/agents/prompts/portfolio.ts` and `src/agents/prompts/kyte_support.ts` so fallback prompt rules say:
- never promise remote activation/configuration/write in Kyte
- for new-user success, guide user to access Kyte and continue inside the product
- do not say “I activated”, “I enabled”, “I configured”, or equivalent

Keep wording simple and local-fallback safe, because Langfuse may override the prompt body.

**Step 3: Add prompt assertions**

Extend prompt assertions in `src/__tests__/PortfolioAgent.spec.ts` to check that instructions contain these rules.

Suggested assertions:

```ts
expect(instructions).toContain('never claim that Kai can activate, configure, enable, or write data inside Kyte');
expect(instructions).toContain('guide the user to access Kyte and complete the next step there');
```

**Step 4: Run tests**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/PortfolioAgent.ts src/agents/prompts/portfolio.ts src/agents/prompts/kyte_support.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
git commit -m "feat: encode kyte read-only policy in contracts"
```

---

### Task 6: Sync prompt changes to Langfuse and verify full flow

**Files:**
- Modify if needed: any prompt sync source files already touched above
- Verify: manual dev-terminal flow

**Step 1: Sync prompts**

Run:

```bash
pnpm run langfuse:sync-prompts
```

Expected:
- prompt sync succeeds

**Step 2: Run automated verification**

Run:

```bash
pnpm test -- src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts src/infrastructure/external/clients/auth/__tests__/subscriptionMapper.test.ts src/shared/config/__tests__/config.kyteAuth.test.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/tools/portfolio-tools.spec.ts
pnpm run type-check
pnpm run build
```

Expected:
- all PASS

**Step 3: Manual verification in dev terminal**

Run:

```bash
pnpm run dev:terminal:trace
```

Test matrix:
- New user path:
  - user asks for online payments + POS
  - Kai explains value and asks for email
  - user provides fresh email
  - Kai confirms connection and gives access/onboarding guidance
  - Kai does not claim to activate anything remotely
- Existing user path:
  - same entry
  - Kai connects existing account or returns login link
  - reply remains read-only-safe
- Login-link path:
  - exact link still preserved
  - `_r=...kyte_connected` remains intact

**Step 4: Commit**

```bash
git add src/agents/PortfolioAgent.ts src/agents/prompts/portfolio.ts src/agents/prompts/kyte_support.ts src/tools/shared/connectKyteAccount.tool.ts src/tools/shared/getKyteUpgradeLink.tool.ts src/shared/config/config.ts src/shared/config/__tests__/config.kyteAuth.test.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts src/infrastructure/external/clients/auth/__tests__/subscriptionMapper.test.ts docs/plans/2026-03-20-kyte-post-connect-read-only-policy.md
git commit -m "feat: harden kyte post-connect read-only behavior"
```

---

## Notes For Execution

- Do not delete the Stage 1 replay behavior. It is already implemented and working.
- Do not rely on prompt wording alone for post-connect success copy. `send_login_link` proved that deterministic runtime formatting is the safer pattern for high-risk messages.
- Do not hardcode the future access URL into prompt text.
- Do not assume new users should always be pushed into plan-checking. That is exactly the behavior being corrected.
- If product later confirms specific trial wording (`grow` / `prime`), add it only after verifying the source of truth for that offer. Do not invent it from prompt copy alone.

