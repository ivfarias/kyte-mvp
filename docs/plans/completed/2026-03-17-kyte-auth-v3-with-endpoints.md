# Kyte Auth v3 + New Kai API Endpoints Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Implement Kyte account auth connection flow and expose three new Kai HTTP endpoints (`POST /kai/validate-phone`, `POST /kai`, `POST /create-conversation-session`) that share the same underlying auth/profile infrastructure.

**Supersedes:** `docs/plans/2026-03-12-kyte-auth-unified-final.md` (design rationale and API contracts still valid — read it before touching auth logic)

**Architecture:**
- `KyteAuthClient` is shared infrastructure used by both the internal `connectKyteAccount` tool and the external `/kai/validate-phone` HTTP endpoint.
- `KyteCapabilityService` reads plan from `profile.subscription` (resolved via auth API or WhatsApp webhook flow). Pure function — no I/O. Reuses `kyte-features.ts` for plan hierarchy and feature gates.
- `POST /kai` accepts `{ phone, question }`. Resolves the phone to a Kyte account via `KyteAuthClient`, builds `AppRunContext`, routes through `WhatsAppRouter.processMessage()`, and returns `{ response, agent, found }` as JSON.
- All routes are registered at their canonical paths — no shared prefix that would produce incorrect URLs.
- **APIM:** All three endpoints will be exposed via Azure API Management, similar to the Conversation/Memory/Profile API (see `docs/conversation-memory-profile-api-v2.md`). APIM handles subscription key validation (`Ocp-Apim-Subscription-Key` header). The Kai server trusts APIM for auth — no additional auth middleware in the endpoint handlers.
- **WID format:** The `wid` (WhatsApp ID) is a phone number without `+` prefix (e.g. `5551999998888`). No normalization needed — the Kyte Auth API expects this format.

**Tech Stack:** Fastify, `@openai/agents` SDK (`Runner`, `Agent`, `run`), `HttpClient`, `CacheService`, Zod, TypeScript

**Reference docs:**
- `docs/plans/2026-03-12-kyte-auth-unified-final.md` — design rationale, API contracts, error handling rules
- `docs/architecture/new-endpoints.md` — endpoint specs, request/response shapes
- `docs/account_creation_and_merge.md` — real API response examples
- `docs/conversation-memory-profile-api-v2.md` — APIM exposure pattern

---

## Conventions used in this plan

- **TDD:** Every task follows Red → Green → Refactor. Write failing test first, then implement.
- **Code snippets are reference, not copy-paste.** Verify imports, types, and method signatures against the live codebase before implementing.
- **Commit after each task passes.** Keep commits atomic and independently revertible.

---

## Phase 1: Shared Infrastructure

### Task 1: Config — add Kyte Auth env vars

**Files:**
- Modify: `src/shared/config/config.ts`
- Modify: `.env.example` (if it exists)

**Step 1: Write the failing test**

```typescript
// src/shared/config/__tests__/config.kyteAuth.test.ts
import { describe, it, expect, vi } from 'vitest';

describe('config.kyteAuth', () => {
  it('uses default API URL when env var is absent', async () => {
    delete process.env.KYTE_AUTH_API_URL;
    vi.resetModules();
    const { config } = await import('../config.js');
    expect(config.kyteAuth.apiUrl).toBe('https://kyte-api.kyte.site/api/auth');
  });

  it('uses default admin email when env var is absent', async () => {
    delete process.env.KYTE_ADMIN_EMAIL;
    vi.resetModules();
    const { config } = await import('../config.js');
    expect(config.kyteAuth.adminEmail).toBe('kai@kyte.com');
  });

  it('uses default WhatsApp number when env var is absent', async () => {
    delete process.env.KAI_WHATSAPP_NUMBER;
    vi.resetModules();
    const { config } = await import('../config.js');
    expect(config.kyteAuth.whatsappNumber).toBe('19894445983');
  });

  it('reads KYTE_AUTH_API_URL from env', async () => {
    process.env.KYTE_AUTH_API_URL = 'https://custom.auth.api';
    vi.resetModules();
    const { config } = await import('../config.js');
    expect(config.kyteAuth.apiUrl).toBe('https://custom.auth.api');
  });
});
```

**Step 2:** Run test → FAIL (`config.kyteAuth` is undefined).

**Step 3:** In `src/shared/config/config.ts`, add to `EnvSchema`:
```typescript
KYTE_AUTH_API_URL: z.string().optional(),
KYTE_SERVER_KEY: z.string().optional(),
KYTE_ADMIN_EMAIL: z.string().optional(),
KAI_WHATSAPP_NUMBER: z.string().optional(),
```

Add to `export const config = { ... }`:
```typescript
kyteAuth: {
  apiUrl: (parsed.KYTE_AUTH_API_URL || 'https://kyte-api.kyte.site/api/auth').trim(),
  serverKey: (parsed.KYTE_SERVER_KEY || '').trim(),
  adminEmail: (parsed.KYTE_ADMIN_EMAIL || 'kai@kyte.com').trim(),
  whatsappNumber: (parsed.KAI_WHATSAPP_NUMBER || '19894445983').trim(),
},
```

**Step 4:** Run test → PASS.

**Step 5: Commit**

---

### Task 2: `KyteAuthClient` — HTTP wrapper for the Kyte Auth API

**Files:**
- Create: `src/infrastructure/external/clients/auth/KyteAuthClient.ts`
- Create: `src/infrastructure/external/clients/auth/__tests__/KyteAuthClient.test.ts`

**Background:** Four endpoints. Two unauthenticated (`find-user`, `create-user-only-email`). Two require server key as query param (`get-user-by-wid?key=`, `get-token-by-aid?key=`). Uses `HttpClient` with `baseUrl = config.kyteAuth.apiUrl`, `timeoutMs = 5000`, `retries = 2`.

**Critical: Response type accuracy.** The response types below are derived from real API responses in `docs/account_creation_and_merge.md`, NOT from approximations. Key differences from the previous plan:
- `get-user-by-wid` returns `account.ownerUid` (used to derive `is_owner`), NOT a flat `is_owner` field.
- `get-user-by-wid` subscription uses camelCase (`endDate`, `toleranceEndDate`), NOT snake_case.
- `find-user` returns `{ confirm: false }` with no `wid` field when not found — `wid` is optional.

**Step 1: Write the failing tests**

```typescript
// src/infrastructure/external/clients/auth/__tests__/KyteAuthClient.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../http/HttpClient.js', () => ({
  HttpClient: vi.fn().mockImplementation(() => ({
    request: vi.fn(),
  })),
}));

describe('KyteAuthClient', () => {
  let client: InstanceType<typeof import('../KyteAuthClient.js').KyteAuthClient>;
  let mockRequest: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    vi.clearAllMocks();
    const { HttpClient } = await import('../../http/HttpClient.js');
    mockRequest = vi.fn();
    (HttpClient as any).mockImplementation(() => ({ request: mockRequest }));

    // Dynamic import after mock is configured
    const { KyteAuthClient } = await import('../KyteAuthClient.js');
    client = new KyteAuthClient();
  });

  describe('findUser', () => {
    it('calls POST /find-user with email payload', async () => {
      mockRequest.mockResolvedValue({ confirm: false });
      const result = await client.findUser({ email: 'test@example.com' });
      expect(mockRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          path: '/find-user',
          body: { email: 'test@example.com' },
        })
      );
      expect(result.confirm).toBe(false);
      expect(result.wid).toBeUndefined(); // wid absent when not found
    });

    it('calls POST /find-user with wid payload', async () => {
      mockRequest.mockResolvedValue({ confirm: true, wid: '+5551999998888' });
      const result = await client.findUser({ wid: '+5551999998888' });
      expect(mockRequest).toHaveBeenCalledWith(
        expect.objectContaining({ body: { wid: '+5551999998888' } })
      );
      expect(result.confirm).toBe(true);
      expect(result.wid).toBe('+5551999998888');
    });
  });

  describe('createUserByEmail', () => {
    it('calls POST /create-user-only-email with correct payload', async () => {
      mockRequest.mockResolvedValue({
        uid: 'uid123', token: 'tok', expireAt: '2026-12-01',
        account: { aid: 'aid123', ownerUid: 'uid123', email: 'test@example.com', permissions: { isOwner: true } },
      });
      const result = await client.createUserByEmail('test@example.com', '5551999998888', 'pt');
      expect(mockRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          path: '/create-user-only-email',
          body: { email: 'test@example.com', wid: '5551999998888', lang: 'pt' },
        })
      );
      expect(result.uid).toBe('uid123');
      expect(result.account.aid).toBe('aid123');
    });
  });

  describe('getUserByWid', () => {
    it('calls POST /get-user-by-wid with server key query param', async () => {
      mockRequest.mockResolvedValue({
        uid: 'uid123', wid: '5551999998888', email: 'test@example.com',
        account: { _id: 'aid123', ownerUid: 'uid123' },
        subscription: { plan: 'pro', status: 'paid', endDate: '2026-12-01', recurrence: 'monthly' },
      });
      const result = await client.getUserByWid('5551999998888');
      expect(mockRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          path: '/get-user-by-wid',
          query: expect.objectContaining({ key: expect.any(String) }),
          body: expect.objectContaining({ wid: '5551999998888', requestedBy: expect.any(String) }),
        })
      );
      expect(result.account._id).toBe('aid123');
    });
  });

  describe('getTokenByAid', () => {
    it('calls POST /get-token-by-aid with server key query param', async () => {
      mockRequest.mockResolvedValue({ token: 'kyte_abc.jwt', expireAt: '2026-12-01' });
      const result = await client.getTokenByAid('aid123');
      expect(mockRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          path: '/get-token-by-aid',
          query: expect.objectContaining({ key: expect.any(String) }),
          body: expect.objectContaining({ aid: 'aid123', requestedBy: expect.any(String) }),
        })
      );
      expect(result.token).toBe('kyte_abc.jwt');
    });
  });
});
```

