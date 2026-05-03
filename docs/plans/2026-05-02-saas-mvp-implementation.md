# SaaS MVP Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Convert Kai from a Kyte-specific WhatsApp assistant to a multi-tenant B2B SaaS platform where any business can deploy a configurable AI agent on their WhatsApp number.

**Architecture:** Remove all Kyte coupling; add Supabase (PostgreSQL + Prisma) as the persistence layer; introduce a `tenantId`-scoped identity model; expose an admin REST API for tenant config, conversation inbox, skill management, and human takeover.

**Tech Stack:** Fastify, OpenAI Agents SDK, Supabase (PostgreSQL), Prisma ORM, Vitest, TypeScript, WhatsApp Cloud API

---

## Phase 1 — Kyte Decoupling

### Task 1: Delete Kyte-specific directories

**Files:**
- Delete: `src/agents/kyte/` (entire directory)
- Delete: `src/infrastructure/external/clients/auth/` (entire directory)
- Delete: `src/agents/skills/builtin/kyte/` (entire directory)
- Delete: `src/tools/shared/connectKyteAccount.tool.ts`
- Delete: `src/tools/shared/getKyteUpgradeLink.tool.ts`
- Delete: `src/tools/shared/searchKyteDocs.tool.ts`
- Delete: `src/tools/shared/getKytePrice.tool.ts`
- Delete: `src/tools/shared/suggestKyte.tool.ts`
- Delete: `src/tools/kyte/` (entire directory)
- Delete: `src/agents/contracts/content/kyte-connected.mandate.md`
- Delete: `src/agents/contracts/content/kyte-unconnected.mandate.md`
- Delete: `src/agents/contracts/content/kyte-post-connect.mandate.md`
- Delete: `src/agents/contracts/kyteGate.contract.ts`
- Delete: `src/agents/contracts/postConnect.contract.ts`
- Delete: `src/infrastructure/persistence/services/KyteCapabilityService.ts`
- Delete: `src/infrastructure/persistence/services/ProfileFeatureFlags.ts`

**Step 1: Delete the directories and files**

```bash
rm -rf src/agents/kyte
rm -rf src/infrastructure/external/clients/auth
rm -rf src/agents/skills/builtin/kyte
rm -rf src/tools/kyte
rm -f src/tools/shared/connectKyteAccount.tool.ts
rm -f src/tools/shared/getKyteUpgradeLink.tool.ts
rm -f src/tools/shared/searchKyteDocs.tool.ts
rm -f src/tools/shared/getKytePrice.tool.ts
rm -f src/tools/shared/suggestKyte.tool.ts
rm -f src/agents/contracts/content/kyte-connected.mandate.md
rm -f src/agents/contracts/content/kyte-unconnected.mandate.md
rm -f src/agents/contracts/content/kyte-post-connect.mandate.md
rm -f src/agents/contracts/kyteGate.contract.ts
rm -f src/agents/contracts/postConnect.contract.ts
rm -f src/infrastructure/persistence/services/KyteCapabilityService.ts
rm -f src/infrastructure/persistence/services/ProfileFeatureFlags.ts
```

**Step 2: Run type-check to see all broken imports**

```bash
pnpm run type-check 2>&1 | grep "error TS" | grep -oP "src/[^(]+" | sort -u
```

Expected: list of files that import deleted modules.

**Step 3: Commit deletions before fixing imports**

```bash
git add -A
git commit -m "chore: delete Kyte-specific directories and files"
```

---

### Task 2: Remove Kyte references from AppRunContext

**Files:**
- Modify: `src/shared/types/AppRunContext.ts`
- Modify: `src/shared/types/identity/Identity.ts`

**Step 1: Read the current file**

Read `src/shared/types/AppRunContext.ts` in full.

**Step 2: Remove Kyte-specific fields**

In `AppRunContext.ts`:
- Remove the `kyteFeatureGate` field from `AppRunContextSchema` and the `AppRunContext` type
- Remove the import of `KyteFeatureGate` from `'../../agents/kyte/KyteGateResolver.js'`
- Remove `requireAid`, `getAid` exports (aid is going away)
- Remove `pendingUserIntent` field (was Kyte post-connect state)
- Keep `wid`, `userId`, `sessionId`, `preferences`, `flags`, `metadata`, `cache`, `userProfileService`

**Step 3: Run type-check**

```bash
pnpm run type-check 2>&1 | grep "error TS"
```

**Step 4: Commit**

```bash
git add src/shared/types/AppRunContext.ts src/shared/types/identity/Identity.ts
git commit -m "refactor: remove Kyte identity fields from AppRunContext"
```

---

### Task 3: Remove Kyte references from BuiltinSkillRegistry

**Files:**
- Modify: `src/agents/skills/BuiltinSkillRegistry.ts`

**Step 1: Read the file**

Read `src/agents/skills/BuiltinSkillRegistry.ts`.

**Step 2: Remove Kyte and Specialist imports**

Remove:
- `import { KYTE_BUILTIN_SKILLS } from './builtin/kyte/index.js';`
- `import { SPECIALIST_BUILTIN_SKILLS } from './builtin/specialists/index.js';`
- Remove both from the `freezeBuiltinSkills([...])` call

Keep:
- `HEARTBEAT_BUILTIN_SKILLS`
- `OPERATOR_BUILTIN_SKILLS`

**Step 3: Delete specialist skills directory**

```bash
rm -rf src/agents/skills/builtin/specialists
```

**Step 4: Run type-check**

```bash
pnpm run type-check 2>&1 | grep "error TS"
```

**Step 5: Commit**

```bash
git add -A
git commit -m "refactor: remove Kyte and specialist builtin skills from registry"
```

---

### Task 4: Remove Kyte references from PortfolioAgent

**Files:**
- Modify: `src/agents/PortfolioAgent.ts`

**Step 1: Read the file**

Read `src/agents/PortfolioAgent.ts` in full.

**Step 2: Remove Kyte-specific code**

- Remove `import { buildKyteGateContract } from './contracts/kyteGate.contract.js'`
- Remove `kyteFeatureGate` from all interfaces (`PreparedSession`, etc.)
- Remove `buildKyteGateContract(...)` call in contract assembly (around line 1387)
- Remove `resolveAccessUrl` method and all `aid`-based access URL logic
- Remove `resolveTenantScope` method (returns `{ aid, uid, wid }`) — replace with `{ wid }` only
- Remove `pendingUserIntent` Kyte gate references
- In `buildSoulContract` call (line ~1378): persona is currently hardcoded `'Kai'` — keep as-is for now (Task 12 makes it tenant-configurable)

**Step 3: Run type-check**

```bash
pnpm run type-check 2>&1 | grep "error TS"
```

**Step 4: Fix any remaining type errors from Kyte removal**

Work through each error file by file.

**Step 5: Run tests**

```bash
pnpm run test 2>&1 | tail -20
```

**Step 6: Commit**

```bash
git add src/agents/PortfolioAgent.ts
git commit -m "refactor: remove Kyte gate, aid/uid identity, and access URL logic from PortfolioAgent"
```

---

### Task 5: Remove Kyte references from WhatsAppRouter and tools

