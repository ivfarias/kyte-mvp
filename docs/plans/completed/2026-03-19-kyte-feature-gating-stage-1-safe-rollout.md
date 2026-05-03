# Kyte Feature Gating Stage 1 Safe Rollout Plan

**Arc Position:** Stage 1 of the three-stage Kyte skill-native arc.
This stage is the business-value rollout. It intentionally avoids introducing the full built-in skill runtime so the gating loop can ship with lower risk and clearer validation.

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Ship a safe first version of Kyte feature gating that detects high-confidence Phase 1 feature intent, distinguishes informational vs action intent, computes deterministic access and offer-plan state, persists blocked intent across turns, and handles the response directly in `PortfolioAgent` without depending on a new built-in skill runtime.

**Architecture:** `PortfolioAgent` remains the single orchestrator. Before model execution, it computes a `kyteFeatureGate` fact from the current message and context, compiles that fact into a `KYTE_GATE` contract section, and uses direct portfolio tools plus prompt rules to handle connect, upgrade/reactivation, or allowed support. The legacy Kyte support agent files stay on disk in Stage 1, but gating behavior must not depend on them.

**Tech Stack:** TypeScript, Vitest, Zod, OpenAI Agents SDK, existing `ContractCompiler`, `KyteCapabilityService`, `KyteAuthClient`, cache-backed run context.

---

### Task 1: Add Deterministic Phase 1 Kyte Gate Resolution

**Files:**
- Create: `src/agents/kyte/featureTaxonomy.ts`
- Create: `src/agents/kyte/KyteFeatureIntentResolver.ts`
- Create: `src/agents/kyte/KyteOfferPlanResolver.ts`
- Create: `src/agents/kyte/KyteGateResolver.ts`
- Create: `src/agents/contracts/kyteGate.contract.ts`
- Create: `src/agents/kyte/index.ts`
- Test: `src/__tests__/agents/kyte/KyteFeatureIntentResolver.spec.ts`
- Test: `src/__tests__/agents/kyte/KyteOfferPlanResolver.spec.ts`
- Test: `src/__tests__/agents/kyte/KyteGateResolver.spec.ts`
- Test: `src/__tests__/agents/contracts/kyteGate.contract.spec.ts`

**Step 1: Write the failing tests**

Add `KyteFeatureIntentResolver.spec.ts` coverage for:
- `"como controlo meu estoque?"` → `inventory_control`
- `"quero ativar controle de estoque na minha conta"` → `inventory_control` + `intentMode: 'action'`
- `"como funciona o controle de estoque no Kyte?"` → `inventory_control` + `intentMode: 'informational'`
- `"quanto custa o plano com estoque?"` → `null`
- `"quero organizar estoque e entender preços"` → `null`
- `"me ajuda a vender mais"` → `null`
- `"preciso organizar fornecedores"` → `supplier_management`

Add `KyteOfferPlanResolver.spec.ts` coverage for:
- explicit policy can recommend a plan above the feature minimum
- recommended offer plan is never below `requiredPlan`
- fallback offer plan equals `requiredPlan` when no explicit offer policy exists

Add `KyteGateResolver.spec.ts` coverage for:
- guest context + inventory action message → `reason: 'no_account'`
- expired `pro` user + inventory action message → `reason: 'subscription_expired'`
- pricing-only feature question → informational gate, no action CTA
- `kyte_user: true` with missing subscription → `reason: 'incomplete_profile'`
- `supplier_management` → `null` because it is outside the Stage 1 rollout allowlist even if the taxonomy can resolve it

Add `kyteGate.contract.spec.ts` coverage for:
- non-null gate emits `KYTE_GATE_CONTRACT`
- empty input returns `''`
- contract includes `required_plan`, `offered_plan`, `intent_mode`, and `pending_user_intent`

**Step 2: Run tests to verify they fail**

Run:
```bash
pnpm test -- src/__tests__/agents/kyte/KyteFeatureIntentResolver.spec.ts src/__tests__/agents/kyte/KyteOfferPlanResolver.spec.ts src/__tests__/agents/kyte/KyteGateResolver.spec.ts src/__tests__/agents/contracts/kyteGate.contract.spec.ts
```

Expected:
- FAIL because the modules do not exist

**Step 3: Implement the deterministic gate layer**