**Step 2:** Run tests → FAIL (module not found).

**Step 3: Implement `KyteAuthClient.ts`**

```typescript
// src/infrastructure/external/clients/auth/KyteAuthClient.ts
import { HttpClient } from '../http/HttpClient.js';
import { config } from '../../../../shared/config/config.js';

// --- Response types matching real Kyte Auth API responses ---
// Source: docs/account_creation_and_merge.md

export interface FindUserResponse {
  confirm: boolean;
  wid?: string | null; // absent when confirm: false
}

export interface CreateUserResponse {
  uid: string;
  token: string;
  expireAt: string;
  createdAt?: string;
  account: {
    aid: string;
    ownerUid: string;
    displayName?: string;
    email: string;
    permissions?: { isOwner: boolean };
  };
}

export interface GetUserByWidResponse {
  uid: string;
  wid: string;
  email: string;
  account: {
    _id: string;       // This IS the aid
    ownerUid: string;  // Compare with uid to derive is_owner
    dateCreation?: string;
    active?: boolean;
  };
  subscription: {
    plan: string;
    status: string;
    endDate?: string;
    toleranceEndDate?: string;
    recurrence?: string;
    intermediaryInfo?: Record<string, unknown>;
  };
  requestedBy?: string;
}

export interface GetTokenResponse {
  uid: string;
  token: string;
  expireAt: string;
  account: {
    aid: string;
    ownerUid: string;
    permissions?: { isOwner: boolean };
  };
  requestedBy?: string;
}

export class KyteAuthClient {
  private readonly http: HttpClient;
  private readonly adminEmail: string;
  private readonly serverKey: string;

  constructor() {
    this.http = new HttpClient(config.kyteAuth.apiUrl, 5000, 2);
    this.adminEmail = config.kyteAuth.adminEmail;
    this.serverKey = config.kyteAuth.serverKey;
  }

  async findUser(params: { email: string } | { wid: string }): Promise<FindUserResponse> {
    return this.http.request<FindUserResponse>({
      method: 'POST',
      path: '/find-user',
      body: params,
    });
  }

  async createUserByEmail(email: string, wid: string, lang: string): Promise<CreateUserResponse> {
    return this.http.request<CreateUserResponse>({
      method: 'POST',
      path: '/create-user-only-email',
      body: { email, wid, lang },
    });
  }

  async getUserByWid(wid: string): Promise<GetUserByWidResponse> {
    return this.http.request<GetUserByWidResponse>({
      method: 'POST',
      path: '/get-user-by-wid',
      query: { key: this.serverKey },
      body: { wid, requestedBy: this.adminEmail },
    });
  }

  async getTokenByAid(aid: string): Promise<GetTokenResponse> {
    return this.http.request<GetTokenResponse>({
      method: 'POST',
      path: '/get-token-by-aid',
      query: { key: this.serverKey },
      body: { aid, requestedBy: this.adminEmail },
    });
  }
}
```

**Step 4:** Run tests → PASS.

**Step 5: Commit**

---

### Task 3: Subscription mapper — `mapAuthSubscriptionToPayload`

**Files:**
- Create: `src/infrastructure/external/clients/auth/subscriptionMapper.ts`
- Create: `src/infrastructure/external/clients/auth/__tests__/subscriptionMapper.test.ts`

**Why a dedicated mapper:** The Kyte Auth API returns subscription fields in camelCase (`endDate`, `toleranceEndDate`). `UserProfileApiClient.putProfile` expects `ProfileSubscriptionPayload` in snake_case (`end_date`, `tolerance_date`). The mapper also normalises `plan` values — the auth API may return plans not in the `SubscriptionInfo` union (e.g. `'complete'` → `'prime'`, `'unknown'` → `'free'`).

**Step 1: Write the failing tests**

```typescript
// src/infrastructure/external/clients/auth/__tests__/subscriptionMapper.test.ts
import { describe, it, expect } from 'vitest';
import { mapAuthSubscriptionToPayload } from '../subscriptionMapper.js';

describe('mapAuthSubscriptionToPayload', () => {
  it('maps camelCase auth response to snake_case payload', () => {
    const result = mapAuthSubscriptionToPayload({
      plan: 'pro',
      status: 'paid',
      endDate: '2026-12-01',
      toleranceEndDate: '2026-12-15',
      recurrence: 'monthly',
    });
    expect(result).toEqual({
      plan: 'pro',
      status: 'paid',
      end_date: '2026-12-01',
      tolerance_date: '2026-12-15',
      recurrence: 'monthly',
    });
  });

  it('normalises "complete" plan to "prime"', () => {
    const result = mapAuthSubscriptionToPayload({ plan: 'complete', status: 'paid' });
    expect(result.plan).toBe('prime');
  });

  it('normalises unknown plan values to "free"', () => {
    const result = mapAuthSubscriptionToPayload({ plan: 'unknown', status: 'trial' });
    expect(result.plan).toBe('free');
  });

  it('normalises "active" status to "paid"', () => {
    const result = mapAuthSubscriptionToPayload({ plan: 'pro', status: 'active' });
    expect(result.status).toBe('paid');
  });

  it('handles missing optional fields', () => {
    const result = mapAuthSubscriptionToPayload({ plan: 'grow', status: 'trial' });
    expect(result.end_date).toBeUndefined();
    expect(result.tolerance_date).toBeUndefined();
    expect(result.recurrence).toBeUndefined();
  });
});
```

**Step 2:** Run tests → FAIL (module not found).

**Step 3: Implement**

```typescript
// src/infrastructure/external/clients/auth/subscriptionMapper.ts
import type { ProfileSubscriptionPayload } from '../profile/UserProfileApiClient.js';
import type { SubscriptionInfo } from '../../../../shared/types/UserProfile.js';

interface AuthSubscriptionShape {
  plan: string;
  status: string;
  endDate?: string;
  toleranceEndDate?: string;
  buyDate?: string;
  recurrence?: string;
}

const VALID_PLANS: Set<SubscriptionInfo['plan']> = new Set(['free', 'pro', 'grow', 'prime']);
const VALID_STATUSES: Set<SubscriptionInfo['status']> = new Set(['trial', 'paid', 'free', 'churn', 'expired', 'tolerance']);

function normalisePlan(raw: string): SubscriptionInfo['plan'] {
  if (raw === 'complete') return 'prime';
  if (VALID_PLANS.has(raw as any)) return raw as SubscriptionInfo['plan'];
  return 'free';
}

function normaliseStatus(raw: string): SubscriptionInfo['status'] {
  if (raw === 'active') return 'paid';
  if (VALID_STATUSES.has(raw as any)) return raw as SubscriptionInfo['status'];
  return 'free';
}

export function mapAuthSubscriptionToPayload(sub: AuthSubscriptionShape): ProfileSubscriptionPayload {
  return {
    plan: normalisePlan(sub.plan),
    status: normaliseStatus(sub.status),
    end_date: sub.endDate,
    tolerance_date: sub.toleranceEndDate,
    buy_date: sub.buyDate,
    recurrence: sub.recurrence as ProfileSubscriptionPayload['recurrence'],
  };
}
```

**Step 4:** Run tests → PASS.

**Step 5: Commit**

---

## Phase 2: Auth Core

### Task 4: Update `AppRunContext` — add caller-supplied plan fields

**Files:**
- Modify: `src/shared/types/AppRunContext.ts`

**Why:** When the `/kai` handler resolves a phone to a Kyte account, it populates `userProfile.subscription` in the context. However, future integrations (app/web clients) may supply plan info directly. Adding `requestPlan`/`requestPlanStatus` as optional fields now ensures `KyteCapabilityService` can read plan from either source without schema changes later. These fields are never required — the profile-based path is the primary one.