**Files:**
- Modify: `src/infrastructure/messaging/WhatsAppRouter.ts`
- Modify: `src/tools/portfolio/index.ts` (remove Kyte tool exports)
- Modify: `src/tools/portfolio/exposurePolicy.ts` (remove Kyte tool entries)
- Modify: any remaining files with Kyte imports (find via type-check output)

**Step 1: Read each file before editing**

Read `src/infrastructure/messaging/WhatsAppRouter.ts`.

**Step 2: Remove `aid`/`uid` from WhatsAppRouter**

In `buildIngress()`: remove `aid` and `uid` fields. The router now builds context with `wid` only (tenantId comes in Phase 4).

**Step 3: Grep for remaining Kyte imports**

```bash
grep -rn "kyte\|Kyte\|KyteAuth\|kyteGate\|KyteGate\|aid.*=\|\.aid\b\|requireAid\|getAid" src/ --include="*.ts" | grep -v "__tests__" | grep -v "node_modules"
```

**Step 4: Fix each file shown in grep output**

For each file, read it, remove the Kyte reference, and save.

**Step 5: Run type-check and tests**

```bash
pnpm run type-check 2>&1 | grep "error TS"
pnpm run test 2>&1 | tail -20
```

**Step 6: Commit**

```bash
git add -A
git commit -m "refactor: remove all remaining Kyte references from router and tools"
```

---

## Phase 2 — Supabase + Prisma Setup

### Task 6: Install Prisma and Supabase client

**Step 1: Install dependencies**

```bash
pnpm add @prisma/client @supabase/supabase-js
pnpm add -D prisma
```

**Step 2: Initialize Prisma**

```bash
pnpm exec prisma init --datasource-provider postgresql
```

This creates `prisma/schema.prisma` and adds `DATABASE_URL` to `.env`.

**Step 3: Update `.env.example`**

Add these entries (do not commit actual values):
```
DATABASE_URL="postgresql://..."
SUPABASE_URL="https://..."
SUPABASE_SERVICE_ROLE_KEY="..."
SUPABASE_ANON_KEY="..."
```

**Step 4: Commit scaffold**

```bash
git add prisma/ src/lib/ .env.example
git commit -m "chore: add Prisma and Supabase client dependencies"
```

---

### Task 7: Define Prisma schema

**Files:**
- Modify: `prisma/schema.prisma`

**Step 1: Write the full schema**

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model Tenant {
  id              String   @id @default(cuid())
  phoneNumberId   String   @unique
  whatsappNumber  String
  businessName    String
  businessType    String   @default("other")
  language        String   @default("en")
  tone            String   @default("friendly and professional")
  activeSkills    String[]
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  profiles    UserProfile[]
  skills      Skill[]
  takeovers   Takeover[]
}

model UserProfile {
  id          String   @id @default(cuid())
  tenantId    String
  wid         String
  sessionId   String?
  business    Json?
  preferences Json?
  progress    Json?
  meta        Json?
  active      Boolean  @default(true)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  tenant      Tenant   @relation(fields: [tenantId], references: [id])

  @@unique([tenantId, wid])
}

model ConversationMessage {
  id          String   @id @default(cuid())
  tenantId    String
  wid         String
  role        String   // "user" | "assistant" | "operator" | "system"
  content     String
  createdAt   DateTime @default(now())

  @@index([tenantId, wid, createdAt])
}

model Skill {
  id          String   @id @default(cuid())
  tenantId    String
  name        String
  description String?
  triggers    String[]
  mandate     String
  status      String   @default("draft")  // "draft" | "published"
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  tenant      Tenant   @relation(fields: [tenantId], references: [id])

  @@index([tenantId, status])
}

model HeartbeatRule {
  id          String   @id @default(cuid())
  tenantId    String
  wid         String
  cronExpr    String
  message     String
  active      Boolean  @default(true)
  createdAt   DateTime @default(now())

  @@index([tenantId, wid])
}

model Takeover {
  id          String   @id @default(cuid())
  tenantId    String
  wid         String
  active      Boolean  @default(true)
  activatedAt DateTime @default(now())

  tenant      Tenant   @relation(fields: [tenantId], references: [id])

  @@unique([tenantId, wid])
}
```

**Step 2: Generate the Prisma client**

```bash
pnpm exec prisma generate
```

Expected: `✔ Generated Prisma Client`

**Step 3: Commit**

```bash
git add prisma/schema.prisma
git commit -m "feat: define Prisma schema for multi-tenant SaaS"
```

---

### Task 8: Create Prisma client singleton

**Files:**
- Create: `src/infrastructure/db/prisma.ts`

**Step 1: Write the singleton**

```typescript
import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['query', 'warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
```

**Step 2: Create Supabase admin client**

Create `src/infrastructure/db/supabase.ts`:

```typescript
import { createClient } from '@supabase/supabase-js';
import { config } from '../../shared/config/config.js';

export const supabaseAdmin = createClient(
  config.supabase.url,
  config.supabase.serviceRoleKey,
);
```

**Step 3: Add Supabase fields to config**

Read `src/shared/config/config.ts`. Add:

```typescript
supabase: {
  url: process.env.SUPABASE_URL ?? '',
  serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
  anonKey: process.env.SUPABASE_ANON_KEY ?? '',
},
```

**Step 4: Run type-check**

```bash
pnpm run type-check 2>&1 | grep "error TS"
```

**Step 5: Commit**

```bash
git add src/infrastructure/db/
git commit -m "feat: add Prisma client singleton and Supabase admin client"
```

---

## Phase 3 — Data Layer Migration

### Task 9: Create TenantRepository

**Files:**
- Create: `src/infrastructure/persistence/repositories/TenantRepository.ts`
- Create: `src/__tests__/repositories/TenantRepository.spec.ts`

**Step 1: Write the failing test**

```typescript
// src/__tests__/repositories/TenantRepository.spec.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TenantRepository } from '../../infrastructure/persistence/repositories/TenantRepository.js';

const mockPrisma = {
  tenant: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
};

vi.mock('../../infrastructure/db/prisma.js', () => ({ prisma: mockPrisma }));

describe('TenantRepository', () => {
  let repo: TenantRepository;

  beforeEach(() => {
    repo = new TenantRepository();
    vi.clearAllMocks();
  });

  it('findByPhoneNumberId returns null when not found', async () => {
    mockPrisma.tenant.findUnique.mockResolvedValue(null);
    const result = await repo.findByPhoneNumberId('unknown');
    expect(result).toBeNull();
  });

  it('findByPhoneNumberId returns tenant when found', async () => {
    const tenant = { id: 't_1', phoneNumberId: 'pn_1', businessName: 'Test Co' };
    mockPrisma.tenant.findUnique.mockResolvedValue(tenant);
    const result = await repo.findByPhoneNumberId('pn_1');
    expect(result).toEqual(tenant);
  });

  it('create stores and returns tenant', async () => {
    const input = { phoneNumberId: 'pn_2', whatsappNumber: '5511999999999', businessName: 'Acme' };
    const stored = { id: 't_2', ...input, businessType: 'other', language: 'en', tone: 'friendly and professional', activeSkills: [], createdAt: new Date(), updatedAt: new Date() };
    mockPrisma.tenant.create.mockResolvedValue(stored);
    const result = await repo.create(input);
    expect(result.id).toBe('t_2');
  });
});
```

**Step 2: Run test to verify it fails**

```bash
pnpm run test src/__tests__/repositories/TenantRepository.spec.ts 2>&1 | tail -10
```

Expected: FAIL — module not found.

**Step 3: Write the implementation**

```typescript
// src/infrastructure/persistence/repositories/TenantRepository.ts
import { prisma } from '../../db/prisma.js';
import type { Tenant } from '@prisma/client';

export interface CreateTenantInput {
  phoneNumberId: string;
  whatsappNumber: string;
  businessName: string;
  businessType?: string;
  language?: string;
  tone?: string;
  activeSkills?: string[];
}

export class TenantRepository {
  async findByPhoneNumberId(phoneNumberId: string): Promise<Tenant | null> {
    return prisma.tenant.findUnique({ where: { phoneNumberId } });
  }

  async findById(id: string): Promise<Tenant | null> {
    return prisma.tenant.findUnique({ where: { id } });
  }

  async create(input: CreateTenantInput): Promise<Tenant> {
    return prisma.tenant.create({
      data: {
        phoneNumberId: input.phoneNumberId,
        whatsappNumber: input.whatsappNumber,
        businessName: input.businessName,
        businessType: input.businessType ?? 'other',
        language: input.language ?? 'en',
        tone: input.tone ?? 'friendly and professional',
        activeSkills: input.activeSkills ?? [],
      },
    });
  }

  async update(id: string, data: Partial<Omit<CreateTenantInput, 'phoneNumberId' | 'whatsappNumber'>>): Promise<Tenant> {
    return prisma.tenant.update({ where: { id }, data });
  }
}

export const tenantRepository = new TenantRepository();
```

**Step 4: Run test to verify it passes**

```bash
pnpm run test src/__tests__/repositories/TenantRepository.spec.ts 2>&1 | tail -10
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/infrastructure/persistence/repositories/TenantRepository.ts src/__tests__/repositories/TenantRepository.spec.ts
git commit -m "feat: add TenantRepository with Prisma"
```

---

### Task 10: Migrate UserProfileRepository to Prisma

**Files:**
- Modify: `src/infrastructure/persistence/services/UserProfileRepository.ts`
- Create: `src/__tests__/repositories/UserProfileRepository.prisma.spec.ts`

**Step 1: Read current UserProfileRepository**

Read `src/infrastructure/persistence/services/UserProfileRepository.ts` in full.

**Step 2: Write failing test for Prisma-backed repo**

```typescript
// src/__tests__/repositories/UserProfileRepository.prisma.spec.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UserProfileRepository } from '../../infrastructure/persistence/services/UserProfileRepository.js';

const mockPrisma = {
  userProfile: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
    update: vi.fn(),
  },
};
vi.mock('../../infrastructure/db/prisma.js', () => ({ prisma: mockPrisma }));

