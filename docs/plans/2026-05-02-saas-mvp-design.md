# SaaS MVP Design

**Date:** 2026-05-02
**Status:** Approved for implementation planning

---

## Goal

Take the existing Kai codebase to market as a multi-tenant B2B SaaS. Target customer: small business owners who want an AI assistant on their WhatsApp number for customer-facing use cases (support, sales, reservations, FAQ). No integrations for MVP — personality and skills are the configuration surface.

---

## 1. Kyte Decoupling — What Gets Deleted

Remove all Kyte-specific layers entirely:

**Code:**
- `src/agents/kyte/` — `KyteGateResolver`, `KyteFeatureIntentResolver`, `KyteOfferPlanResolver`, `KyteAccountConnectionService`
- `src/infrastructure/external/clients/auth/` — `KyteAuthClient`, `subscriptionMapper`
- `src/agents/skills/builtin/kyte/` — post-connect account flows
- `src/tools/shared/` — `connect_kyte_account`, `get_kyte_upgrade_link`, `search_kyte_docs`, `get_kyte_price`, `suggest_kyte`
- `src/tools/kyte/` — store query tool
- `src/agents/contracts/content/kyte-connected.mandate.md`
- `src/agents/contracts/content/kyte-unconnected.mandate.md`
- `src/agents/contracts/content/kyte-post-connect.mandate.md`
- `KyteCapabilityService`
- `ProfileFeatureFlags` (Kyte-specific flags)

**What survives untouched:** PortfolioAgent core, skills runtime, contracts system, heartbeat, WhatsApp transport, Langfuse, multi-language support.

---

## 2. Tenant Model

Each business is a tenant. Identity collapses from `(wid, aid, uid)` to `(tenantId, wid)`.

**Tenant record (Supabase):**
```
tenantId        string    -- generated, e.g. "t_abc123"
phoneNumberId   string    -- Meta Cloud API phone_number_id
whatsappNumber  string    -- business's WhatsApp number
businessName    string
businessType    string    -- "retail" | "food" | "services" | "other"
language        string    -- default locale
tone            string    -- personality descriptor injected into soul contract
activeSkills    string[]  -- which builtin skills are enabled
createdAt       timestamp
```

**Routing:** `entry[0].changes[0].value.metadata.phone_number_id` in the Meta webhook payload maps to `tenantId`. That lookup is the sole routing key — no auth handshake needed.

**Impact on codebase:** `AppRunContext` drops `aid`/`uid`, gains `tenantId`. All profile reads/writes in `UserProfileService` scope by `(tenantId, wid)` instead of `wid` alone.

---

## 3. Database — Supabase (PostgreSQL + Prisma)

Replace MongoDB with Supabase for all persistence.

**Why:**
- Row-Level Security for multi-tenant isolation without application-layer guards
- Realtime subscriptions power the conversation inbox without polling
- Built-in auth handles admin panel login (replaces the Kyte auth dependency entirely)
- Prisma gives type-safe models and migration history — maintainable solo
- Free tier covers MVP; pricing scales predictably

**Migration scope:** `UserProfileService`, `UserProfileRepository`, `HeartbeatRuleRepository`, `ConversationThreadManager`, `UserSessionService`, `SdkSessionAdapter`, skills storage. Estimated ~2–3 days of data layer work.

---

## 4. Skills & Contracts Malleability

**Builtin skills — replaced:**
The existing Finance / Operations / Retail / Digital skills are owner-advisory (educating the business owner). The SaaS agent faces the business's *customers*. These four builtins are removed.

**What remains as builtins:**
- Heartbeat (reminders) — transport-level utility, kept as-is

**Skill templates (new):**
Platform ships pre-built skill drafts for common customer-facing use cases:
- Customer Support
- Sales
- Reservations / Bookings
- FAQ

Tenant opens a template, fills in their specific content (policies, products, hours, etc.), and publishes. The existing skill authoring tools (`save_skill_draft`, `test_skill_draft`, `publish_skill`) handle this — scoped to `tenantId` instead of `aid`.

**Contracts:**
`soul.contract.ts` becomes tenant-configurable. `businessName`, `businessType`, and `tone` from the tenant record inject into the soul contract as runtime facts instead of hardcoded Kyte persona. All other contracts (agents, memory, method) remain platform-owned.

**Skill resolution:** existing `SkillResolver` / `BuiltinSkillRegistry` unchanged — just reads `activeSkills[]` from tenant config instead of a hardcoded list.

---

## 5. WhatsApp Transport — Cloud API + Embedded Signup

**Rejected:** wacli / whatsmeow (unofficial API, ToS violation, per-tenant daemon ops nightmare).

**Approach:** Meta WhatsApp Cloud API with Embedded Signup.

- Tenant connects their WhatsApp Business number via a Facebook OAuth popup inside the admin panel — takes ~2 minutes, fully official
- Returns `phone_number_id` which gets stored on the tenant record
- Existing Cloud API integration in the codebase is unchanged
- Scales cleanly — no per-tenant processes or session files

---

## 6. Admin API

New REST surface added to this project (separate from the WhatsApp webhook API). Auth via Supabase JWT — `tenantId` stored in token claims, verified on every request.

**Tenant setup:**
- `POST /admin/tenants` — provision
- `GET /admin/tenants/:tenantId` — read config
- `PATCH /admin/tenants/:tenantId` — update profile, tone, active skills

**Conversations inbox:**
- `GET /admin/tenants/:tenantId/conversations` — paginated list, sorted by latest message
- `GET /admin/tenants/:tenantId/conversations/:wid` — full history for one contact
- Supabase realtime handles live inbox updates

**Skills:**
- `GET/POST/PATCH/DELETE /admin/tenants/:tenantId/skills` — CRUD on custom skills
- `GET /admin/skill-templates` — platform-provided templates

**Human takeover:**
- `POST /admin/tenants/:tenantId/conversations/:wid/takeover` — activate
- `DELETE /admin/tenants/:tenantId/conversations/:wid/takeover` — release
- `POST /admin/tenants/:tenantId/conversations/:wid/messages` — send message as operator

---

## 7. Human Takeover ("Jump In")

**State:** `takeover` boolean stored per `(tenantId, wid)` in Supabase.

**Inbound flow when active:** `WhatsAppInboundPipeline` gets one early-exit check. If takeover is active for this `(tenantId, wid)`: save message to history, emit realtime event, skip agent execution. PortfolioAgent and everything downstream are untouched.

**Operator sends message:** Admin panel calls the messages endpoint → server sends via Cloud API → saved to conversation history with `role: operator`.

**Release:** flag cleared → next customer message runs normal agent execution. Agent receives a system note that a human was recently handling the conversation.

**Admin panel signals:** takeover conversations show "you're live" badge; new messages during takeover trigger a Supabase realtime push notification to keep the operator aware.

---

## What Doesn't Change

- `PortfolioAgent` orchestration logic
- Skills runtime (`SkillResolver`, `SkillValidator`, `BuiltinSkillRegistry`, `SkillValidator`)
- Contracts system (mandate files + contract builders, minus Kyte contracts)
- `WhatsAppInboundPipeline` (one early-exit added for takeover, nothing else)
- Heartbeat system end-to-end
- Langfuse observability
- Multi-language support (`LocaleManager`)
- File ingestion (`ingest_user_file`)

---

## Out of Scope for MVP

- Admin panel frontend (separate repo)
- Integrations (CRM, inventory, booking systems)
- Additional transport channels (web chat widget, etc.)
- Pricing / billing integration
- Public website / marketing
