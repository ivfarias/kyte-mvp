# Kyte Auth Lock And Runtime Alignment Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Add a real cache-backed auth lock primitive, migrate `connect_kyte_account` to use it through a reusable Kyte account-connection service, and tighten the Stage 1 runtime boundaries so the implementation transitions cleanly into the Stage 2 built-in-skills architecture.

**Architecture:** Keep Stage 1 business behavior unchanged: `KYTE_GATE`, replay continuity, and the current tool contract stay intact. The change is below that layer: introduce a reusable runtime lock API in the cache contract, move Kyte auth orchestration into a dedicated service, and make the tool a thin adapter over that service. This preserves the current contract-driven orchestrator shape while moving mutable state and concurrency control into runtime primitives that fit the future OpenClaw-style “one orchestrator + deterministic contracts + reusable skills/services” direction.

**Tech Stack:** TypeScript, Vitest, Zod, OpenAI Agents SDK, current contract runtime, in-memory `CacheService`, Kyte auth/profile clients.

---

### Task 1: Add A Real Lock Primitive To The Cache Contract

**Files:**
- Modify: `src/infrastructure/persistence/services/CacheService.ts`
- Modify: `src/shared/types/AppRunContext.ts`
- Create: `src/__tests__/infrastructure/persistence/services/CacheService.lock.spec.ts`
- Modify: `src/__tests__/shared/utils/AppRunContext.test.ts`

**Step 1: Write the failing lock tests**

Create `src/__tests__/infrastructure/persistence/services/CacheService.lock.spec.ts` with coverage for:
- acquiring a new lock returns a non-empty token
- acquiring the same lock twice before release returns `null` on the second call
- releasing with the wrong token does not unlock it
- releasing with the correct token unlocks it
- TTL expiry unlocks the key automatically

Use tests shaped like:

```ts
import { describe, expect, it, vi } from 'vitest';
import { CacheService } from '../../../../infrastructure/persistence/services/CacheService.js';

describe('CacheService lock primitives', () => {
  it('returns null when the same lock is already held', () => {
    const cache = new CacheService();

    const first = cache.acquireLock('kyteAuthLock:5511999999999', 1000);
    const second = cache.acquireLock('kyteAuthLock:5511999999999', 1000);

    expect(first).toEqual(expect.any(String));
    expect(second).toBeNull();
  });
});
```

Add an `AppRunContext` schema test proving the cache contract accepts the new lock methods:

```ts
const result = AppRunContextSchema.safeParse({
  userId: '5511999999999',
  cache: {
    get: () => undefined,
    set: () => undefined,
    acquireLock: () => 'token-1',
    releaseLock: () => undefined,
  },
});

expect(result.success).toBe(true);
```

**Step 2: Run tests to verify they fail**

Run:
```bash
pnpm test -- src/__tests__/infrastructure/persistence/services/CacheService.lock.spec.ts src/__tests__/shared/utils/AppRunContext.test.ts
```

Expected:
- FAIL because `CacheService` and `CacheServiceContext` do not yet expose `acquireLock` / `releaseLock`

**Step 3: Implement the minimal lock contract**

Modify `src/shared/types/AppRunContext.ts`:
- extend `CacheServiceContext` with:

```ts
acquireLock?(key: string, ttlMs: number): string | null;
releaseLock?(key: string, token: string): void;
```

Do not add a broad generic mutation API. Keep the contract explicit and small.

Modify `src/infrastructure/persistence/services/CacheService.ts`:
- add a private lock token map, for example:

```ts
private locks: Map<string, string> = new Map();
```

- implement:

```ts
acquireLock(key: string, ttlMs: number): string | null {
  if (this.locks.has(key)) return null;
  const token = `${key}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
  this.locks.set(key, token);
  this.scheduleExpiry(key, ttlMs);
  return token;
}

releaseLock(key: string, token: string): void {
  const current = this.locks.get(key);
  if (current !== token) return;
  this.clearTimer(key);
  this.locks.delete(key);
  this.cache.delete(key);
}
```

Implementation constraints:
- use the existing TTL timer machinery instead of adding a second expiry system
- make lock keys live in the same cache map so expiry cleanup remains centralized
- release must be token-checked so stale callers cannot unlock someone else’s lock

**Step 4: Run tests to verify they pass**

Run:
```bash
pnpm test -- src/__tests__/infrastructure/persistence/services/CacheService.lock.spec.ts src/__tests__/shared/utils/AppRunContext.test.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/infrastructure/persistence/services/CacheService.ts src/shared/types/AppRunContext.ts src/__tests__/infrastructure/persistence/services/CacheService.lock.spec.ts src/__tests__/shared/utils/AppRunContext.test.ts
git commit -m "feat: add cache lock primitive for kyte auth"
```

---

### Task 2: Extract Kyte Account Connection Runtime Into A Reusable Service

**Files:**
- Create: `src/agents/kyte/KyteAccountConnectionService.ts`
- Create: `src/__tests__/agents/kyte/KyteAccountConnectionService.spec.ts`
- Modify: `src/agents/kyte/index.ts`
- Modify: `src/infrastructure/external/clients/auth/subscriptionMapper.ts`

**Step 1: Write the failing service tests**

Create `src/__tests__/agents/kyte/KyteAccountConnectionService.spec.ts` covering:
- new-user creation returns `{ connected: true, connection_kind: 'new_user' }`
- existing merged account returns `{ connected: true, connection_kind: 'existing_user' }`
- pending login completion returns `{ connected: true, connection_kind: 'login_completed' }`
- duplicate-on-create fallback returns `{ action: 'send_login_link', link }`
- missing trusted email returns `{ error: 'email_required' }`
- lock already held returns `{ error: 'auth_in_progress' }`
- wrong lock token cannot release the held lock

Use a service API shaped like:

```ts
const service = new KyteAccountConnectionService({
  authClient: kyteAuthClient,
  profileClient: userProfileApiClient,
});