describe('UserProfileRepository (Prisma)', () => {
  let repo: UserProfileRepository;

  beforeEach(() => {
    repo = new UserProfileRepository();
    vi.clearAllMocks();
  });

  it('getUserProfile returns null when not found', async () => {
    mockPrisma.userProfile.findUnique.mockResolvedValue(null);
    const result = await repo.getUserProfile('t_1', '5511999999');
    expect(result).toBeNull();
  });

  it('getUserProfile returns mapped profile when found', async () => {
    mockPrisma.userProfile.findUnique.mockResolvedValue({
      id: 'p_1', tenantId: 't_1', wid: '5511999999',
      sessionId: 'sess_1', business: { name: 'Test' },
      preferences: {}, progress: {}, meta: {}, active: true,
      createdAt: new Date(), updatedAt: new Date(),
    });
    const result = await repo.getUserProfile('t_1', '5511999999');
    expect(result?.wid).toBe('5511999999');
    expect(result?.business?.name).toBe('Test');
  });
});
```

**Step 3: Run test to verify it fails**

```bash
pnpm run test src/__tests__/repositories/UserProfileRepository.prisma.spec.ts 2>&1 | tail -10
```

**Step 4: Rewrite UserProfileRepository to use Prisma**

Replace the MongoDB implementation. The repository now takes `(tenantId, wid)` as the primary key pair:

```typescript
import { prisma } from '../../db/prisma.js';
import type { UserProfile } from '../../../shared/types/UserProfile.js';

export class UserProfileRepository {
  async getUserProfile(tenantId: string, wid: string): Promise<UserProfile | null> {
    const row = await prisma.userProfile.findUnique({
      where: { tenantId_wid: { tenantId, wid } },
    });
    if (!row) return null;
    return this.mapRowToProfile(row);
  }

  async upsertUserProfile(tenantId: string, wid: string, data: Partial<UserProfile>): Promise<UserProfile> {
    const row = await prisma.userProfile.upsert({
      where: { tenantId_wid: { tenantId, wid } },
      create: {
        tenantId,
        wid,
        sessionId: data.sessionId ?? null,
        business: (data.business as object) ?? undefined,
        preferences: (data.preferences as object) ?? undefined,
        progress: (data.progress as object) ?? undefined,
        meta: (data.meta as object) ?? undefined,
        active: data.active ?? true,
      },
      update: {
        ...(data.sessionId !== undefined && { sessionId: data.sessionId }),
        ...(data.business && { business: data.business as object }),
        ...(data.preferences && { preferences: data.preferences as object }),
        ...(data.progress && { progress: data.progress as object }),
        ...(data.meta && { meta: data.meta as object }),
        ...(data.active !== undefined && { active: data.active }),
      },
    });
    return this.mapRowToProfile(row);
  }

  private mapRowToProfile(row: { wid: string; sessionId: string | null; business: unknown; preferences: unknown; progress: unknown; meta: unknown; active: boolean }): UserProfile {
    return {
      wid: row.wid,
      sessionId: row.sessionId ?? undefined,
      business: (row.business as UserProfile['business']) ?? undefined,
      preferences: (row.preferences as UserProfile['preferences']) ?? undefined,
      progress: (row.progress as UserProfile['progress']) ?? undefined,
      meta: (row.meta as UserProfile['meta']) ?? undefined,
      active: row.active,
    } as UserProfile;
  }
}
```

**Step 5: Run test to verify it passes**

```bash
pnpm run test src/__tests__/repositories/UserProfileRepository.prisma.spec.ts 2>&1 | tail -10
```

**Step 6: Run full type-check**

```bash
pnpm run type-check 2>&1 | grep "error TS"
```

**Step 7: Commit**

```bash
git add -A
git commit -m "feat: migrate UserProfileRepository to Prisma"
```

---

### Task 11: Migrate ConversationMessage and HeartbeatRule to Prisma

**Files:**
- Create: `src/infrastructure/persistence/repositories/ConversationRepository.ts`
- Modify: `src/infrastructure/persistence/repositories/HeartbeatRuleRepository.ts`

**Step 1: Read HeartbeatRuleRepository**

Read `src/infrastructure/persistence/repositories/HeartbeatRuleRepository.ts` in full.

**Step 2: Write ConversationRepository**

```typescript
// src/infrastructure/persistence/repositories/ConversationRepository.ts
import { prisma } from '../../db/prisma.js';