**Important:** `AppRunContextSchema` uses `.strict()`, so new fields MUST be added to the schema or they'll be stripped/rejected.

**Step 1: Write the failing test**

```typescript
// src/shared/types/__tests__/AppRunContext.requestPlan.test.ts
import { describe, it, expect } from 'vitest';
import { AppRunContextSchema } from '../AppRunContext.js';

describe('AppRunContext requestPlan fields', () => {
  it('accepts requestPlan and requestPlanStatus as optional fields', () => {
    const result = AppRunContextSchema.safeParse({
      userId: '+5551999998888',
      requestPlan: 'pro',
      requestPlanStatus: 'paid',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.requestPlan).toBe('pro');
      expect(result.data.requestPlanStatus).toBe('paid');
    }
  });

  it('accepts context without requestPlan', () => {
    const result = AppRunContextSchema.safeParse({ userId: '+5551999998888' });
    expect(result.success).toBe(true);
  });

  it('rejects invalid requestPlan value', () => {
    const result = AppRunContextSchema.safeParse({
      userId: '+5551999998888',
      requestPlan: 'diamond',
    });
    expect(result.success).toBe(false);
  });

  it('accepts "complete" and "unknown" as valid requestPlan values', () => {
    for (const plan of ['complete', 'unknown']) {
      const result = AppRunContextSchema.safeParse({
        userId: '+5551999998888',
        requestPlan: plan,
      });
      expect(result.success).toBe(true);
    }
  });

  it('accepts "active" and "tolerance" as valid requestPlanStatus values', () => {
    for (const status of ['active', 'tolerance']) {
      const result = AppRunContextSchema.safeParse({
        userId: '+5551999998888',
        requestPlanStatus: status,
      });
      expect(result.success).toBe(true);
    }
  });
});
```

**Step 2:** Run test → FAIL (strict schema rejects unknown fields).

**Step 3:** In `AppRunContextSchema`, add inside the `z.object({})`:

```typescript
requestPlan: z.enum(['free', 'pro', 'grow', 'prime', 'complete', 'unknown']).optional(),
requestPlanStatus: z.enum(['trial', 'paid', 'free', 'churn', 'expired', 'tolerance', 'active']).optional(),
```

Also add to the `AppRunContext` type extension (after `& IdentityContext`):

```typescript
requestPlan?: 'free' | 'pro' | 'grow' | 'prime' | 'complete' | 'unknown';
requestPlanStatus?: 'trial' | 'paid' | 'free' | 'churn' | 'expired' | 'tolerance' | 'active';
```

**Step 4:** Run test → PASS.

**Step 5: Commit**

---

### Task 5: `KyteCapabilityService` — pure feature gate

**Files:**
- Create: `src/infrastructure/persistence/services/KyteCapabilityService.ts`
- Create: `src/infrastructure/persistence/services/__tests__/KyteCapabilityService.test.ts`

**Background:** Pure function — no I/O, no network calls. Reuses `src/shared/constants/kyte-features.ts` for `KytePlan`, `KYTE_FEATURE_MIN_PLAN`, and `planMeetsRequirement` instead of duplicating these constants.

Checks capability in two modes:
1. **Caller-supplied plan** (via `ctx.requestPlan`, if set by a future integration) — takes precedence.
2. **Profile-based** (from `ctx.userProfile.subscription`) — WhatsApp webhook flow.

**Step 1: Write the failing tests**

```typescript
// src/infrastructure/persistence/services/__tests__/KyteCapabilityService.test.ts
import { describe, it, expect } from 'vitest';
import { checkKyteCapability } from '../KyteCapabilityService.js';
import type { AppRunContext } from '../../../../shared/types/AppRunContext.js';

const baseCtx = (overrides?: Partial<AppRunContext>): AppRunContext => ({
  userId: '+5551999998888',
  ...overrides,
} as AppRunContext);

describe('checkKyteCapability', () => {
  it('returns no_account when profile has no kyte_user and no requestPlan', () => {
    const ctx = baseCtx({ userProfile: { kyte_user: false } as any });
    const result = checkKyteCapability(ctx, 'online_catalog_orders');
    expect(result).toEqual({ allowed: false, reason: 'no_account' });
  });

  it('prefers requestPlan over profile subscription', () => {
    const ctx = baseCtx({
      requestPlan: 'pro',
      requestPlanStatus: 'paid',
      userProfile: { kyte_user: false } as any,
    });
    const result = checkKyteCapability(ctx, 'online_catalog_orders');
    expect(result).toEqual({ allowed: true });
  });

  it('normalises "complete" requestPlan to "prime"', () => {
    const ctx = baseCtx({ requestPlan: 'complete', requestPlanStatus: 'active' });
    const result = checkKyteCapability(ctx, 'supplier_management'); // requires grow
    expect(result).toEqual({ allowed: true });
  });

  it('allows feature when profile plan meets minimum', () => {
    const ctx = baseCtx({
      userProfile: {
        kyte_user: true,
        subscription: { plan: 'pro', status: 'paid' },
      } as any,
    });
    const result = checkKyteCapability(ctx, 'online_catalog_orders');
    expect(result).toEqual({ allowed: true });
  });

  it('returns plan_too_low when plan is below minimum', () => {
    const ctx = baseCtx({
      userProfile: {
        kyte_user: true,
        subscription: { plan: 'free', status: 'paid' },
      } as any,
    });
    const result = checkKyteCapability(ctx, 'online_catalog_orders');
    expect(result).toMatchObject({
      allowed: false,
      reason: 'plan_too_low',
      requiredPlan: 'pro',
      currentPlan: 'free',
    });
  });

  it('returns subscription_expired when status is expired or churn', () => {
    for (const status of ['expired', 'churn']) {
      const ctx = baseCtx({
        userProfile: {
          kyte_user: true,
          subscription: { plan: 'pro', status },
        } as any,
      });
      const result = checkKyteCapability(ctx, 'online_catalog_orders');
      expect(result).toMatchObject({ allowed: false, reason: 'subscription_expired' });
    }
  });

  it('allows when status is tolerance', () => {
    const ctx = baseCtx({
      userProfile: {
        kyte_user: true,
        subscription: { plan: 'pro', status: 'tolerance' },
      } as any,
    });
    const result = checkKyteCapability(ctx, 'online_catalog_orders');
    expect(result).toEqual({ allowed: true });
  });

  it('returns allowed: true for features not in the gate map (treat as free)', () => {
    const ctx = baseCtx({
      userProfile: {
        kyte_user: true,
        subscription: { plan: 'free', status: 'free' },
      } as any,
    });
    const result = checkKyteCapability(ctx, 'nonexistent_feature');
    expect(result).toEqual({ allowed: true });
  });
});
```

**Step 2:** Run tests → FAIL (module not found).

**Step 3: Implement**

```typescript
// src/infrastructure/persistence/services/KyteCapabilityService.ts
import type { AppRunContext } from '../../../shared/types/AppRunContext.js';
import {
  type KytePlan,
  getFeatureMinPlan,
  planMeetsRequirement,
} from '../../../shared/constants/kyte-features.js';

const ACTIVE_STATUSES = new Set(['trial', 'paid', 'free', 'tolerance', 'active']);

export type CapabilityResult =
  | { allowed: true }
  | { allowed: false; reason: 'no_account' }
  | { allowed: false; reason: 'plan_too_low'; requiredPlan: KytePlan; currentPlan: KytePlan }
  | { allowed: false; reason: 'subscription_expired' };

function normalisePlanForGate(raw: string): KytePlan | null {
  if (raw === 'complete') return 'prime';
  if (['free', 'pro', 'grow', 'prime'].includes(raw)) return raw as KytePlan;
  return null;
}

export function checkKyteCapability(ctx: AppRunContext, feature: string): CapabilityResult {
  const requiredPlan = getFeatureMinPlan(feature);

  // Feature not gated — allow unconditionally
  if (!requiredPlan) return { allowed: true };

  // --- Path 1: Caller-supplied plan (if set by future integration) ---
  if (ctx.requestPlan && ctx.requestPlan !== 'unknown') {
    const status = ctx.requestPlanStatus ?? 'active';
    if (!ACTIVE_STATUSES.has(status)) {
      return { allowed: false, reason: 'subscription_expired' };
    }
    const plan = normalisePlanForGate(ctx.requestPlan);
    if (!plan) return { allowed: false, reason: 'no_account' };
    if (planMeetsRequirement(plan, requiredPlan)) return { allowed: true };
    return { allowed: false, reason: 'plan_too_low', requiredPlan, currentPlan: plan };
  }

  // --- Path 2: Profile-based (WhatsApp webhook flow) ---
  const profile = ctx.userProfile;
  if (!profile?.kyte_user || !profile.subscription) {
    return { allowed: false, reason: 'no_account' };
  }

  const { plan: rawPlan, status } = profile.subscription;
  if (!ACTIVE_STATUSES.has(status)) {
    return { allowed: false, reason: 'subscription_expired' };
  }

  const plan = normalisePlanForGate(rawPlan);
  if (!plan) return { allowed: false, reason: 'no_account' };
  if (planMeetsRequirement(plan, requiredPlan)) return { allowed: true };
  return { allowed: false, reason: 'plan_too_low', requiredPlan, currentPlan: plan };
}
```