Create `src/agents/kyte/featureTaxonomy.ts` with:
- canonical alias coverage for future use
- a Stage 1 rollout allowlist:
  - `inventory_control`
  - `online_catalog_orders`
  - `online_payment`
  - `delivery_options`
  - `product_variations`
  - `open_orders_management`
  - `customer_credit`
- an explicit Stage 1 offer-plan map, for example `KYTE_PHASE_ONE_OFFER_PLAN`

Important behavior:
- taxonomy coverage may include future features like `supplier_management`
- Stage 1 gate resolution must return `null` for matched features outside the rollout allowlist
- `requiredPlan` is the minimum plan to unlock the feature
- `offeredPlan` is the plan Kai should pitch
- `offeredPlan` may be higher than `requiredPlan`, but never lower

Create `KyteFeatureIntentResolver.ts` with:
- lowercase + accent-stripping normalization
- phrase score `+3`
- keyword score `+1`
- winner must score `>= 3`
- winner must beat second place by at least `2`
- otherwise return `null`

Add intent-mode classification:
- `action` for activation/use phrasing
- `informational` for support/pricing/description phrasing
- `ambiguous` when both or neither patterns safely dominate

Create `KyteOfferPlanResolver.ts`:
- input: `featureKey`, `requiredPlan`, `currentPlan`, `capability`, `intentMode`
- output: `offeredPlan`
- resolution rule:
  - look up explicit offer policy first
  - if explicit policy exists, use `max(requiredPlan, policyPlan)`
  - otherwise fallback to `requiredPlan`
- do not derive the offer plan directly from the customer’s current plan

Create `KyteGateResolver.ts`:
- return `null` if no confident feature match
- return `null` if the feature is not in the Stage 1 rollout allowlist
- call `checkKyteCapability`
- return `incomplete_profile` when `kyte_user === true` but subscription is missing
- set `pendingUserIntent` only when:
  - `intentMode === 'action'`
  - and capability is denied

Create `src/agents/contracts/kyteGate.contract.ts` emitting:
```ts
KYTE_GATE_CONTRACT
feature=<featureKey>
confidence=<number>
allowed=<true|false>
reason=<reason|none>
required_plan=<plan|none>
current_plan=<plan|none>
offered_plan=<plan|none>
recurrence=<value|none>
intent_mode=<action|informational|ambiguous>
pending_user_intent=<value|none>
```

**Step 4: Re-run the tests**

Run:
```bash
pnpm test -- src/__tests__/agents/kyte/KyteFeatureIntentResolver.spec.ts src/__tests__/agents/kyte/KyteOfferPlanResolver.spec.ts src/__tests__/agents/kyte/KyteGateResolver.spec.ts src/__tests__/agents/contracts/kyteGate.contract.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/kyte src/agents/contracts/kyteGate.contract.ts src/__tests__/agents/kyte src/__tests__/agents/contracts/kyteGate.contract.spec.ts
git commit -m "feat: add deterministic phase-one kyte gate resolution"
```

### Task 2: Add Upgrade Deeplink Tool

**Files:**
- Create: `src/tools/shared/getKyteUpgradeLink.tool.ts`
- Create: `src/__tests__/tools/shared/getKyteUpgradeLink.tool.spec.ts`
- Modify: `src/tools/portfolio/index.ts`
- Modify: `src/tools/index.ts`

**Step 1: Write the failing tests**

Add `getKyteUpgradeLink.tool.spec.ts` coverage for:
- success path with `aid` in context and `kyteAuthClient.getTokenByAid()` returning a token
- recurrence omitted → defaults to `monthly`
- missing `aid` → tool error
- returned link equals:
  `https://subscription.kyteapp.com?plan=grow&recurrence=monthly&token=<token>`

**Step 2: Run tests to verify they fail**

Run:
```bash
pnpm test -- src/__tests__/tools/shared/getKyteUpgradeLink.tool.spec.ts
```

Expected:
- FAIL because the tool does not exist

**Step 3: Implement the tool**

Create `src/tools/shared/getKyteUpgradeLink.tool.ts` with:
- `name: 'get_kyte_upgrade_link'`
- params schema:
```ts
z.object({
  plan: z.enum(['pro', 'grow', 'prime']),
  recurrence: z.enum(['monthly', 'yearly']).optional(),
}).strict()
```
- require `aid` from context
- call `kyteAuthClient.getTokenByAid(aid)`
- build the deeplink with `new URL('https://subscription.kyteapp.com')`
- set query params `plan`, `recurrence`, `token`
- return a standard success envelope containing `link`, `plan`, and `recurrence`