export type MessageRole = 'user' | 'assistant' | 'operator' | 'system';

export interface ConversationMessage {
  id: string;
  tenantId: string;
  wid: string;
  role: MessageRole;
  content: string;
  createdAt: Date;
}

export class ConversationRepository {
  async appendMessage(tenantId: string, wid: string, role: MessageRole, content: string): Promise<ConversationMessage> {
    return prisma.conversationMessage.create({
      data: { tenantId, wid, role, content },
    }) as Promise<ConversationMessage>;
  }

  async getHistory(tenantId: string, wid: string, limit = 50): Promise<ConversationMessage[]> {
    return prisma.conversationMessage.findMany({
      where: { tenantId, wid },
      orderBy: { createdAt: 'asc' },
      take: limit,
    }) as Promise<ConversationMessage[]>;
  }

  async listConversations(tenantId: string, page = 0, pageSize = 20): Promise<{ wid: string; lastMessageAt: Date }[]> {
    const rows = await prisma.$queryRaw<{ wid: string; last_message_at: Date }[]>`
      SELECT wid, MAX("createdAt") AS last_message_at
      FROM "ConversationMessage"
      WHERE "tenantId" = ${tenantId}
      GROUP BY wid
      ORDER BY last_message_at DESC
      LIMIT ${pageSize} OFFSET ${page * pageSize}
    `;
    return rows.map(r => ({ wid: r.wid, lastMessageAt: r.last_message_at }));
  }
}

export const conversationRepository = new ConversationRepository();
```

**Step 3: Rewrite HeartbeatRuleRepository to use Prisma**

Replace the MongoDB implementation with:

```typescript
import { prisma } from '../../db/prisma.js';

export interface HeartbeatRuleData {
  id: string;
  tenantId: string;
  wid: string;
  cronExpr: string;
  message: string;
  active: boolean;
}

export class HeartbeatRuleRepository {
  async create(tenantId: string, wid: string, cronExpr: string, message: string): Promise<HeartbeatRuleData> {
    return prisma.heartbeatRule.create({ data: { tenantId, wid, cronExpr, message } }) as Promise<HeartbeatRuleData>;
  }

  async findByTenantAndWid(tenantId: string, wid: string): Promise<HeartbeatRuleData[]> {
    return prisma.heartbeatRule.findMany({ where: { tenantId, wid, active: true } }) as Promise<HeartbeatRuleData[]>;
  }

  async delete(id: string): Promise<void> {
    await prisma.heartbeatRule.update({ where: { id }, data: { active: false } });
  }
}
```

**Step 4: Run type-check**

```bash
pnpm run type-check 2>&1 | grep "error TS"
```

**Step 5: Remove MongoDB dependency**

```bash
pnpm remove mongodb
```

**Step 6: Run type-check again**

```bash
pnpm run type-check 2>&1 | grep "error TS"
```

**Step 7: Commit**

```bash
git add -A
git commit -m "feat: migrate ConversationRepository and HeartbeatRuleRepository to Prisma; remove mongodb"
```

---

## Phase 4 — Identity Model + Tenant Routing

### Task 12: Add `tenantId` to AppRunContext and update UserProfileService

**Files:**
- Modify: `src/shared/types/AppRunContext.ts`
- Modify: `src/infrastructure/persistence/services/UserProfileService.ts`

**Step 1: Read AppRunContext**

Read `src/shared/types/AppRunContext.ts`.

**Step 2: Add tenantId to AppRunContextSchema**

```typescript
tenantId: z.string().min(1).optional(),
```

And to the `AppRunContext` type:

```typescript
tenantId?: string;
```

**Step 3: Update UserProfileService**

All methods that take `userId: string` now accept `tenantId: string` as a second param. Update `getUserProfile`, `updateUserProfile`, `ensureSessionId`, etc. to pass `(tenantId, wid)` to the repository.

**Step 4: Run type-check**

```bash
pnpm run type-check 2>&1 | grep "error TS"
```

**Step 5: Fix callers**

Grep for `getUserProfile\|updateUserProfile` in `src/` and update all callers to pass `tenantId`.

**Step 6: Commit**

```bash
git add -A
git commit -m "feat: add tenantId to AppRunContext and update UserProfileService to scope by tenantId"
```

---

### Task 13: Route WhatsApp messages by phoneNumberId → tenantId

**Files:**
- Create: `src/infrastructure/persistence/services/TenantResolver.ts`
- Modify: `src/presentation/web/whatsappController.ts` (or wherever the webhook payload is parsed)
- Modify: `src/infrastructure/messaging/WhatsAppRouter.ts`

**Step 1: Read the webhook controller**

Read the file that handles `POST /api/v2/webhook`.

**Step 2: Create TenantResolver**

```typescript
// src/infrastructure/persistence/services/TenantResolver.ts
import { tenantRepository } from '../repositories/TenantRepository.js';
import type { Tenant } from '@prisma/client';

export class TenantResolver {
  async resolveByPhoneNumberId(phoneNumberId: string): Promise<Tenant | null> {
    return tenantRepository.findByPhoneNumberId(phoneNumberId);
  }
}

export const tenantResolver = new TenantResolver();
```

**Step 3: Write failing test**

```typescript
// src/__tests__/services/TenantResolver.spec.ts
import { describe, it, expect, vi } from 'vitest';
import { TenantResolver } from '../../infrastructure/persistence/services/TenantResolver.js';

const mockRepo = { findByPhoneNumberId: vi.fn() };
vi.mock('../../infrastructure/persistence/repositories/TenantRepository.js', () => ({
  tenantRepository: mockRepo,
}));