**Step 4:** Run tests → PASS.

**Step 5: Commit**

---

### Task 6: `connectKyteAccount.tool.ts` — all three auth scenarios

**Files:**
- Create: `src/tools/shared/connectKyteAccount.tool.ts`
- Create: `src/tools/shared/__tests__/connectKyteAccount.tool.test.ts`
- Modify: `src/tools/expertise/index.ts` (export new tool)

**Background:** Read `docs/plans/2026-03-12-kyte-auth-unified-final.md` §"The Three Auth Scenarios" and §"Profile Merge Payload" carefully before implementing.

**Key rules from review:**
1. **Email is optional.** Required for initial connection (`find-user` by email). Omitted for `kyte_connected` continuation (wid-based lookup via cache flag). If neither email nor cache flag is present, use `find-user` by wid.
2. **Advisory lock.** Use `cache.has/set` pattern around the auth flow to prevent concurrent runs for same wid from causing 422 storms. Key: `kyteAuthLock:{wid}`, TTL: 60s.
3. **Cache methods are optional in `CacheServiceContext`.** Always use optional chaining: `ctx.cache?.get?.()`, `ctx.cache?.set?.()`, etc.
4. **Never set `kyte_user: true` until `putProfile` succeeds.** If `putProfile` throws (e.g. 422), return error without marking the user as connected.
5. **`is_owner` is derived from `uid === account.ownerUid`**, not from a flat API field.
6. **Subscription mapper.** Use `mapAuthSubscriptionToPayload()` from Task 3 to convert camelCase API response to snake_case `ProfileSubscriptionPayload`.

**Step 1: Write the failing tests**

```typescript
// src/tools/shared/__tests__/connectKyteAccount.tool.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

// --- Module mocks (hoisted) ---
const mockFindUser = vi.fn();
const mockCreateUserByEmail = vi.fn();
const mockGetUserByWid = vi.fn();
const mockGetTokenByAid = vi.fn();
const mockPutProfile = vi.fn();

vi.mock('../../../infrastructure/external/clients/auth/KyteAuthClient.js', () => ({
  KyteAuthClient: vi.fn().mockImplementation(() => ({
    findUser: mockFindUser,
    createUserByEmail: mockCreateUserByEmail,
    getUserByWid: mockGetUserByWid,
    getTokenByAid: mockGetTokenByAid,
  })),
}));

vi.mock('../../../infrastructure/external/clients/profile/UserProfileApiClient.js', () => ({
  userProfileApiClient: { putProfile: mockPutProfile },
}));

import { connectKyteAccountTool } from '../connectKyteAccount.tool.js';

const makeCtx = (overrides: Record<string, unknown> = {}) => ({
  userId: '+5551999998888',
  wid: '+5551999998888',
  userProfile: { kyte_user: false, aid: null, uid: null, wid: '+5551999998888' },
  cache: {
    get: vi.fn().mockReturnValue(undefined),
    set: vi.fn(),
    has: vi.fn().mockReturnValue(false),
    delete: vi.fn(),
  },
  preferences: { language: 'pt-BR' },
  ...overrides,
});

// Helper to invoke tool execute
const executeTool = async (params: Record<string, unknown>, ctx: Record<string, unknown>) => {
  return (connectKyteAccountTool as any).execute(params, { context: ctx });
};

describe('connectKyteAccountTool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Scenario A — new user', () => {
    it('creates user by email and returns connected: true', async () => {
      mockFindUser.mockResolvedValue({ confirm: false });
      mockCreateUserByEmail.mockResolvedValue({
        uid: 'uid123', token: 'tok', expireAt: '2026-12-01',
        account: { aid: 'aid123', ownerUid: 'uid123', email: 'test@example.com' },
      });
      mockPutProfile.mockResolvedValue({});

      const ctx = makeCtx();
      const result = await executeTool({ email: 'test@example.com' }, ctx);

      expect(result.connected).toBe(true);
      expect(mockCreateUserByEmail).toHaveBeenCalledWith('test@example.com', '+5551999998888', expect.any(String));
      expect(mockPutProfile).toHaveBeenCalledWith(expect.objectContaining({ kyte_user: true, aid: 'aid123' }));
    });
  });

  describe('Scenario B — existing user, already merged', () => {
    it('fetches user by wid and returns connected: true', async () => {
      mockFindUser.mockResolvedValue({ confirm: true, wid: '+5551999998888' });
      mockGetUserByWid.mockResolvedValue({
        uid: 'uid123', wid: '+5551999998888', email: 'test@example.com',
        account: { _id: 'aid123', ownerUid: 'uid123' },
        subscription: { plan: 'pro', status: 'paid', recurrence: 'monthly' },
      });
      mockPutProfile.mockResolvedValue({});

      const ctx = makeCtx();
      const result = await executeTool({ email: 'test@example.com' }, ctx);

      expect(result.connected).toBe(true);
      expect(mockGetUserByWid).toHaveBeenCalledWith('+5551999998888');
    });
  });

  describe('Scenario C — needs merge', () => {
    it('stores pending flag and returns send_login_link action', async () => {
      mockFindUser.mockResolvedValue({ confirm: true, wid: null });
      const ctx = makeCtx();

      const result = await executeTool({ email: 'test@example.com' }, ctx);

      expect(result.action).toBe('send_login_link');
      expect(result.link).toContain('pos.auth.kyteapp.com');
      expect(result.link).toContain(encodeURIComponent('https://wa.me/19894445983?text=kyte_connected'));
      expect(ctx.cache.set).toHaveBeenCalledWith(
        'pendingKyteLogin:+5551999998888', true, 30 * 60 * 1000
      );
    });

    it('continuation: completes merge when cache flag present (no email needed)', async () => {
      const ctx = makeCtx({
        cache: {
          get: vi.fn().mockReturnValue(true),
          set: vi.fn(),
          has: vi.fn().mockReturnValue(false),
          delete: vi.fn(),
        },
      });
      mockGetUserByWid.mockResolvedValue({
        uid: 'uid123', wid: '+5551999998888', email: 'test@example.com',
        account: { _id: 'aid123', ownerUid: 'uid123' },
        subscription: { plan: 'pro', status: 'paid', recurrence: 'monthly' },
      });
      mockPutProfile.mockResolvedValue({});

      // No email — kyte_connected re-entry
      const result = await executeTool({}, ctx);

      expect(result.connected).toBe(true);
      expect(ctx.cache.delete).toHaveBeenCalledWith('pendingKyteLogin:+5551999998888');
      expect(mockFindUser).not.toHaveBeenCalled(); // skips find-user entirely
    });

    it('continuation: re-sends login link if wid not yet linked', async () => {
      const ctx = makeCtx({
        cache: {
          get: vi.fn().mockReturnValue(true),
          set: vi.fn(),
          has: vi.fn().mockReturnValue(false),
          delete: vi.fn(),
        },
      });
      mockGetUserByWid.mockRejectedValue(new Error('User not found'));

      const result = await executeTool({}, ctx);

      expect(result.action).toBe('send_login_link');
      expect(result.retry).toBe(true);
    });
  });

  describe('advisory lock', () => {
    it('returns lock_held when concurrent auth in progress', async () => {
      const ctx = makeCtx({
        cache: {
          get: vi.fn().mockReturnValue(undefined),
          set: vi.fn(),
          has: vi.fn().mockReturnValue(true), // lock held
          delete: vi.fn(),
        },
      });

      const result = await executeTool({ email: 'test@example.com' }, ctx);
      expect(result.error).toBe('auth_in_progress');
    });
  });

  describe('error handling', () => {
    it('returns service_unavailable on API timeout', async () => {
      mockFindUser.mockRejectedValue(new Error('timeout'));
      const ctx = makeCtx();
      const result = await executeTool({ email: 'test@example.com' }, ctx);
      expect(result.error).toBe('service_unavailable');
    });

    it('does NOT set kyte_user: true when putProfile throws 422', async () => {
      mockFindUser.mockResolvedValue({ confirm: false });
      mockCreateUserByEmail.mockResolvedValue({
        uid: 'uid123', token: 'tok', expireAt: '2026-12-01',
        account: { aid: 'aid123', ownerUid: 'uid123', email: 'test@example.com' },
      });
      mockPutProfile.mockRejectedValue(Object.assign(new Error('422'), { status: 422 }));

      const ctx = makeCtx();
      const result = await executeTool({ email: 'test@example.com' }, ctx);
      expect(result.error).toBeDefined();
      expect(result.connected).toBeUndefined();
    });
  });
});
```