Modify `src/tools/portfolio/index.ts` to add:
- `connectKyteAccountTool`
- `getKyteUpgradeLinkTool`

Keep `search_kyte_docs` and `get_kyte_price` on portfolio in Stage 1. The point is to ship gating safely, not to do the full support-path migration yet.

**Step 4: Re-run the tests**

Run:
```bash
pnpm test -- src/__tests__/tools/shared/getKyteUpgradeLink.tool.spec.ts src/__tests__/tools/portfolio-tools.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/tools/shared/getKyteUpgradeLink.tool.ts src/tools/portfolio/index.ts src/tools/index.ts src/__tests__/tools/shared/getKyteUpgradeLink.tool.spec.ts src/__tests__/tools/portfolio-tools.spec.ts
git commit -m "feat: add kyte upgrade deeplink tool"
```

### Task 3: Wire `KYTE_GATE` Into Portfolio Runtime and Persist Pending Intent

**Files:**
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/agents/contracts/ContractCompiler.ts`
- Modify: `src/shared/types/AppRunContext.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`
- Modify: `src/__tests__/integration/agent-runtime.spec.ts`
- Modify: `src/__tests__/agents/contracts/ContractCompiler.spec.ts`
- Modify: `src/__tests__/shared/utils/AppRunContext.test.ts`

**Step 1: Write the failing tests**

Add `PortfolioAgent.spec.ts` coverage for:
- `KYTE_GATE_CONTRACT` appears when a Phase 1 feature matches
- denied action turn stores `pendingUserIntent`
- denied action turn persists `pendingUserIntent` in cache under `pendingUserIntent:<wid>`
- `kyte_connected` continuation replays the cached pending intent
- successful replay clears the cached pending intent
- pricing-only feature question does not trigger connect or upgrade handling
- `incomplete_profile` path is distinct from `no_account`

Add `ContractCompiler.spec.ts` coverage for:
- optional `kyteGate` section
- section order includes `KYTE_GATE` between `TOOLS` and `METHOD`

Add `AppRunContext` coverage for:
- optional `kyteFeatureGate`
- optional `pendingUserIntent`

**Step 2: Run tests to verify they fail**

Run:
```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/integration/agent-runtime.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/shared/utils/AppRunContext.test.ts
```

Expected:
- FAIL because the runtime does not yet compute or persist gate state

**Step 3: Implement the runtime wiring**

Modify `ContractCompiler.ts`:
- add optional `kyteGate?: string | null`
- add `kyteGate` to `CompiledContract.sections`
- compile order:
  `HISTORY`, `AGENTS`, `SOUL`, `TOOLS`, `KYTE_GATE`, `METHOD`, optional `HEARTBEAT`, `MEMORY`, `LTM`, `PROFILE`

Modify `AppRunContext.ts`:
- add optional `kyteFeatureGate`
- add optional `pendingUserIntent`
- keep both schema fields permissive and explicit

Modify `PortfolioAgent.ts`:
- compute `kyteFeatureGate` before the model run
- load cached pending intent from `pendingUserIntent:<wid>` at turn start
- if the new gate result contains `pendingUserIntent`, persist it back into cache with:
  - key: `pendingUserIntent:<wid>`
  - TTL: `30 * 60 * 1000`
- compile `KYTE_GATE`

Implement hidden replay after successful account connection:
- trigger only when the user message is exactly `kyte_connected`
- load pending intent from cache if present
- when the connect flow reports success, run a second internal portfolio execution using the cached pending intent
- clear `pendingUserIntent:<wid>` after successful replay
- if replay fails or cannot run, keep the cache entry and return a short continuity message instead of asking the user to repeat the request

Observability rules:
- the replay is a second model run
- emit a child trace/span for the replay using the same request/session correlation ids
- count replay cost and latency explicitly in metrics
- do not silently merge the replay into the first run

**Step 4: Re-run the tests**

Run:
```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/integration/agent-runtime.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/shared/utils/AppRunContext.test.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/PortfolioAgent.ts src/agents/contracts/ContractCompiler.ts src/shared/types/AppRunContext.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/integration/agent-runtime.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/shared/utils/AppRunContext.test.ts
git commit -m "feat: wire kyte gate into portfolio runtime"
```

### Task 4: Teach Portfolio To Handle Gated Turns Directly

**Files:**
- Modify: `src/agents/prompts/portfolio.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`

**Step 1: Write the failing tests**

Add prompt/runtime assertions proving:
- denied action + `no_account` asks for email or uses `connect_kyte_account`
- denied action + `plan_too_low` or `subscription_expired` uses `get_kyte_upgrade_link`
- informational feature questions answer support/pricing first
- ambiguous turns ask one clarifying question
- upgrade/reactivation CTAs are “one mention and drop”

**Step 2: Run tests to verify they fail**

Run:
```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- FAIL because the portfolio prompt is not gate-aware enough yet