describe('TenantResolver', () => {
  it('returns null for unknown phoneNumberId', async () => {
    mockRepo.findByPhoneNumberId.mockResolvedValue(null);
    const resolver = new TenantResolver();
    expect(await resolver.resolveByPhoneNumberId('unknown')).toBeNull();
  });

  it('returns tenant for known phoneNumberId', async () => {
    const tenant = { id: 't_1', phoneNumberId: 'pn_1', businessName: 'Test' };
    mockRepo.findByPhoneNumberId.mockResolvedValue(tenant);
    const resolver = new TenantResolver();
    expect(await resolver.resolveByPhoneNumberId('pn_1')).toEqual(tenant);
  });
});
```

**Step 4: Run test to verify it fails, then passes**

```bash
pnpm run test src/__tests__/services/TenantResolver.spec.ts 2>&1 | tail -5
```

**Step 5: Update webhook handler**

In the webhook handler, extract `phone_number_id` from the Meta payload and resolve `tenantId`:

```typescript
const phoneNumberId = entry?.changes?.[0]?.value?.metadata?.phone_number_id;
const tenant = await tenantResolver.resolveByPhoneNumberId(phoneNumberId);
if (!tenant) {
  reply.code(404).send({ error: 'unknown_tenant' });
  return;
}
// Pass tenant.id as tenantId into the router context
```

**Step 6: Update WhatsAppRouter.processMessage** to accept and thread `tenantId` through `buildIngress()` into the `AppRunContext`.

**Step 7: Run type-check and tests**

```bash
pnpm run type-check 2>&1 | grep "error TS"
pnpm run test 2>&1 | tail -20
```

**Step 8: Commit**

```bash
git add -A
git commit -m "feat: route WhatsApp messages by phoneNumberId → tenantId"
```

---

## Phase 5 — Tenant-Configurable Soul Contract

### Task 14: Make soul contract tenant-aware

**Files:**
- Modify: `src/agents/contracts/soul.contract.ts`
- Modify: `src/agents/PortfolioAgent.ts`

**Step 1: Read soul.contract.ts**

Read `src/agents/contracts/soul.contract.ts`.

**Step 2: Update SoulContractInput**

```typescript
export interface SoulContractInput {
  businessName: string;
  businessType: string;
  tone: string;
  guardrails?: string[];
}
```

Update `buildSoulContract` to inject `businessName`, `businessType`, and `tone` as facts:

```typescript
export function buildSoulContract(input: SoulContractInput): string {
  const guardrails = (input.guardrails ?? []).map(l => `- ${l}`).join('\n');
  return [
    `business_name=${input.businessName}`,
    `business_type=${input.businessType}`,
    `tone=${input.tone}`,
    guardrails ? `guardrails:\n${guardrails}` : 'guardrails:\n- none',
    SOUL_MANDATE,
  ].join('\n');
}
```

**Step 3: Update PortfolioAgent**

The agent now fetches tenant config before building the soul contract. In the method that builds contracts (around line ~1378):

```typescript
const tenant = await tenantRepository.findById(input.agentContext.tenantId ?? '');
soul: buildSoulContract({
  businessName: tenant?.businessName ?? 'Assistant',
  businessType: tenant?.businessType ?? 'other',
  tone: tenant?.tone ?? 'friendly and professional',
}),
```

**Step 4: Update soul.mandate.md**

Remove Kyte-specific persona references. The mandate should now refer to `business_name`, `business_type`, and `tone` as injected facts. Read the current file first, then update it.

**Step 5: Run type-check and tests**

```bash
pnpm run type-check 2>&1 | grep "error TS"
pnpm run test 2>&1 | tail -20
```

**Step 6: Commit**

```bash
git add src/agents/contracts/soul.contract.ts src/agents/contracts/content/soul.mandate.md src/agents/PortfolioAgent.ts
git commit -m "feat: make soul contract tenant-configurable via businessName, businessType, tone"
```

---

## Phase 6 — Skill Templates

### Task 15: Create platform skill templates

**Files:**
- Create: `src/agents/skills/templates/customer-support.template.ts`
- Create: `src/agents/skills/templates/sales.template.ts`
- Create: `src/agents/skills/templates/reservations.template.ts`
- Create: `src/agents/skills/templates/faq.template.ts`
- Create: `src/agents/skills/templates/index.ts`

**Step 1: Write each template**

Each template is a plain object with `id`, `name`, `description`, `triggerHints`, and `mandateTemplate` (a string with `{{placeholder}}` markers for tenant content).

Example — `customer-support.template.ts`:

```typescript
export const CUSTOMER_SUPPORT_TEMPLATE = {
  id: 'tpl_customer_support',
  name: 'Customer Support',
  description: 'Handle customer questions, complaints, and requests professionally.',
  triggerHints: ['help', 'problem', 'issue', 'complaint', 'question', 'support'],
  mandateTemplate: `You are a customer support specialist for {{businessName}}.

Your job: resolve customer issues quickly and politely.

scope={{scope}}

tone=follow SOUL contract tone
output=WhatsApp-friendly plain text; max 3 short paragraphs
guardrail=never promise refunds or outcomes you cannot confirm; escalate to a human if the issue is unresolvable`,
};
```

Repeat for `sales`, `reservations`, `faq` with appropriate placeholders.

**Step 2: Create index**

```typescript
// src/agents/skills/templates/index.ts
export { CUSTOMER_SUPPORT_TEMPLATE } from './customer-support.template.js';
export { SALES_TEMPLATE } from './sales.template.js';
export { RESERVATIONS_TEMPLATE } from './reservations.template.js';
export { FAQ_TEMPLATE } from './faq.template.js';

export const SKILL_TEMPLATES = [
  CUSTOMER_SUPPORT_TEMPLATE,
  SALES_TEMPLATE,
  RESERVATIONS_TEMPLATE,
  FAQ_TEMPLATE,
] as const;
```

**Step 3: Run type-check**

```bash
pnpm run type-check 2>&1 | grep "error TS"
```

**Step 4: Commit**

```bash
git add src/agents/skills/templates/
git commit -m "feat: add platform skill templates for customer support, sales, reservations, FAQ"
```

---

### Task 16: Migrate skill storage to Prisma

**Files:**
- Create: `src/infrastructure/persistence/repositories/SkillRepository.ts`
- Modify: `src/tools/skills/shared.ts`
- Modify: `src/tools/skills/saveSkillDraft.tool.ts`
- Modify: `src/tools/skills/publishSkill.tool.ts`
- Modify: `src/tools/skills/listSkills.tool.ts`
- Modify: `src/tools/skills/deleteSkill.tool.ts`

**Step 1: Read the existing skill tools**

Read `src/tools/skills/shared.ts` and `src/tools/skills/saveSkillDraft.tool.ts`.

**Step 2: Create SkillRepository**

```typescript
// src/infrastructure/persistence/repositories/SkillRepository.ts
import { prisma } from '../../db/prisma.js';
import type { Skill } from '@prisma/client';