**Step 2:** Run tests → FAIL.

**Step 3: Implement `connectKyteAccount.tool.ts`**

Full implementation — no stubs, no TODOs:

```typescript
// src/tools/shared/connectKyteAccount.tool.ts
import { tool } from '@openai/agents';
import { z } from 'zod';
import { getToolCtx, requireUserId, getWid } from '../../shared/types/AppRunContext.js';
import { KyteAuthClient } from '../../infrastructure/external/clients/auth/KyteAuthClient.js';
import { userProfileApiClient } from '../../infrastructure/external/clients/profile/UserProfileApiClient.js';
import { mapAuthSubscriptionToPayload } from '../../infrastructure/external/clients/auth/subscriptionMapper.js';
import { config } from '../../shared/config/config.js';
import { createLogger } from '../../shared/utils/logging.js';
import type { GetUserByWidResponse } from '../../infrastructure/external/clients/auth/KyteAuthClient.js';
import type { PutProfilePayload } from '../../infrastructure/external/clients/profile/UserProfileApiClient.js';

const logger = createLogger('connectKyteAccount');
const kyteAuthClient = new KyteAuthClient();

const PENDING_LOGIN_TTL_MS = 30 * 60 * 1000; // 30 minutes
const AUTH_LOCK_TTL_MS = 60 * 1000;           // 60 seconds

function deriveLocale(wid: string): string {
  // Extract country code from phone number for language derivation
  if (wid.startsWith('+55') || wid.startsWith('55')) return 'pt';
  if (wid.startsWith('+34') || wid.startsWith('34')) return 'es';
  if (wid.startsWith('+52') || wid.startsWith('52')) return 'es';
  if (wid.startsWith('+54') || wid.startsWith('54')) return 'es';
  return 'en';
}

function buildLoginLink(wid: string): string {
  const waNumber = config.kyteAuth.whatsappNumber;
  const redirect = encodeURIComponent(`https://wa.me/${waNumber}?text=kyte_connected`);
  return `https://pos.auth.kyteapp.com?wid=${wid}&_r=${redirect}`;
}

function buildMergePayload(
  user: GetUserByWidResponse,
  wid: string
): PutProfilePayload {
  return {
    aid: user.account._id,
    uid: user.uid,
    wid,
    kyte_user: true,
    subscription: mapAuthSubscriptionToPayload(user.subscription),
  };
}

export const connectKyteAccountTool = tool({
  name: 'connect_kyte_account',
  description:
    "Connect the user's WhatsApp to their Kyte account. " +
    "Call when: (1) an execution tool returns { gated: true, reason: 'no_account' }, or " +
    "(2) the user sends 'kyte_connected' after completing login. " +
    "For initial connection, ask for the user's email first. " +
    "For 'kyte_connected' re-entry, call without email.",
  parameters: z.object({
    email: z.string().email().optional(),
  }),
  async execute({ email }, runContext) {
    const ctx = getToolCtx(runContext);
    const wid = requireUserId(ctx);

    // --- Advisory lock: prevent concurrent auth for same wid ---
    const lockKey = `kyteAuthLock:${wid}`;
    if (ctx.cache?.has?.(lockKey)) {
      return { error: 'auth_in_progress', message: 'Account connection already in progress. Please wait a moment.' };
    }
    ctx.cache?.set?.(lockKey, true, AUTH_LOCK_TTL_MS);

    try {
      // --- Scenario C continuation: pending login cache flag ---
      const pendingKey = `pendingKyteLogin:${wid}`;
      const pendingLogin = ctx.cache?.get?.<boolean>(pendingKey);

      if (pendingLogin) {
        try {
          const user = await kyteAuthClient.getUserByWid(wid);
          if (!user || user.wid !== wid) {
            return { action: 'send_login_link', link: buildLoginLink(wid), retry: true };
          }
          const payload = buildMergePayload(user, wid);
          await userProfileApiClient.putProfile(payload);
          ctx.cache?.delete?.(pendingKey);
          return { connected: true, subscription: mapAuthSubscriptionToPayload(user.subscription) };
        } catch {
          // User likely hasn't completed login yet — re-send link
          return { action: 'send_login_link', link: buildLoginLink(wid), retry: true };
        }
      }

      // --- Determine lookup method ---
      const findParams = email ? { email } : { wid };
      const found = await kyteAuthClient.findUser(findParams);

      if (!found.confirm) {
        // --- Scenario A: new user ---
        if (!email) {
          return { error: 'email_required', message: 'Please provide an email address to create your Kyte account.' };
        }
        const lang = deriveLocale(wid);
        const created = await kyteAuthClient.createUserByEmail(email, wid, lang);
        const payload: PutProfilePayload = {
          aid: created.account.aid,
          uid: created.uid,
          wid,
          kyte_user: true,
          subscription: {
            plan: 'free',
            status: 'trial',
          },
        };
        await userProfileApiClient.putProfile(payload);
        return { connected: true, subscription: payload.subscription };
      }

      if (found.wid) {
        // --- Scenario B: already merged ---
        const user = await kyteAuthClient.getUserByWid(found.wid);
        const payload = buildMergePayload(user, wid);
        await userProfileApiClient.putProfile(payload);
        return { connected: true, subscription: mapAuthSubscriptionToPayload(user.subscription) };
      }

      // --- Scenario C: needs merge — send login link ---
      ctx.cache?.set?.(pendingKey, true, PENDING_LOGIN_TTL_MS);
      return { action: 'send_login_link', link: buildLoginLink(wid) };

    } catch (err) {
      logger.error('connectKyteAccount failed', err as Error, { wid });
      return { error: 'service_unavailable', message: "I couldn't reach Kyte right now — try again in a moment." };
    } finally {
      // Release advisory lock
      ctx.cache?.delete?.(lockKey);
    }
  },
});
```

**Step 4:** Run tests → PASS.

**Step 5:** Export from tool index. In `src/tools/expertise/index.ts`:

```typescript
import { connectKyteAccountTool } from '../shared/connectKyteAccount.tool.js';

// Add to buildKyteSupportExpertiseTools():
export function buildKyteSupportExpertiseTools(): Tool[] {
  return [
    ...buildSharedExpertiseTools(),
    asUnknownTool(searchKyteDocsTool),
    asUnknownTool(getKytePriceTool),
    asUnknownTool(connectKyteAccountTool),
  ];
}
```

**Step 6:** Regression check:
```bash
npx vitest run src/tools/shared/suggestKyte.tool.spec.ts
```
Expected: PASS (unchanged).

**Step 7: Commit**

---

### Task 7: `KyteSupportAgent` prompt update

**Files:**
- Modify: `src/agents/expertise/KyteSupportAgent.ts` (or `src/agents/prompts/kyte_support.ts`)

**Step 1:** Read the current prompt file to verify current structure.

**Step 2:** Add `connect_kyte_account` tool rules to the agent prompt:

```xml
<tool name="connect_kyte_account">
  <purpose>Connect the user's WhatsApp to their Kyte account</purpose>
  <rules>
    Call when: an execution tool returns { gated: true, reason: 'no_account' }
    Do NOT call for advice or info questions — those are always free
    Always ask for email before calling if not available in conversation
    If tool returns { action: 'send_login_link' }: send the link — user will be auto-redirected back to WhatsApp after login, no need to ask them to type anything
    When you receive the message "kyte_connected": call connect_kyte_account immediately (no email needed — wid-based lookup)
    If tool returns { connected: true }: re-run the original tool the user requested
    If tool returns { gated: true, reason: 'plan_too_low' }: send upgradeLink with one sentence of context, do not loop
    If tool returns { error: 'auth_in_progress' }: tell user to wait a moment and try again
  </rules>
</tool>
```

**Step 3:** Verify `connectKyteAccountTool` is already in the tools array via `buildKyteSupportExpertiseTools()` (done in Task 6 Step 5).

**Step 4:** Verify agent constructs without error:
```bash
npx vitest run src/agents/expertise/ 2>/dev/null || echo "No agent tests — manual verify"
```

**Step 5: Commit**

---

## Phase 3: HTTP Endpoints

### Task 8: Zod validation error handler + Kai request schemas

**Files:**
- Create: `src/presentation/web/controllers/schemas/kaiSchemas.ts`
- Modify: `src/server.ts` (add Zod-aware error handling if not present)

**Why a dedicated task:** All four Kai endpoints use Zod for body validation. If Zod throws, the existing `mapErrorFastify` handler treats it as a generic 500. Zod errors should return 400 with validation details.

**Step 1: Write the failing test**

```typescript
// src/presentation/web/controllers/schemas/__tests__/kaiSchemas.test.ts
import { describe, it, expect } from 'vitest';
import {
  CreateSessionBodySchema,
  ValidatePhoneBodySchema,
  KaiBodySchema,
  AgnoBodySchema,
} from '../kaiSchemas.js';