const result = await service.connect({
  wid: '5511999999999',
  email: 'owner@example.com',
  latestUserMessage: 'owner@example.com',
  cache,
});
```

**Step 2: Run tests to verify they fail**

Run:
```bash
pnpm test -- src/__tests__/agents/kyte/KyteAccountConnectionService.spec.ts
```

Expected:
- FAIL because the service does not exist

**Step 3: Implement the service with runtime-only responsibilities**

Create `src/agents/kyte/KyteAccountConnectionService.ts` with:
- exported result types reused by the tool:

```ts
export type ConnectionKind = 'new_user' | 'existing_user' | 'login_completed';

export type ConnectKyteAccountResult =
  | { connected: true; connection_kind: ConnectionKind; subscription: ProfileSubscriptionPayload }
  | { action: 'send_login_link'; link: string; retry?: true }
  | { error: 'email_required' | 'auth_in_progress' | 'service_unavailable'; message: string };
```

- a `connect()` method whose input is runtime-oriented:

```ts
export interface ConnectKyteAccountInput {
  wid: string;
  email: string | null;
  latestUserMessage?: string;
  cache?: CacheServiceContext;
}
```

Move the following logic out of the tool and into the service:
- trusted email resolution
- pending login handling
- login-link generation
- duplicate-on-create fallback
- profile merge/update
- cache invalidation
- lock acquire/release

Important design rules:
- the service owns concurrency control and cache semantics
- the service must use `cache.acquireLock()` / `cache.releaseLock()`
- the service must not know about OpenAI tool envelopes or `RunContext`
- the tool remains responsible only for adapting tool input to service input

While moving the logic, preserve the current Stage 1 behavior:
- keep `pendingKyteLogin:<wid>` continuity
- keep connection outcome values
- keep exact login link generation
- keep profile cache invalidation

Also extract any remaining profile-subscription shaping into `subscriptionMapper.ts` only if needed to keep the service lean. Do not create a second mapper.

**Step 4: Run tests to verify they pass**

Run:
```bash
pnpm test -- src/__tests__/agents/kyte/KyteAccountConnectionService.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/kyte/KyteAccountConnectionService.ts src/agents/kyte/index.ts src/__tests__/agents/kyte/KyteAccountConnectionService.spec.ts src/infrastructure/external/clients/auth/subscriptionMapper.ts
git commit -m "feat: extract kyte account connection service"
```

---

### Task 3: Migrate `connect_kyte_account` To The Service And Real Lock

**Files:**
- Modify: `src/tools/shared/connectKyteAccount.tool.ts`
- Modify: `src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`

**Step 1: Write the failing tool regression tests first**

Extend `src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts` so it proves the tool is now a thin adapter over the service contract:
- when `cache.acquireLock()` returns `null`, tool returns `{ error: 'auth_in_progress' }`
- tool still returns the same `connection_kind` values
- tool still returns the same `send_login_link` payload shape
- tool does not perform duplicate `getUserByWid()` calls in the pending-login success path

For the duplicate fetch case, structure the mock assertion like:

```ts
expect(getUserByWidMock).toHaveBeenCalledTimes(1);
```

Update the `PortfolioAgent` replay test only if the refactor changes the exact mocked connect payload shape. Do not rewrite runtime behavior.

**Step 2: Run tests to verify they fail**

Run:
```bash
pnpm test -- src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- FAIL because the tool still owns the full auth flow directly

**Step 3: Write the minimal tool adapter**

Modify `src/tools/shared/connectKyteAccount.tool.ts`:
- import the new service and result types
- keep the existing strict parameter schema
- keep the same tool name and description semantics
- reduce `execute()` to:

```ts
const ctx = getToolCtx(runContext);
const wid = requireUserId(ctx);

return kyteAccountConnectionService.connect({
  wid,
  email,
  latestUserMessage: ctx.latestUserMessage,
  cache: ctx.cache,
});
```

Constraints:
- no business logic should remain in the tool beyond context extraction
- do not reintroduce `has` + `set` auth locking in the tool
- keep the tool result contract stable so `PortfolioAgent` deterministic reply handling keeps working

**Step 4: Run tests to verify they pass**

Run:
```bash
pnpm test -- src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/tools/shared/connectKyteAccount.tool.ts src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "refactor: migrate kyte connect tool to runtime service"
```