export class SkillRepository {
  async findByTenant(tenantId: string, status?: 'draft' | 'published'): Promise<Skill[]> {
    return prisma.skill.findMany({
      where: { tenantId, ...(status && { status }) },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(id: string, tenantId: string): Promise<Skill | null> {
    return prisma.skill.findFirst({ where: { id, tenantId } });
  }

  async create(tenantId: string, data: { name: string; description?: string; triggers: string[]; mandate: string }): Promise<Skill> {
    return prisma.skill.create({ data: { tenantId, ...data } });
  }

  async update(id: string, tenantId: string, data: Partial<{ name: string; description: string; triggers: string[]; mandate: string; status: string }>): Promise<Skill> {
    return prisma.skill.update({ where: { id }, data });
  }

  async delete(id: string, tenantId: string): Promise<void> {
    const skill = await this.findById(id, tenantId);
    if (!skill) throw new Error('Skill not found');
    await prisma.skill.delete({ where: { id } });
  }
}

export const skillRepository = new SkillRepository();
```

**Step 3: Update skill tools to use SkillRepository instead of MongoDB**

Replace MongoDB calls in each skill tool (`saveSkillDraft`, `publishSkill`, `listSkills`, `deleteSkill`, `testSkillDraft`) with `skillRepository` calls. Each tool already receives context with `tenantId` (from Phase 4).

**Step 4: Update SkillResolver to read from Prisma**

Read `src/agents/skills/SkillResolver.ts`. Replace MongoDB query with:

```typescript
const skills = await skillRepository.findByTenant(context.tenantId, 'published');
```

**Step 5: Run type-check and tests**

```bash
pnpm run type-check 2>&1 | grep "error TS"
pnpm run test 2>&1 | tail -20
```

**Step 6: Commit**

```bash
git add -A
git commit -m "feat: migrate skill storage to Prisma SkillRepository"
```

---

## Phase 7 — Admin API

### Task 17: Create admin auth middleware

**Files:**
- Create: `src/presentation/web/admin/middleware/adminAuth.ts`

**Step 1: Write the middleware**

The middleware verifies a Supabase JWT from the `Authorization: Bearer <token>` header and extracts `tenantId` from the JWT `user_metadata`:

```typescript
import { supabaseAdmin } from '../../../../infrastructure/db/supabase.js';
import type { FastifyRequest, FastifyReply } from 'fastify';

export async function adminAuthMiddleware(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) {
    reply.code(401).send({ error: 'missing_token' });
    return;
  }

  const token = auth.slice(7);
  const { data, error } = await supabaseAdmin.auth.getUser(token);

  if (error || !data.user) {
    reply.code(401).send({ error: 'invalid_token' });
    return;
  }

  const tenantId = data.user.user_metadata?.tenantId as string | undefined;
  if (!tenantId) {
    reply.code(403).send({ error: 'no_tenant' });
    return;
  }

  (req as FastifyRequest & { tenantId: string }).tenantId = tenantId;
}
```

**Step 2: Write failing test**

```typescript
// src/__tests__/admin/adminAuth.spec.ts
import { describe, it, expect, vi } from 'vitest';

const mockGetUser = vi.fn();
vi.mock('../../../../infrastructure/db/supabase.js', () => ({
  supabaseAdmin: { auth: { getUser: mockGetUser } },
}));

const { adminAuthMiddleware } = await import('../../presentation/web/admin/middleware/adminAuth.js');

describe('adminAuthMiddleware', () => {
  it('rejects request without Authorization header', async () => {
    const req = { headers: {} };
    const reply = { code: vi.fn().mockReturnThis(), send: vi.fn() };
    await adminAuthMiddleware(req as never, reply as never);
    expect(reply.code).toHaveBeenCalledWith(401);
  });

  it('rejects invalid token', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: new Error('bad token') });
    const req = { headers: { authorization: 'Bearer bad' } };
    const reply = { code: vi.fn().mockReturnThis(), send: vi.fn() };
    await adminAuthMiddleware(req as never, reply as never);
    expect(reply.code).toHaveBeenCalledWith(401);
  });

  it('attaches tenantId to request on valid token', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { user_metadata: { tenantId: 't_1' } } }, error: null });
    const req = { headers: { authorization: 'Bearer valid' } } as Record<string, unknown>;
    const reply = { code: vi.fn().mockReturnThis(), send: vi.fn() };
    await adminAuthMiddleware(req as never, reply as never);
    expect((req as { tenantId?: string }).tenantId).toBe('t_1');
    expect(reply.code).not.toHaveBeenCalled();
  });
});
```

**Step 3: Run test — fail then implement — pass**

```bash
pnpm run test src/__tests__/admin/adminAuth.spec.ts 2>&1 | tail -10
```

**Step 4: Commit**

```bash
git add src/presentation/web/admin/middleware/adminAuth.ts src/__tests__/admin/adminAuth.spec.ts
git commit -m "feat: add admin JWT auth middleware"
```

---

### Task 18: Tenant CRUD routes

**Files:**
- Create: `src/presentation/web/admin/routes/tenants.routes.ts`

**Step 1: Write the routes**

```typescript
import type { FastifyInstance } from 'fastify';
import { adminAuthMiddleware } from '../middleware/adminAuth.js';
import { tenantRepository } from '../../../../infrastructure/persistence/repositories/TenantRepository.js';

export async function tenantRoutes(app: FastifyInstance): Promise<void> {
  app.post('/admin/tenants', async (req, reply) => {
    const body = req.body as {
      phoneNumberId: string;
      whatsappNumber: string;
      businessName: string;
      businessType?: string;
      language?: string;
      tone?: string;
    };
    const tenant = await tenantRepository.create(body);
    reply.code(201).send(tenant);
  });

  app.get('/admin/tenants/:tenantId', { preHandler: adminAuthMiddleware }, async (req, reply) => {
    const { tenantId } = req.params as { tenantId: string };
    const self = (req as { tenantId: string }).tenantId;
    if (self !== tenantId) { reply.code(403).send({ error: 'forbidden' }); return; }
    const tenant = await tenantRepository.findById(tenantId);
    if (!tenant) { reply.code(404).send({ error: 'not_found' }); return; }
    reply.send(tenant);
  });

  app.patch('/admin/tenants/:tenantId', { preHandler: adminAuthMiddleware }, async (req, reply) => {
    const { tenantId } = req.params as { tenantId: string };
    const self = (req as { tenantId: string }).tenantId;
    if (self !== tenantId) { reply.code(403).send({ error: 'forbidden' }); return; }
    const body = req.body as Partial<{ businessName: string; businessType: string; language: string; tone: string; activeSkills: string[] }>;
    const updated = await tenantRepository.update(tenantId, body);
    reply.send(updated);
  });
}
```

**Step 2: Register routes in server.ts**

Read `src/server.ts`. Add:

```typescript
import { tenantRoutes } from './presentation/web/admin/routes/tenants.routes.js';
// ...
app.register(tenantRoutes);
```

**Step 3: Run type-check**

```bash
pnpm run type-check 2>&1 | grep "error TS"
```

**Step 4: Commit**

```bash
git add src/presentation/web/admin/routes/tenants.routes.ts src/server.ts
git commit -m "feat: add admin tenant CRUD routes"
```

---

### Task 19: Conversation inbox routes

**Files:**
- Create: `src/presentation/web/admin/routes/conversations.routes.ts`

**Step 1: Write the routes**

```typescript
import type { FastifyInstance } from 'fastify';
import { adminAuthMiddleware } from '../middleware/adminAuth.js';
import { conversationRepository } from '../../../../infrastructure/persistence/repositories/ConversationRepository.js';