describe('kaiSchemas', () => {
  describe('ValidatePhoneBodySchema', () => {
    it('accepts valid phone', () => {
      const result = ValidatePhoneBodySchema.safeParse({ phone: '+5551999998888' });
      expect(result.success).toBe(true);
    });

    it('defaults save_to_bank to false', () => {
      const result = ValidatePhoneBodySchema.parse({ phone: '+55' });
      expect(result.save_to_bank).toBe(false);
    });

    it('rejects missing phone', () => {
      const result = ValidatePhoneBodySchema.safeParse({});
      expect(result.success).toBe(false);
    });
  });

  describe('KaiBodySchema', () => {
    it('accepts phone + question', () => {
      const result = KaiBodySchema.safeParse({
        phone: '5551999998888', question: 'Quantos produtos tenho?',
      });
      expect(result.success).toBe(true);
    });

    it('rejects missing phone', () => {
      const result = KaiBodySchema.safeParse({ question: 'Test' });
      expect(result.success).toBe(false);
    });

    it('rejects missing question', () => {
      const result = KaiBodySchema.safeParse({ phone: '5551999998888' });
      expect(result.success).toBe(false);
    });
  });
});
```

**Step 2:** Run tests → FAIL.

**Step 3: Implement schemas**

```typescript
// src/presentation/web/controllers/schemas/kaiSchemas.ts
import { z } from 'zod';

export const CreateSessionBodySchema = z.object({
  aid: z.string().min(1),
  uid: z.string().min(1),
  wid: z.string().min(1),
});

export const ValidatePhoneBodySchema = z.object({
  phone: z.string().min(1),
  save_to_bank: z.boolean().optional().default(false),
});

export const KaiBodySchema = z.object({
  phone: z.string().min(1),
  question: z.string().min(1),
});

export type CreateSessionBody = z.infer<typeof CreateSessionBodySchema>;
export type ValidatePhoneBody = z.infer<typeof ValidatePhoneBodySchema>;
export type KaiBody = z.infer<typeof KaiBodySchema>;
```

**Step 4:** Update Fastify error handler in `src/server.ts` to handle `ZodError`:

In the existing `server.setErrorHandler`, add before the `mapErrorFastify` call:

```typescript
import { ZodError } from 'zod';

// Inside setErrorHandler:
if (error instanceof ZodError || (error as any)?.issues) {
  return reply.status(400).send({
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Invalid request body',
      details: (error as ZodError).issues ?? [],
    },
  });
}
```

**Step 5:** Run tests → PASS.

**Step 6: Commit**

---

### Task 9: Scaffold Kai routes + `POST /create-conversation-session`

**Files:**
- Create: `src/presentation/web/routes/KaiRoutes.ts`
- Create: `src/presentation/web/controllers/KaiController.ts`
- Create: `src/presentation/web/controllers/__tests__/KaiController.createSession.test.ts`
- Modify: `src/server.ts` (register routes)

**Important — Route registration:** All routes are registered at their canonical paths. No shared prefix. The route file declares the full path from the application root.

**Step 1: Write the failing test**

```typescript
// src/presentation/web/controllers/__tests__/KaiController.createSession.test.ts
import { describe, it, expect, vi } from 'vitest';
import Fastify from 'fastify';