**Step 3: Update the portfolio prompt**

Modify `src/agents/prompts/portfolio.ts` so the fallback instructions explicitly say:
- when `KYTE_GATE` is denied and `intent_mode=action`, handle the turn directly in portfolio
- when `reason=no_account`, ask only for email if missing; otherwise use `connect_kyte_account`
- when `reason=plan_too_low` or `subscription_expired`, use `get_kyte_upgrade_link` with `offered_plan`
- when `intent_mode=informational`, answer the feature or pricing question first and do not push an upgrade CTA unless the user is trying to activate the feature now
- when `intent_mode=ambiguous`, ask one clarifying question and do not act yet
- do not surface the same upgrade pitch repeatedly
- do not ask the user to repeat the blocked request after `kyte_connected` if replay is available

Important note for the implementer:
- Stage 1 intentionally uses prompt-guided direct portfolio handling here
- this is deliberate, because we want to prove the gating loop before introducing built-in skill primitives
- do not start inventing a partial built-in skill system in this stage

**Step 4: Re-run the tests**

Run:
```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/prompts/portfolio.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "feat: teach portfolio to handle gated kyte turns directly"
```

### Task 5: Final Verification and Stage-1 Documentation

**Files:**
- Create: `docs/architecture/kyte-feature-gating-v1.md`
- Modify: `README.md`

**Step 1: Write the architecture doc**

Create `docs/architecture/kyte-feature-gating-v1.md` covering:
- why Stage 1 keeps deterministic gate logic outside prompt text
- why Stage 1 handles the gated flow directly in portfolio instead of introducing built-in skills yet
- why `requiredPlan` and `offeredPlan` are different
- why `pendingUserIntent` is cache-backed
- why the rollout is limited to the Phase 1 allowlist
- what remains deferred to Stage 2

Update `README.md` with a short note on:
- `KYTE_GATE`
- upgrade deeplink generation
- cache-backed replay continuity

**Step 2: Run full verification**

Run:
```bash
pnpm run type-check
pnpm test -- src/__tests__/agents/kyte/KyteFeatureIntentResolver.spec.ts src/__tests__/agents/kyte/KyteOfferPlanResolver.spec.ts src/__tests__/agents/kyte/KyteGateResolver.spec.ts src/__tests__/agents/contracts/kyteGate.contract.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/integration/agent-runtime.spec.ts src/__tests__/tools/shared/getKyteUpgradeLink.tool.spec.ts src/__tests__/tools/portfolio-tools.spec.ts
```

Expected:
- type-check exits `0`
- test suite exits `0`
- guest inventory action flows to connect assistance
- blocked upgrade flow uses `offered_plan`
- informational feature questions do not trigger connect/upgrade
- `kyte_connected` can replay cached pending intent

**Step 3: Commit**

```bash
git add docs/architecture/kyte-feature-gating-v1.md README.md
git commit -m "docs: describe kyte feature gating v1"
```

## Assumptions
- Stage 1 is intentionally portfolio-native and does not introduce built-in skill primitives yet.
- The Kyte support agent path may still exist on disk after Stage 1, but the gating flow must not depend on it.
- The offer-plan policy is explicit and may recommend a plan above the feature minimum.

## Hand-Off Note
- This stage is the safe rollout stage. Optimize for determinism, observability, and user trust.
- Do not broaden the rollout beyond the Phase 1 allowlist in this stage.
- Do not combine this work with deleting legacy Kyte support files.