export async function conversationRoutes(app: FastifyInstance): Promise<void> {
  app.get('/admin/tenants/:tenantId/conversations', { preHandler: adminAuthMiddleware }, async (req, reply) => {
    const { tenantId } = req.params as { tenantId: string };
    const self = (req as { tenantId: string }).tenantId;
    if (self !== tenantId) { reply.code(403).send({ error: 'forbidden' }); return; }
    const { page = '0', pageSize = '20' } = req.query as Record<string, string>;
    const conversations = await conversationRepository.listConversations(tenantId, Number(page), Number(pageSize));
    reply.send({ conversations });
  });

  app.get('/admin/tenants/:tenantId/conversations/:wid', { preHandler: adminAuthMiddleware }, async (req, reply) => {
    const { tenantId, wid } = req.params as { tenantId: string; wid: string };
    const self = (req as { tenantId: string }).tenantId;
    if (self !== tenantId) { reply.code(403).send({ error: 'forbidden' }); return; }
    const messages = await conversationRepository.getHistory(tenantId, wid);
    reply.send({ messages });
  });
}
```

**Step 2: Register in server.ts**

```typescript
import { conversationRoutes } from './presentation/web/admin/routes/conversations.routes.js';
app.register(conversationRoutes);
```

**Step 3: Run type-check**

```bash
pnpm run type-check 2>&1 | grep "error TS"
```

**Step 4: Commit**

```bash
git add src/presentation/web/admin/routes/conversations.routes.ts src/server.ts
git commit -m "feat: add conversation inbox admin routes"
```

---

### Task 20: Skill template and CRUD routes

**Files:**
- Create: `src/presentation/web/admin/routes/skills.routes.ts`

**Step 1: Write the routes**

```typescript
import type { FastifyInstance } from 'fastify';
import { adminAuthMiddleware } from '../middleware/adminAuth.js';
import { skillRepository } from '../../../../infrastructure/persistence/repositories/SkillRepository.js';
import { SKILL_TEMPLATES } from '../../../../agents/skills/templates/index.js';

export async function skillRoutes(app: FastifyInstance): Promise<void> {
  app.get('/admin/skill-templates', async (_req, reply) => {
    reply.send({ templates: SKILL_TEMPLATES });
  });

  app.get('/admin/tenants/:tenantId/skills', { preHandler: adminAuthMiddleware }, async (req, reply) => {
    const { tenantId } = req.params as { tenantId: string };
    const self = (req as { tenantId: string }).tenantId;
    if (self !== tenantId) { reply.code(403).send({ error: 'forbidden' }); return; }
    const skills = await skillRepository.findByTenant(tenantId);
    reply.send({ skills });
  });

  app.post('/admin/tenants/:tenantId/skills', { preHandler: adminAuthMiddleware }, async (req, reply) => {
    const { tenantId } = req.params as { tenantId: string };
    const self = (req as { tenantId: string }).tenantId;
    if (self !== tenantId) { reply.code(403).send({ error: 'forbidden' }); return; }
    const body = req.body as { name: string; description?: string; triggers: string[]; mandate: string };
    const skill = await skillRepository.create(tenantId, body);
    reply.code(201).send(skill);
  });

  app.patch('/admin/tenants/:tenantId/skills/:skillId', { preHandler: adminAuthMiddleware }, async (req, reply) => {
    const { tenantId, skillId } = req.params as { tenantId: string; skillId: string };
    const self = (req as { tenantId: string }).tenantId;
    if (self !== tenantId) { reply.code(403).send({ error: 'forbidden' }); return; }
    const body = req.body as Partial<{ name: string; description: string; triggers: string[]; mandate: string; status: string }>;
    const updated = await skillRepository.update(skillId, tenantId, body);
    reply.send(updated);
  });

  app.delete('/admin/tenants/:tenantId/skills/:skillId', { preHandler: adminAuthMiddleware }, async (req, reply) => {
    const { tenantId, skillId } = req.params as { tenantId: string; skillId: string };
    const self = (req as { tenantId: string }).tenantId;
    if (self !== tenantId) { reply.code(403).send({ error: 'forbidden' }); return; }
    await skillRepository.delete(skillId, tenantId);
    reply.code(204).send();
  });
}
```

**Step 2: Register in server.ts**

```typescript
import { skillRoutes } from './presentation/web/admin/routes/skills.routes.js';
app.register(skillRoutes);
```

**Step 3: Run type-check**

```bash
pnpm run type-check 2>&1 | grep "error TS"
```

**Step 4: Commit**

```bash
git add src/presentation/web/admin/routes/skills.routes.ts src/server.ts
git commit -m "feat: add admin skill CRUD and template routes"
```

---

## Phase 8 — Human Takeover

### Task 21: Create TakeoverService

**Files:**
- Create: `src/infrastructure/persistence/services/TakeoverService.ts`
- Create: `src/__tests__/services/TakeoverService.spec.ts`

**Step 1: Write the failing test**

```typescript
// src/__tests__/services/TakeoverService.spec.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TakeoverService } from '../../infrastructure/persistence/services/TakeoverService.js';

const mockPrisma = {
  takeover: {
    upsert: vi.fn(),
    findUnique: vi.fn(),
    delete: vi.fn(),
  },
};
vi.mock('../../infrastructure/db/prisma.js', () => ({ prisma: mockPrisma }));

describe('TakeoverService', () => {
  let svc: TakeoverService;

  beforeEach(() => {
    svc = new TakeoverService();
    vi.clearAllMocks();
  });

  it('isActive returns false when no takeover record', async () => {
    mockPrisma.takeover.findUnique.mockResolvedValue(null);
    expect(await svc.isActive('t_1', 'wid_1')).toBe(false);
  });

  it('isActive returns true when takeover record exists', async () => {
    mockPrisma.takeover.findUnique.mockResolvedValue({ id: 'tk_1', active: true });
    expect(await svc.isActive('t_1', 'wid_1')).toBe(true);
  });

  it('activate upserts a takeover record', async () => {
    mockPrisma.takeover.upsert.mockResolvedValue({ id: 'tk_1' });
    await svc.activate('t_1', 'wid_1');
    expect(mockPrisma.takeover.upsert).toHaveBeenCalledOnce();
  });

  it('release deletes the takeover record', async () => {
    mockPrisma.takeover.findUnique.mockResolvedValue({ id: 'tk_1' });
    await svc.release('t_1', 'wid_1');
    expect(mockPrisma.takeover.delete).toHaveBeenCalledOnce();
  });
});
```

**Step 2: Run test — verify it fails**

```bash
pnpm run test src/__tests__/services/TakeoverService.spec.ts 2>&1 | tail -5
```

**Step 3: Implement TakeoverService**

```typescript
// src/infrastructure/persistence/services/TakeoverService.ts
import { prisma } from '../../db/prisma.js';

export class TakeoverService {
  async isActive(tenantId: string, wid: string): Promise<boolean> {
    const record = await prisma.takeover.findUnique({
      where: { tenantId_wid: { tenantId, wid } },
    });
    return record !== null;
  }

  async activate(tenantId: string, wid: string): Promise<void> {
    await prisma.takeover.upsert({
      where: { tenantId_wid: { tenantId, wid } },
      create: { tenantId, wid },
      update: { activatedAt: new Date() },
    });
  }

  async release(tenantId: string, wid: string): Promise<void> {
    const record = await prisma.takeover.findUnique({
      where: { tenantId_wid: { tenantId, wid } },
    });
    if (!record) return;
    await prisma.takeover.delete({ where: { tenantId_wid: { tenantId, wid } } });
  }
}