describe('POST /create-conversation-session', () => {
  it('returns 200 with session shape', async () => {
    const mockEnsureSessionContext = vi.fn().mockResolvedValue({
      sessionId: '123_abc',
      userId: 'aid123',
    });

    // Dynamic import to use mocked deps
    const { registerKaiRoutes } = await import('../../routes/KaiRoutes.js');
    const app = Fastify();
    registerKaiRoutes(app, {
      userProfileService: { ensureSessionContext: mockEnsureSessionContext } as any,
      whatsAppRouter: {} as any,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/create-conversation-session',
      payload: { aid: 'aid123', uid: 'uid123', wid: 'aid123' },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.session_id).toBe('123_abc');
    expect(body.messages).toEqual([]);
    expect(body.active).toBe(true);
    expect(body.title).toBeNull();
  });

  it('returns 400 for missing required fields', async () => {
    const { registerKaiRoutes } = await import('../../routes/KaiRoutes.js');
    const app = Fastify();
    registerKaiRoutes(app, {
      userProfileService: {} as any,
      whatsAppRouter: {} as any,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/create-conversation-session',
      payload: { aid: 'aid123' }, // missing uid and wid
    });

    expect(res.statusCode).toBe(400);
  });
});
```

**Step 2:** Run test → FAIL.

**Step 3: Implement `KaiController.ts`**

```typescript
// src/presentation/web/controllers/KaiController.ts
import type { FastifyRequest, FastifyReply } from 'fastify';
import { ZodError } from 'zod';
import {
  CreateSessionBodySchema,
  ValidatePhoneBodySchema,
  KaiBodySchema,
} from './schemas/kaiSchemas.js';
import type { UserProfileService } from '../../../infrastructure/persistence/services/UserProfileService.js';
import type { WhatsAppRouter } from '../../../infrastructure/messaging/WhatsAppRouter.js';
import { KyteAuthClient } from '../../../infrastructure/external/clients/auth/KyteAuthClient.js';
import { mapAuthSubscriptionToPayload } from '../../../infrastructure/external/clients/auth/subscriptionMapper.js';
import { CacheService } from '../../../infrastructure/persistence/services/CacheService.js';
import { createLogger } from '../../../shared/utils/logging.js';

const logger = createLogger('KaiController');

export class KaiController {
  private readonly kyteAuthClient: KyteAuthClient;

  constructor(
    private readonly userProfileService: UserProfileService,
    private readonly whatsAppRouter: WhatsAppRouter,
  ) {
    this.kyteAuthClient = new KyteAuthClient();
  }

  async createConversationSession(request: FastifyRequest, reply: FastifyReply) {
    const body = CreateSessionBodySchema.parse(request.body);
    const session = await this.userProfileService.ensureSessionContext(body.wid);
    return reply.send({
      _id: `mb_${(session as any).sessionId}_0001`,
      session_id: (session as any).sessionId,
      messages: [],
      active: true,
      title: null,
    });
  }

  // validatePhone, kai — implemented in subsequent tasks
}
```

**Step 4: Implement `KaiRoutes.ts`**

```typescript
// src/presentation/web/routes/KaiRoutes.ts
import type { FastifyInstance } from 'fastify';
import { KaiController } from '../controllers/KaiController.js';
import type { UserProfileService } from '../../../infrastructure/persistence/services/UserProfileService.js';
import type { WhatsAppRouter } from '../../../infrastructure/messaging/WhatsAppRouter.js';

export interface KaiRouteDeps {
  userProfileService: UserProfileService;
  whatsAppRouter: WhatsAppRouter;
}

export function registerKaiRoutes(fastify: FastifyInstance, deps: KaiRouteDeps): void {
  const controller = new KaiController(deps.userProfileService, deps.whatsAppRouter);

  fastify.post('/create-conversation-session', (req, reply) =>
    controller.createConversationSession(req, reply)
  );

  // Routes added in subsequent tasks:
  // fastify.post('/kai/validate-phone', ...)
  // fastify.post('/kai', ...)
}
```

**Step 5: Register in `server.ts`**

In `setupServer()`, after the WhatsApp routes block and inside the `if (!routesRegistered)` guard:

```typescript
import { registerKaiRoutes } from './presentation/web/routes/KaiRoutes.js';

// Inside if (!routesRegistered):
const whatsAppRouter = whatsAppController.getRouter(); // or however the router is accessed
registerKaiRoutes(server, {
  userProfileService,
  whatsAppRouter,
});
```

**Note:** Verify how `WhatsAppRouter` is obtained. If it's on `whatsAppController`, check the controller for a getter. If not, construct one: `new WhatsAppRouter(userProfileService)`. The WhatsAppRouter is already constructed in `WhatsAppController` — find the reference.

**Step 6:** Run tests → PASS.

**Step 7: Commit**

---

### Task 10: `POST /kai/validate-phone`

**Files:**
- Modify: `src/presentation/web/controllers/KaiController.ts`
- Modify: `src/presentation/web/routes/KaiRoutes.ts`
- Create: `src/presentation/web/controllers/__tests__/KaiController.validatePhone.test.ts`

**Critical fixes from review:**
1. **`is_owner` derived from `uid === account.ownerUid`**, NOT from `wid === phone`.
2. **`save_to_bank` implemented**: If `save_to_bank: true` AND `is_owner: true`, update the user's profile `identities` array to include the phone number (best-effort, don't fail the response on error).
3. **Zod errors return 400** (handled by Fastify error handler from Task 8).
4. **API errors return 503**, not caught-everything-as-503.

**Step 1: Write the failing tests**

```typescript
// src/presentation/web/controllers/__tests__/KaiController.validatePhone.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';

const mockFindUser = vi.fn();
const mockGetUserByWid = vi.fn();

vi.mock('../../../../infrastructure/external/clients/auth/KyteAuthClient.js', () => ({
  KyteAuthClient: vi.fn().mockImplementation(() => ({
    findUser: mockFindUser,
    getUserByWid: mockGetUserByWid,
  })),
}));

const mockPutProfile = vi.fn();
vi.mock('../../../../infrastructure/external/clients/profile/UserProfileApiClient.js', () => ({
  userProfileApiClient: { putProfile: mockPutProfile },
}));

describe('POST /kai/validate-phone', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  async function buildApp() {
    const { registerKaiRoutes } = await import('../../routes/KaiRoutes.js');
    const app = Fastify();
    registerKaiRoutes(app, {
      userProfileService: {} as any,
      whatsAppRouter: {} as any,
    });
    return app;
  }

  it('returns found: true with plan info and correct is_owner for account owner', async () => {
    mockFindUser.mockResolvedValue({ confirm: true, wid: '+5551999998888' });
    mockGetUserByWid.mockResolvedValue({
      uid: 'uid123', wid: '5551999998888', email: 'user@test.com',
      account: { _id: 'aid123', ownerUid: 'uid123', active: true },
      subscription: { plan: 'pro', status: 'paid' },
    });

    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/kai/validate-phone',
      payload: { phone: '+5551999998888' },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.found).toBe(true);
    expect(body.aid).toBe('aid123');
    expect(body.uid).toBe('uid123');
    expect(body.is_owner).toBe(true); // uid === ownerUid
    expect(body.plan).toBe('pro');
  });

  it('returns is_owner: false when uid !== ownerUid (employee)', async () => {
    mockFindUser.mockResolvedValue({ confirm: true, wid: '+5551999998888' });
    mockGetUserByWid.mockResolvedValue({
      uid: 'employee-uid', wid: '5551999998888', email: 'emp@test.com',
      account: { _id: 'aid123', ownerUid: 'owner-uid', active: true },
      subscription: { plan: 'pro', status: 'paid' },
    });

    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/kai/validate-phone',
      payload: { phone: '+5551999998888' },
    });

    const body = JSON.parse(res.body);
    expect(body.is_owner).toBe(false);
  });

  it('returns found: false when phone is not registered', async () => {
    mockFindUser.mockResolvedValue({ confirm: false });

    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/kai/validate-phone',
      payload: { phone: '+5551000000000' },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.found).toBe(false);
    expect(body.aid).toBeNull();
    expect(body.is_owner).toBe(false);
  });

  it('calls putProfile when save_to_bank: true and is_owner: true', async () => {
    mockFindUser.mockResolvedValue({ confirm: true, wid: '+5551999998888' });
    mockGetUserByWid.mockResolvedValue({
      uid: 'uid123', wid: '5551999998888', email: 'user@test.com',
      account: { _id: 'aid123', ownerUid: 'uid123' },
      subscription: { plan: 'pro', status: 'paid' },
    });
    mockPutProfile.mockResolvedValue({});

    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/kai/validate-phone',
      payload: { phone: '+5551999998888', save_to_bank: true },
    });

    const body = JSON.parse(res.body);
    expect(body.found).toBe(true);
    expect(body.saved_to_bank).toBe(true);
    expect(mockPutProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        wid: '+5551999998888',
        identities: expect.arrayContaining(['+5551999998888']),
      })
    );
  });

  it('does NOT call putProfile when save_to_bank: true but is_owner: false', async () => {
    mockFindUser.mockResolvedValue({ confirm: true, wid: '+5551999998888' });
    mockGetUserByWid.mockResolvedValue({
      uid: 'employee-uid', wid: '5551999998888', email: 'emp@test.com',
      account: { _id: 'aid123', ownerUid: 'owner-uid' },
      subscription: { plan: 'pro', status: 'paid' },
    });

    const app = await buildApp();
    await app.inject({
      method: 'POST',
      url: '/kai/validate-phone',
      payload: { phone: '+5551999998888', save_to_bank: true },
    });

    expect(mockPutProfile).not.toHaveBeenCalled();
  });

  it('returns 503 on API failure', async () => {
    mockFindUser.mockRejectedValue(new Error('network error'));

    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/kai/validate-phone',
      payload: { phone: '+5551999998888' },
    });

    expect(res.statusCode).toBe(503);
  });
});
```

**Step 2:** Run tests → FAIL.

**Step 3: Implement `validatePhone` in `KaiController.ts`**

```typescript
// Add to KaiController class:
async validatePhone(request: FastifyRequest, reply: FastifyReply) {
  const { phone, save_to_bank } = ValidatePhoneBodySchema.parse(request.body);

  try {
    const found = await this.kyteAuthClient.findUser({ wid: phone });

    if (!found.confirm || !found.wid) {
      return reply.send({
        found: false,
        aid: null,
        uid: null,
        email: null,
        is_owner: false,
        plan: null,
        plan_status: null,
        saved_to_bank: null,
        message: 'No account found for this phone number.',
      });
    }

    const user = await this.kyteAuthClient.getUserByWid(found.wid);
    const isOwner = user.uid === user.account.ownerUid;

    // save_to_bank: if requested and user is owner, persist phone to profile
    let savedToBank: boolean | null = null;
    if (save_to_bank && isOwner) {
      try {
        await userProfileApiClient.putProfile({
          aid: user.account._id,
          uid: user.uid,
          wid: phone,
          identities: [phone, user.email].filter(Boolean),
        });
        savedToBank = true;
      } catch (err) {
        logger.error('save_to_bank failed (best-effort)', err as Error, { phone });
        savedToBank = false;
      }
    }

    return reply.send({
      found: true,
      aid: user.account._id,
      uid: user.uid,
      email: user.email,
      is_owner: isOwner,
      plan: user.subscription.plan,
      plan_status: user.subscription.status,
      saved_to_bank: savedToBank,
      message: null,
    });
  } catch (err) {
    logger.error('validate-phone failed', err as Error, { phone });
    return reply.status(503).send({ error: 'service_unavailable' });
  }
}
```

**Note:** Import `userProfileApiClient` from the singleton export:
```typescript
import { userProfileApiClient } from '../../../infrastructure/external/clients/profile/UserProfileApiClient.js';
```

**Step 4:** Add route to `KaiRoutes.ts`:
```typescript
fastify.post('/kai/validate-phone', (req, reply) =>
  controller.validatePhone(req, reply)
);
```

**Step 5:** Run tests → PASS.

**Step 6: Commit**

---

### Task 11: `POST /kai` — send a message to the assistant

**Files:**
- Modify: `src/presentation/web/controllers/KaiController.ts`
- Modify: `src/presentation/web/routes/KaiRoutes.ts`
- Create: `src/presentation/web/controllers/__tests__/KaiController.kai.test.ts`

**Background:** Accepts `{ phone, question }`. Resolves the phone to a Kyte account via `KyteAuthClient`, builds `AppRunContext`, routes through `WhatsAppRouter.processMessage()`. Returns `{ response, agent, found }`.

Per `new-endpoints.md`:
- `found: true` → Router decides between Data Agent and Growth Agent
- `found: false` → Only Growth Agent responds (onboarding, no store data access)

**Why use `WhatsAppRouter.processMessage`:** The router handles profile loading, language resolution, `AppRunContext` building/validation, Langfuse tracing, and error fallbacks. Reusing it ensures the `/kai` endpoint behaves identically to the WhatsApp webhook flow.

**Step 1: Write the failing tests**

```typescript
// src/presentation/web/controllers/__tests__/KaiController.kai.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';

const mockFindUser = vi.fn();
const mockGetUserByWid = vi.fn();

vi.mock('../../../../infrastructure/external/clients/auth/KyteAuthClient.js', () => ({
  KyteAuthClient: vi.fn().mockImplementation(() => ({
    findUser: mockFindUser,
    getUserByWid: mockGetUserByWid,
  })),
}));