---

### Task 4: Tighten Stage 1 Runtime Boundaries For Stage 2 Compatibility

**Files:**
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/agents/contracts/kyteGate.contract.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`
- Modify: `src/__tests__/agents/contracts/kyteGate.contract.spec.ts`
- Modify: `docs/architecture/agent-contract-runtime.md`
- Modify: `docs/architecture/kyte-feature-gating-v1.md`

**Step 1: Write the failing boundary tests**

Add or extend tests proving:
- replay continuity depends on the runtime cache and the explicit `connect_kyte_account` tool result, not broad history scanning
- `KYTE_GATE_CONTRACT` only contains the gate facts the model needs
- runtime-only concurrency state is not serialized into the contract

If `pending_user_intent` is still required for Stage 1 prompt behavior, keep it. If the current tests show it is no longer necessary for model behavior, remove it from the contract and keep it cache-only.

Suggested assertion style:

```ts
expect(contract).not.toContain('kyteAuthLock');
expect(contract).not.toContain('pendingKyteLogin');
```

**Step 2: Run tests to verify they fail**

Run:
```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts/kyteGate.contract.spec.ts
```

Expected:
- FAIL if the contract still leaks runtime-only state or replay still relies on broad transcript inspection

**Step 3: Implement the minimal boundary cleanup**

Modify `src/agents/PortfolioAgent.ts` and `src/agents/contracts/kyteGate.contract.ts` so Stage 1 better fits the Stage 2 built-in-skills future:
- replay detection should rely on the current turn’s parsed `connect_kyte_account` result, not arbitrary history string scanning
- cache-only concerns must remain cache-only
- `KYTE_GATE` should remain a deterministic model-facing fact, not a transport for runtime mechanics

Do not redesign the gate. Keep:
- `feature`
- `allowed`
- `reason`
- `required_plan`
- `offered_plan`
- `intent_mode`

Only remove model-visible fields if tests prove they are not needed for current behavior.

Update the docs to say clearly:
- Stage 1 keeps deterministic gate facts in contracts
- Stage 1 keeps mutable continuity and concurrency state in runtime/cache
- Stage 2 should reuse those same runtime services when moving to built-in skills

**Step 4: Run tests to verify they pass**

Run:
```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts/kyteGate.contract.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/PortfolioAgent.ts src/agents/contracts/kyteGate.contract.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts/kyteGate.contract.spec.ts docs/architecture/agent-contract-runtime.md docs/architecture/kyte-feature-gating-v1.md
git commit -m "refactor: align stage-one kyte runtime boundaries"
```

---

### Task 5: Full Verification

**Files:**
- Verify only

**Step 1: Run the targeted auth/runtime test suite**

Run:
```bash
pnpm test -- src/__tests__/infrastructure/persistence/services/CacheService.lock.spec.ts src/__tests__/agents/kyte/KyteAccountConnectionService.spec.ts src/__tests__/tools/shared/connectKyteAccount.tool.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts/kyteGate.contract.spec.ts src/__tests__/shared/utils/AppRunContext.test.ts
```

Expected:
- PASS

**Step 2: Run the broader Stage 1 verification slice**

Run:
```bash
pnpm test -- src/__tests__/agents/kyte/KyteFeatureIntentResolver.spec.ts src/__tests__/agents/kyte/KyteOfferPlanResolver.spec.ts src/__tests__/agents/kyte/KyteGateResolver.spec.ts src/__tests__/tools/shared/getKyteUpgradeLink.tool.spec.ts src/__tests__/tools/portfolio-tools.spec.ts src/__tests__/shared/utils/text.spec.ts
```

Expected:
- PASS

**Step 3: Run type-check**

Run:
```bash
pnpm run type-check
```

Expected:
- exit `0`

**Step 4: Commit the final verification-only changes if needed**

If docs or tests changed in this task:

```bash
git add <changed-files>
git commit -m "test: verify kyte auth runtime alignment"
```

If no files changed, do not create a no-op commit.

---

## Assumptions

- Stage 1 business behavior must remain unchanged from the user’s perspective.
- The future architecture continues to use typed contract fragments as the equivalent of `agents/soul/tools/memory`.
- We are not implementing Stage 2 built-in skills in this plan.
- The lock primitive must work with today’s in-memory cache and be shaped so a future distributed cache can implement the same semantics.
- `connect_kyte_account` remains a tool, but it should become a thin adapter over reusable runtime logic.

## Notes For The Implementer

- Do not spend time cleaning up expertise-agent handoff duplication in this plan. That is temporary debt and Stage 2 is expected to remove it.
- Do not redesign `PortfolioAgent` around a new skill runtime here. This plan is strictly the runtime-infrastructure preparation that helps Stage 2 land cleanly.
- Prefer explicit, typed service boundaries over generic “utils”.
- Preserve the deterministic reply handling already added for post-connect outcomes.
- If the existing `pending_user_intent` contract field turns out to be necessary for current prompt behavior, keep it and document why. Do not remove it on style grounds alone.