export const takeoverService = new TakeoverService();
```

**Step 4: Run test — verify it passes**

```bash
pnpm run test src/__tests__/services/TakeoverService.spec.ts 2>&1 | tail -5
```

**Step 5: Commit**

```bash
git add src/infrastructure/persistence/services/TakeoverService.ts src/__tests__/services/TakeoverService.spec.ts
git commit -m "feat: add TakeoverService for human takeover state"
```

---

### Task 22: Add takeover early-exit to WhatsAppRouter

**Files:**
- Modify: `src/infrastructure/messaging/WhatsAppRouter.ts`

**Step 1: Read WhatsAppRouter**

Read `src/infrastructure/messaging/WhatsAppRouter.ts` in full.

**Step 2: Inject TakeoverService and add early-exit**

At the top of `processMessage`, before calling `portfolioAgent.run(...)`:

```typescript
import { takeoverService } from '../persistence/services/TakeoverService.js';
import { conversationRepository } from '../persistence/repositories/ConversationRepository.js';

// Inside processMessage, after resolving tenantId and wid:
const underTakeover = await takeoverService.isActive(tenantId, wid);
if (underTakeover) {
  await conversationRepository.appendMessage(tenantId, wid, 'user', message);
  // Return empty — no agent response. The admin panel receives the message via Supabase realtime.
  return { response: null, skipped: true };
}
```

**Step 3: Write a failing test for the early-exit**

```typescript
// src/__tests__/messaging/WhatsAppRouter.takeover.spec.ts
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../infrastructure/persistence/services/TakeoverService.js', () => ({
  takeoverService: { isActive: vi.fn().mockResolvedValue(true) },
}));
vi.mock('../../infrastructure/persistence/repositories/ConversationRepository.js', () => ({
  conversationRepository: { appendMessage: vi.fn() },
}));
vi.mock('../../agents/PortfolioAgent.js', () => ({
  PortfolioAgent: vi.fn().mockImplementation(() => ({ run: vi.fn() })),
}));

const { WhatsAppRouter } = await import('../../infrastructure/messaging/WhatsAppRouter.js');

describe('WhatsAppRouter takeover', () => {
  it('skips agent when takeover is active', async () => {
    const router = new WhatsAppRouter({} as never);
    const result = await router.processMessage('hello', 'wid_1', { tenantId: 't_1' });
    expect(result.skipped).toBe(true);
    expect(result.response).toBeNull();
  });
});
```

**Step 4: Run test — fail then pass**

```bash
pnpm run test src/__tests__/messaging/WhatsAppRouter.takeover.spec.ts 2>&1 | tail -10
```

**Step 5: Commit**

```bash
git add src/infrastructure/messaging/WhatsAppRouter.ts src/__tests__/messaging/WhatsAppRouter.takeover.spec.ts
git commit -m "feat: add takeover early-exit to WhatsAppRouter"
```

---

### Task 23: Add takeover admin routes

**Files:**
- Create: `src/presentation/web/admin/routes/takeover.routes.ts`

**Step 1: Write the routes**

```typescript
import type { FastifyInstance } from 'fastify';
import { adminAuthMiddleware } from '../middleware/adminAuth.js';
import { takeoverService } from '../../../../infrastructure/persistence/services/TakeoverService.js';
import { conversationRepository } from '../../../../infrastructure/persistence/repositories/ConversationRepository.js';
import { config } from '../../../../shared/config/config.js';

export async function takeoverRoutes(app: FastifyInstance): Promise<void> {
  app.post('/admin/tenants/:tenantId/conversations/:wid/takeover', { preHandler: adminAuthMiddleware }, async (req, reply) => {
    const { tenantId, wid } = req.params as { tenantId: string; wid: string };
    const self = (req as { tenantId: string }).tenantId;
    if (self !== tenantId) { reply.code(403).send({ error: 'forbidden' }); return; }
    await takeoverService.activate(tenantId, wid);
    reply.code(201).send({ active: true });
  });

  app.delete('/admin/tenants/:tenantId/conversations/:wid/takeover', { preHandler: adminAuthMiddleware }, async (req, reply) => {
    const { tenantId, wid } = req.params as { tenantId: string; wid: string };
    const self = (req as { tenantId: string }).tenantId;
    if (self !== tenantId) { reply.code(403).send({ error: 'forbidden' }); return; }
    await takeoverService.release(tenantId, wid);
    reply.code(204).send();
  });

  app.post('/admin/tenants/:tenantId/conversations/:wid/messages', { preHandler: adminAuthMiddleware }, async (req, reply) => {
    const { tenantId, wid } = req.params as { tenantId: string; wid: string };
    const self = (req as { tenantId: string }).tenantId;
    if (self !== tenantId) { reply.code(403).send({ error: 'forbidden' }); return; }
    const { text } = req.body as { text: string };

    // Send via WhatsApp Cloud API
    const tenant = await import('../../../../infrastructure/persistence/repositories/TenantRepository.js')
      .then(m => m.tenantRepository.findById(tenantId));
    if (!tenant) { reply.code(404).send({ error: 'tenant_not_found' }); return; }

    const waRes = await fetch(`https://graph.facebook.com/v19.0/${tenant.phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${config.whatsapp.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: wid,
        type: 'text',
        text: { body: text },
      }),
    });

    if (!waRes.ok) {
      reply.code(502).send({ error: 'whatsapp_send_failed' });
      return;
    }

    await conversationRepository.appendMessage(tenantId, wid, 'operator', text);
    reply.code(201).send({ sent: true });
  });
}
```

**Step 2: Register in server.ts**

```typescript
import { takeoverRoutes } from './presentation/web/admin/routes/takeover.routes.js';
app.register(takeoverRoutes);
```

**Step 3: Run type-check**

```bash
pnpm run type-check 2>&1 | grep "error TS"
```

**Step 4: Commit**

```bash
git add src/presentation/web/admin/routes/takeover.routes.ts src/server.ts
git commit -m "feat: add human takeover admin routes (activate, release, send operator message)"
```

---

## Phase 9 — Final Verification

### Task 24: Full type-check and test run

**Step 1: Run type-check**

```bash
pnpm run type-check 2>&1
```

Expected: zero errors.

**Step 2: Run full test suite**

```bash
pnpm run test 2>&1 | tail -30
```

Expected: all passing. Fix any failures before proceeding.

**Step 3: Grep for remaining Kyte references**

```bash
grep -rn "kyte\|Kyte\|KyteAuth\|kyteGate\|\.aid\b\|requireAid" src/ --include="*.ts" | grep -v "__tests__" | grep -v "node_modules" | grep -v ".spec."
```

Expected: zero results (or only innocuous string matches in comments).

**Step 4: Verify no unused imports**

```bash
pnpm run type-check 2>&1 | grep "is declared but"
```

**Step 5: Run prisma generate to verify schema is in sync**

```bash
pnpm exec prisma generate
```

**Step 6: Final commit**

```bash
git add -A
git commit -m "chore: final verification — zero Kyte references, all tests passing"
```

---

## Appendix — Migration Checklist

Before deploying to any environment:

- [ ] Run `pnpm exec prisma migrate dev` against Supabase to apply schema
- [ ] Set environment variables: `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`
- [ ] Provision at least one tenant row via `POST /admin/tenants`
- [ ] Verify webhook routing by sending a test message to the tenant's WhatsApp number
- [ ] Verify soul contract reflects tenant's `businessName` and `tone` in agent responses
- [ ] Verify skill template list appears at `GET /admin/skill-templates`
- [ ] Verify human takeover activates, blocks agent, and releases correctly