describe('POST /kai', () => {
  beforeEach(() => vi.clearAllMocks());

  async function buildApp(routerOverrides?: Record<string, unknown>) {
    const { registerKaiRoutes } = await import('../../routes/KaiRoutes.js');
    const app = Fastify();
    registerKaiRoutes(app, {
      userProfileService: {
        getUserProfile: vi.fn().mockResolvedValue(null),
        ensureSessionId: vi.fn().mockResolvedValue('session-1'),
        ensureSessionContext: vi.fn().mockResolvedValue({ sessionId: 'session-1' }),
        loadConversationThread: vi.fn().mockResolvedValue([]),
        saveConversationThread: vi.fn().mockResolvedValue(undefined),
      } as any,
      whatsAppRouter: {
        processMessage: vi.fn().mockResolvedValue({
          response: 'Sua loja possui 1 produto.',
          agentId: 'portfolio-manager',
          confidence: 0.9,
        }),
        ...routerOverrides,
      } as any,
    });
    return app;
  }

  it('returns response with found: true for registered phone', async () => {
    mockFindUser.mockResolvedValue({ confirm: true, wid: '5551999998888' });
    mockGetUserByWid.mockResolvedValue({
      uid: 'uid123', wid: '5551999998888', email: 'user@test.com',
      account: { _id: 'aid123', ownerUid: 'uid123' },
      subscription: { plan: 'pro', status: 'paid' },
    });

    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/kai',
      payload: { phone: '5551999998888', question: 'Quantos produtos tenho?' },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.response).toBe('Sua loja possui 1 produto.');
    expect(body.found).toBe(true);
    expect(body.agent).toBeDefined();
  });

  it('returns response with found: false for unregistered phone', async () => {
    mockFindUser.mockResolvedValue({ confirm: false });

    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/kai',
      payload: { phone: '5551000000000', question: 'Como faço um pedido?' },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.found).toBe(false);
    expect(body.response).toBeDefined();
  });

  it('returns 400 for missing required fields', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/kai',
      payload: { question: 'Test' }, // missing phone
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 503 on agent failure', async () => {
    mockFindUser.mockResolvedValue({ confirm: false });
    const app = await buildApp({
      processMessage: vi.fn().mockRejectedValue(new Error('agent timeout')),
    });

    const res = await app.inject({
      method: 'POST',
      url: '/kai',
      payload: { phone: '5551999998888', question: 'Test' },
    });
    expect(res.statusCode).toBe(503);
  });
});
```

**Step 2:** Run tests → FAIL.

**Step 3: Implement the `/kai` handler in `KaiController`**

```typescript
// Add to KaiController class:
async kai(request: FastifyRequest, reply: FastifyReply) {
  const { phone, question } = KaiBodySchema.parse(request.body);

  try {
    // Resolve phone to Kyte account
    let found = false;
    const context: Record<string, unknown> = {
      cache: CacheService.getInstance(),
      requestId: `kai-${Date.now()}`,
    };

    try {
      const findResult = await this.kyteAuthClient.findUser({ wid: phone });
      if (findResult.confirm && findResult.wid) {
        const user = await this.kyteAuthClient.getUserByWid(findResult.wid);
        found = true;
        context.aid = user.account._id;
        context.uid = user.uid;
        context.userProfile = {
          kyte_user: true,
          aid: user.account._id,
          uid: user.uid,
          wid: phone,
          subscription: {
            plan: user.subscription.plan,
            status: user.subscription.status,
          },
        };
      }
    } catch {
      // Auth API error — proceed as not-found
    }

    const result = await this.whatsAppRouter.processMessage(
      question,
      phone,
      context,
    );

    return reply.send({
      response: result.response,
      agent: result.agentId,
      found,
    });
  } catch (err) {
    logger.error('/kai handler failed', err as Error, { phone });
    return reply.status(503).send({ error: 'service_unavailable' });
  }
}
```

**Step 4:** Add route:
```typescript
fastify.post('/kai', (req, reply) => controller.kai(req, reply));
```

**Step 5:** Run tests → PASS.

**Step 6: Commit**

---

## Phase 4: Integration & Verification

### Task 12: Full regression + integration smoke tests

**No new files.** Verification only.

**Step 1: Run full test suite**

```bash
npx vitest run
```

All tests must pass. Zero regressions.

**Step 2: Start server in dev**

```bash
pnpm run dev
```

**Step 3: Smoke test validate-phone**

```bash
curl -X POST http://localhost:3000/kai/validate-phone \
  -H "Content-Type: application/json" \
  -d '{"phone": "5551998951146"}'
# Expected: { found: true|false, aid, uid, is_owner, plan, plan_status, ... }
```

**Step 4: Smoke test create-session**

```bash
curl -X POST http://localhost:3000/create-conversation-session \
  -H "Content-Type: application/json" \
  -d '{"aid": "test-aid", "uid": "test-uid", "wid": "test-aid"}'
# Expected: { _id: "mb_...", session_id: "...", messages: [], active: true, title: null }
```

**Step 5: Smoke test /kai**

```bash
curl -X POST http://localhost:3000/kai \
  -H "Content-Type: application/json" \
  -d '{"phone": "5551998951146", "question": "Quantos produtos tenho?"}'
# Expected: { response: "...", agent: "...", found: true|false }
```

**Step 7: Test connectKyteAccount in WhatsApp dev flow**

With a real test phone:
1. Trigger an execution tool → confirm `{ gated: true, reason: 'no_account' }`
2. Agent calls `connect_kyte_account` with email
3. Profile merge succeeds (no 422 in logs)
4. Subsequent tool call proceeds

**Step 8: Test Scenario C (login link) flow**

1. Use a phone with an existing Kyte account that hasn't been merged
2. Confirm login link is returned with correct redirect URL
3. Click link → complete login → confirm redirect to WhatsApp with `kyte_connected`
4. Confirm tool completes the merge

**Step 9: Verify validate-phone with Zod error**

```bash
curl -X POST http://localhost:3000/kai/validate-phone \
  -H "Content-Type: application/json" \
  -d '{}'
# Expected: 400 { error: { code: "VALIDATION_ERROR", message: "Invalid request body", details: [...] } }
```

**Step 10: Commit**

```bash
git add -A
git commit -m "chore: verified auth + new endpoints integration in dev"
```

---

## Environment Variables Summary

Add to `.env` for development:

```
KYTE_AUTH_API_URL=https://kyte-api.kyte.site/api/auth
KYTE_SERVER_KEY=<get from backend team>
KYTE_ADMIN_EMAIL=kai@kyte.com
KAI_WHATSAPP_NUMBER=19894445983
```

---

## Files Created / Modified

```
Created:
  src/infrastructure/external/clients/auth/KyteAuthClient.ts
  src/infrastructure/external/clients/auth/__tests__/KyteAuthClient.test.ts
  src/infrastructure/external/clients/auth/subscriptionMapper.ts
  src/infrastructure/external/clients/auth/__tests__/subscriptionMapper.test.ts
  src/infrastructure/persistence/services/KyteCapabilityService.ts
  src/infrastructure/persistence/services/__tests__/KyteCapabilityService.test.ts
  src/tools/shared/connectKyteAccount.tool.ts
  src/tools/shared/__tests__/connectKyteAccount.tool.test.ts
  src/presentation/web/routes/KaiRoutes.ts
  src/presentation/web/controllers/KaiController.ts
  src/presentation/web/controllers/schemas/kaiSchemas.ts
  src/presentation/web/controllers/schemas/__tests__/kaiSchemas.test.ts
  src/presentation/web/controllers/__tests__/KaiController.createSession.test.ts
  src/presentation/web/controllers/__tests__/KaiController.validatePhone.test.ts
  src/presentation/web/controllers/__tests__/KaiController.kai.test.ts
  src/shared/config/__tests__/config.kyteAuth.test.ts
  src/shared/types/__tests__/AppRunContext.requestPlan.test.ts

Modified:
  src/shared/config/config.ts                    — add kyteAuth block
  src/shared/types/AppRunContext.ts              — add requestPlan/requestPlanStatus
  src/agents/expertise/KyteSupportAgent.ts       — add tool + prompt rules
  src/agents/prompts/kyte_support.ts             — add connect_kyte_account instructions
  src/tools/expertise/index.ts                   — export connectKyteAccountTool
  src/server.ts                                  — register KaiRoutes, add ZodError handler
```

---

## Issues resolved from review

| # | Issue | Resolution |
|---|-------|------------|
| 1 | Route prefix `/kai/kai` collision | Routes registered at canonical paths — no shared prefix |
| 2 | `is_owner` always true | Derived from `uid === account.ownerUid` |
| 3 | SSE test with `inject()` | No SSE — `/kai` is synchronous JSON, uses standard `inject()` |
| 4 | Cache optional chaining | All cache calls use `ctx.cache?.method?.()` |
| 5 | Missing `tolerance` in plan_status enum | Added to `AgnoBodySchema` and `AppRunContextSchema` |
| 6 | `save_to_bank` not implemented | Full implementation with `putProfile` call |
| 7 | Test syntax error (async beforeEach) | Fixed mock patterns with proper async/await |
| 8 | Zod errors return 500 | Fastify error handler catches `ZodError` → 400 |
| 9 | KyteAuthClient not injected | Instantiated in `KaiController` constructor |
| 10 | Session ID conflict | Reuses `UserProfileService.ensureSessionId()` |
| 11 | Singleton vs per-call unclear | `KyteAuthClient` is module-level singleton in tool, constructor-level in controller |
| 12 | Email required for kyte_connected | Email is optional (`z.string().email().optional()`) |
| 13 | Missing advisory lock | `kyteAuthLock:{wid}` with 60s TTL via `cache.has/set` |
| 14 | No Langfuse tracing | Routes through `WhatsAppRouter.processMessage()` which already traces |

