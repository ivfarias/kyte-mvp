# Runtime Routing & Post-Connect Fixes Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Fix the six verified failures from the forensic audit (session `dev-session-20260325-220605`) by replacing keyword-dependent routing with LLM-assisted semantic classification, adding post-connect continuation state, adding expertise skills to the capability report, configuring access/download URLs, and creating a Kyte store data query tool.

**Architecture:** The routing layer (`TurnAnalysis.ts`, `KyteFeatureIntentResolver.ts`, `RuntimeSelection.ts`) currently uses ~250 hardcoded keyword patterns to decide which tools, skills, and contracts the LLM receives each turn. This plan replaces that with a hybrid approach: keep deterministic checks for binary facts (account exists, plan level, active locks) and safety policy; add a lightweight LLM structured-output call that classifies intent semantically when the deterministic layer returns `primaryIntent: 'general'`. Post-connect state is persisted in cache so turns after signup retain the `kyte` bundle.

**Tech Stack:** TypeScript, Vitest, OpenAI Agents JS SDK (`@openai/agents`), Zod, in-memory cache (`CacheService`)

**Evidence base:** All changes trace back to verified findings in `docs/plans/2026-03-25-forensic-audit-runtime-behavior.md` and source code inspection. Each item below cites the exact evidence.

---

## Phase 1: Trivial Config + Additive Renderer Fixes (no behavioral risk)

---

### Task 1: Set KYTE_ACCESS_URL and KYTE_DOWNLOAD_URL defaults for dev environment

- **ID:** FIX-4A
- **Title:** Add non-empty KYTE_ACCESS_URL and KYTE_DOWNLOAD_URL to .env.example and dev config
- **Problem being fixed:** Post-connect reply says "Abra a Kyte e..." with no link because both env vars default to empty string.
- **Verified evidence:** `src/shared/config/config.ts:317-318` — `accessUrl: (parsed.KYTE_ACCESS_URL || '').trim()` and `downloadUrl: (parsed.KYTE_DOWNLOAD_URL || '').trim()`. Session log `tools.json` shows `connect_kyte_account` returned `{connected: true}` but reply had no URL. `PortfolioAgent.ts:848-850` — `accessTarget` resolves to empty string, falls back to generic "Abra a Kyte e".
- **Root cause:** Env vars `KYTE_ACCESS_URL` and `KYTE_DOWNLOAD_URL` are not set in any checked-in config. The code correctly reads them but they are absent.
- **Exact files affected:**
  - `.env.example` (or equivalent dev config file) — add two env vars
  - `src/shared/config/config.ts:317-318` — no code change needed, config reads from env already
- **Change required:** Add these lines to `.env.example`:
  ```
  KYTE_ACCESS_URL=https://app.kyte.com/acessar
  KYTE_DOWNLOAD_URL=https://onelink.kyte.com/download
  ```
- **Why this fixes root cause:** `buildKytePostConnectReply()` at `PortfolioAgent.ts:848-850` reads `config.kyteAuth.accessUrl`. When non-empty, it emits `"Abra https://app.kyte.com/acessar e ..."` instead of generic `"Abra a Kyte e ..."`. Same for download URL at line 857.
- **Dependencies/preconditions:** `UNVERIFIED — confirm the actual production URLs with the Kyte team before merging to stage/prod. The URLs above are placeholders based on common Kyte patterns.`
- **Risks introduced:** None. Additive config change. Empty-string fallback still works if vars are unset.
- **Acceptance test:** Run the existing `config.kyteAuth.test.ts` with the env vars set. Verify `config.kyteAuth.accessUrl === 'https://app.kyte.com/acessar'` and `config.kyteAuth.downloadUrl === 'https://onelink.kyte.com/download'`.
- **Status:** READY (code change is trivial; URL values need confirmation)

**Files:**
- Modify: `.env.example` (add 2 lines)
- Test: `src/shared/config/__tests__/config.kyteAuth.test.ts`

**Step 1: Add env vars to .env.example**

Add at the end of the kyteAuth section:
```
KYTE_ACCESS_URL=https://app.kyte.com/acessar
KYTE_DOWNLOAD_URL=https://onelink.kyte.com/download
```

**Step 2: Write failing test**

In `src/shared/config/__tests__/config.kyteAuth.test.ts`, add:
```typescript
it('reads KYTE_ACCESS_URL and KYTE_DOWNLOAD_URL from env when set', () => {
  // This test verifies the config mapping. The actual env injection
  // depends on test harness setup; if the test already mocks env,
  // extend the mock to include these vars.
  process.env.KYTE_ACCESS_URL = 'https://app.kyte.com/acessar';
  process.env.KYTE_DOWNLOAD_URL = 'https://onelink.kyte.com/download';

  // Re-import or re-evaluate config here per test harness pattern
  // Verify:
  expect(config.kyteAuth.accessUrl).toBe('https://app.kyte.com/acessar');
  expect(config.kyteAuth.downloadUrl).toBe('https://onelink.kyte.com/download');
});
```

**Step 3: Run test**

Run: `npx vitest run src/shared/config/__tests__/config.kyteAuth.test.ts -v`

**Step 4: Commit**

```bash
git add .env.example src/shared/config/__tests__/config.kyteAuth.test.ts
git commit -m "fix(config): set KYTE_ACCESS_URL and KYTE_DOWNLOAD_URL defaults for dev"
```

---

### Task 2: Include accessUrl and downloadUrl in connect_kyte_account tool result for new users

- **ID:** FIX-4B
- **Title:** Attach `accessUrl` and `downloadUrl` to the `connected: true` tool result so the LLM has the URLs in its context
- **Problem being fixed:** `connect_kyte_account` returns `{connected: true, connection_kind: 'new_user', subscription: {...}}` with no URLs. Even when config URLs are set (Task 1), the LLM never sees them in the tool result — only the deterministic `buildKytePostConnectReply()` uses them. If the deterministic path is bypassed or changed, the LLM has no URL information.
- **Verified evidence:** `src/agents/kyte/KyteAccountConnectionService.ts:31-32` — `ConnectKyteAccountResult` type for `connected: true` has fields `connected`, `connection_kind`, `subscription` only. No `accessUrl`/`downloadUrl`.
- **Root cause:** The `ConnectKyteAccountResult` type was designed before URLs were added to config. The URLs are read by `resolvePostConnectContext()` directly from config, never from the tool result.
- **Exact files affected:**
  - `src/agents/kyte/KyteAccountConnectionService.ts:31-32` — extend the `connected: true` branch of `ConnectKyteAccountResult`
  - `src/agents/kyte/KyteAccountConnectionService.ts` — wherever `{ connected: true, connection_kind, subscription }` is returned, add the two URL fields
  - `src/tools/shared/connectKyteAccount.tool.ts` — no change needed if the service returns the fields
- **Change required:**
  1. Change `ConnectKyteAccountResult` line 32 from:
     ```typescript
     | { connected: true; connection_kind: ConnectionKind; subscription: ProfileSubscriptionPayload }
     ```
     to:
     ```typescript
     | { connected: true; connection_kind: ConnectionKind; subscription: ProfileSubscriptionPayload; accessUrl: string; downloadUrl: string }
     ```
  2. At every return site where `{ connected: true, ... }` is constructed, add:
     ```typescript
     accessUrl: config.kyteAuth.accessUrl,
     downloadUrl: config.kyteAuth.downloadUrl,
     ```
- **Why this fixes root cause:** The LLM receives tool results in its context. With URLs in the tool result, the LLM can include them in its response even if the deterministic post-connect reply path is changed or disabled.
- **Dependencies/preconditions:** Task 1 (env vars must be set for URLs to be non-empty)
- **Risks introduced:** The tool result payload grows by ~100 bytes. No behavioral change — the URLs are informational fields.
- **Acceptance test:**
  ```typescript
  it('includes accessUrl and downloadUrl in connected result', async () => {
    const result = await service.connect({ wid: '5511999', email: 'test@test.com' });
    expect(result).toMatchObject({
      connected: true,
      accessUrl: expect.any(String),
      downloadUrl: expect.any(String),
    });
  });
  ```
- **Status:** READY

**Files:**
- Modify: `src/agents/kyte/KyteAccountConnectionService.ts:31-32` (type) + all return sites of `connected: true`
- Test: `src/__tests__/agents/kyte/KyteAccountConnectionService.spec.ts`

**Step 1: Write the failing test**

Add to `KyteAccountConnectionService.spec.ts`:
```typescript
it('includes accessUrl and downloadUrl in connected:true results', async () => {
  // Use existing test setup for a successful new_user connection
  const result = await service.connect({ wid, email: 'test@test.com' });
  assert(result.connected === true);
  expect(result).toHaveProperty('accessUrl');
  expect(result).toHaveProperty('downloadUrl');
  expect(typeof result.accessUrl).toBe('string');
  expect(typeof result.downloadUrl).toBe('string');
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/agents/kyte/KyteAccountConnectionService.spec.ts -v`
Expected: FAIL — `accessUrl` property does not exist on result.

**Step 3: Modify the type and all return sites**

In `KyteAccountConnectionService.ts:32`, change the type.
At every `return { connected: true, connection_kind, subscription }` site, add the two fields from `config.kyteAuth`.

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/__tests__/agents/kyte/KyteAccountConnectionService.spec.ts -v`
Expected: PASS

**Step 5: Commit**

```bash
git add src/agents/kyte/KyteAccountConnectionService.ts src/__tests__/agents/kyte/KyteAccountConnectionService.spec.ts
git commit -m "fix(kyte-auth): include accessUrl and downloadUrl in connect result"
```

---

### Task 3: Add expertise skill domains to CapabilityRenderer

- **ID:** FIX-3A
- **Title:** Add a "Posso te orientar sobre" section to the capability report that lists expertise skill domains
- **Problem being fixed:** `renderCapabilityReport()` renders three buckets: (1) tool friendly names, (2) blocked Kyte features, (3) operator-only. Expertise skills (finance, operations, retail, digital) are completely absent. A user who triggers the capability listing will never learn about these capabilities.
- **Verified evidence:** `src/agents/runtime/CapabilityRenderer.ts:227-364` — complete renderer has zero references to expertise or specialist skills. `src/agents/skills/builtin/specialists.ts:49-183` — four `expertise_*` skills exist with defined domains.
- **Root cause:** The renderer was built to show tools and Kyte features. Expertise skills were added later and never integrated into the renderer.
- **Exact files affected:**
  - `src/agents/runtime/CapabilityRenderer.ts:236-249` — add expertise domain lines to bucket 1 after tool lines
- **Change required:** After line 249 (end of tool friendly names loop) and before line 251 (operator skill check), insert:

  ```typescript
  // Expertise domains — always available as conversational guidance
  const EXPERTISE_DOMAINS: Record<'pt-BR' | 'en' | 'es', string[]> = {
    'pt-BR': [
      'Marketing digital e vendas online',
      'Finanças e controle de caixa',
      'Operações e gestão de estoque',
      'Fidelização e retenção de clientes',
    ],
    en: [
      'Digital marketing and online sales',
      'Finance and cash flow management',
      'Operations and inventory management',
      'Customer retention and loyalty',
    ],
    es: [
      'Marketing digital y ventas en línea',
      'Finanzas y flujo de caja',
      'Operaciones y gestión de inventario',
      'Fidelización y retención de clientes',
    ],
  };

  for (const domain of EXPERTISE_DOMAINS[lang]) {
    bucket1Lines.push(`• ${domain}`);
  }
  ```

- **Why this fixes root cause:** Expertise skills become visible in the capability report. Users who ask "what can you do?" will see these domains listed alongside tools.
- **Dependencies/preconditions:** None.
- **Risks introduced:** The capability report becomes longer. Four additional lines per language. No behavioral risk — these are informational lines in a deterministic renderer.
- **Acceptance test:**
  ```typescript
  it('includes expertise domains in bucket 1', () => {
    const output = renderCapabilityReport({
      runtimeSelection: makeMinimalSelection({ activeBundles: ['core'] }),
      locale: 'pt-BR',
    });
    expect(output).toContain('Marketing digital');
    expect(output).toContain('Finanças');
    expect(output).toContain('Operações');
    expect(output).toContain('Fidelização');
  });
  ```
- **Status:** READY

**Files:**
- Modify: `src/agents/runtime/CapabilityRenderer.ts:249` (insert after line 249)
- Test: `src/__tests__/agents/runtime/CapabilityRenderer.spec.ts`

**Step 1: Write the failing test**

Add to `CapabilityRenderer.spec.ts`:
```typescript
it('includes expertise domains in bucket 1 of capability report', () => {
  const output = renderCapabilityReport({
    runtimeSelection: {
      analysis: {
        primaryIntent: 'capability_listing',
        capabilityListRequest: true,
        kyteFeatureGate: null,
        // ... fill from existing test helpers in this file
      },
      activeBundles: ['core'],
      exposedToolNames: ['get_user_profile', 'suggest_kyte'],
      resolvedSkills: [],
      deterministicRenderer: 'capability_report',
      promptSource: 'local_shell',
      policyFlags: {
        requiresToolProof: false,
        requiresCapabilityEvidence: true,
        requiresMixedIntentClarification: false,
        requiresAuthContinuation: false,
      },
    } as RuntimeSelection,
    locale: 'pt-BR',
  });
  expect(output).toContain('Marketing digital e vendas online');
  expect(output).toContain('Finanças e controle de caixa');
  expect(output).toContain('Operações e gestão de estoque');
  expect(output).toContain('Fidelização e retenção de clientes');
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/agents/runtime/CapabilityRenderer.spec.ts -v`
Expected: FAIL — none of the expertise strings found in output.

**Step 3: Add the expertise domains to the renderer**

Insert the code block described above at `CapabilityRenderer.ts` after line 249.

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/__tests__/agents/runtime/CapabilityRenderer.spec.ts -v`
Expected: PASS

**Step 5: Run all CapabilityRenderer tests**

Run: `npx vitest run src/__tests__/agents/runtime/CapabilityRenderer.spec.ts -v`
Expected: All existing tests still pass (bucket structure unchanged, new lines are additive).

**Step 6: Commit**

```bash
git add src/agents/runtime/CapabilityRenderer.ts src/__tests__/agents/runtime/CapabilityRenderer.spec.ts
git commit -m "feat(capability-renderer): add expertise skill domains to capability report"
```

---

## Phase 2: Post-Connect Continuation State

---

### Task 4: Add `postConnectFeature` to cache after successful connection

- **ID:** FIX-2A
- **Title:** Persist a `postConnectFeature` cache entry after `connect_kyte_account` succeeds, storing the detected feature key
- **Problem being fixed:** After `connect_kyte_account` succeeds, `PortfolioAgent.ts:629-630` clears `pendingUserIntent`. On the next turn, `analyzeTurn()` has no memory of the prior intent. The routing layer classifies the next message as `primaryIntent: 'general'` and strips all Kyte tools.
- **Verified evidence:** Session log `runtime-turns.json` Turn 5: `primaryIntent: "general"`, `activeBundles: ["core"]`, `kyteFeatureGate: null`, `hasPendingKyteFlow: false`. The user asked "Você pode me ajudar/ensinar como configura isso?" and got no Kyte tools.
- **Root cause:** `clearPendingUserIntent()` at line 630 erases the only cross-turn state. No replacement state is written.
- **Exact files affected:**
  - `src/agents/PortfolioAgent.ts:629-630` — after clearing pending intent, persist a new `postConnectFeature` cache entry
  - `src/agents/PortfolioAgent.ts` — add three private methods: `postConnectFeatureCacheKey(wid)`, `getPostConnectFeature(cache, wid)`, `persistPostConnectFeature(cache, wid, feature)`, `clearPostConnectFeature(cache, wid)`
- **Change required:**
  1. Add a constant at line ~140 (next to `PENDING_USER_INTENT_TTL_MS`):
     ```typescript
     private static readonly POST_CONNECT_FEATURE_TTL_MS = 10 * 60 * 1000; // 10 minutes — covers ~5 turns
     ```
  2. Add cache helper methods after line 1335 (after `clearPendingUserIntent`):
     ```typescript
     private postConnectFeatureCacheKey(wid: string): string {
       return `postConnectFeature:${wid}`;
     }

     private getPostConnectFeature(cache: CacheServiceContext | undefined, wid: string): string | null {
       const value = cache?.get?.<string>(this.postConnectFeatureCacheKey(wid));
       return typeof value === 'string' && value.trim() ? value : null;
     }

     private persistPostConnectFeature(cache: CacheServiceContext | undefined, wid: string, feature: string): void {
       cache?.set?.(this.postConnectFeatureCacheKey(wid), feature, PortfolioAgent.POST_CONNECT_FEATURE_TTL_MS);
     }

     private clearPostConnectFeature(cache: CacheServiceContext | undefined, wid: string): void {
       cache?.delete?.(this.postConnectFeatureCacheKey(wid));
     }
     ```
  3. At line 629-631, change from:
     ```typescript
     if (!exactLoginLinkReply && exactPostConnectReply && postConnectPendingUserIntent) {
       this.clearPendingUserIntent(cache, prepared.tenantScope.wid);
     }
     ```
     to:
     ```typescript
     if (!exactLoginLinkReply && exactPostConnectReply && postConnectPendingUserIntent) {
       const postConnectContext = this.resolvePostConnectContext({
         connectResult: latestNewConnectResult,
         pendingIntent: postConnectPendingUserIntent,
       });
       if (postConnectContext?.feature) {
         this.persistPostConnectFeature(cache, prepared.tenantScope.wid, postConnectContext.feature);
       }
       this.clearPendingUserIntent(cache, prepared.tenantScope.wid);
     }
     ```

- **Why this fixes root cause:** After connection, `postConnectFeature` is in cache with the detected feature key (e.g., `'online_payment'`). Task 5 will read this value in the routing layer to keep the `kyte` bundle active.
- **Dependencies/preconditions:** None. Cache infrastructure already exists.
- **Risks introduced:** A new cache key is written. TTL of 10 minutes ensures it auto-expires. No risk of stale state beyond 10 minutes.
- **Acceptance test:**
  ```typescript
  it('persists postConnectFeature in cache after direct connect success', async () => {
    // Setup: user has pending intent "pagamento online + pdv"
    // Action: connect_kyte_account returns {connected: true, connection_kind: 'new_user'}
    // Verify: cache.get('postConnectFeature:{wid}') === 'online_payment'
  });
  ```
- **Status:** READY

**Files:**
- Modify: `src/agents/PortfolioAgent.ts:140` (constant), `:629-631` (persist logic), `:1335+` (helper methods)
- Test: `src/__tests__/PortfolioAgent.spec.ts`

**Step 1: Write the failing test**

Add to `PortfolioAgent.spec.ts`:
```typescript
it('persists postConnectFeature in cache after direct connect with a feature intent', async () => {
  // Use existing test setup that triggers connect_kyte_account
  // with a pending intent containing "pagamento online"
  // After the run, verify:
  const cached = cache.get('postConnectFeature:' + wid);
  expect(cached).toBe('online_payment');
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/PortfolioAgent.spec.ts -t "persists postConnectFeature" -v`
Expected: FAIL — cache key does not exist.

**Step 3: Implement the cache helpers and persist logic**

Apply the three changes described above to `PortfolioAgent.ts`.

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/__tests__/PortfolioAgent.spec.ts -t "persists postConnectFeature" -v`
Expected: PASS

**Step 5: Run all PortfolioAgent tests**

Run: `npx vitest run src/__tests__/PortfolioAgent.spec.ts -v`
Expected: All existing tests pass. The new cache write does not affect any existing assertion because no existing test reads `postConnectFeature:*`.

**Step 6: Commit**

```bash
git add src/agents/PortfolioAgent.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "feat(post-connect): persist postConnectFeature in cache after successful connection"
```

---

### Task 5: Read `postConnectFeature` in `resolveActiveBundles` to keep `kyte` bundle active

- **ID:** FIX-2B
- **Title:** When `postConnectFeature` is in cache, include the `kyte` bundle in active bundles
- **Problem being fixed:** After signup, the next turn's routing classifies as `primaryIntent: 'general'` because `kyteFeatureGate` is null and `hasPendingKyteFlow` is false (cleared in Task 4). The `kyte` bundle is not included, so `search_kyte_docs`, `get_kyte_price`, and other Kyte tools are stripped.
- **Verified evidence:** Session log Turn 5: `activeBundles: ["core"]`, `kyteFeatureGate: null`. `RuntimeSelection.ts:171-194` — `resolveActiveBundles()` only adds `kyte` when `kyteFeatureGate` is truthy OR `kyteFlowContinuation` is true.
- **Root cause:** `resolveActiveBundles()` has no mechanism to keep `kyte` active after a successful connection. It only looks at the current turn's feature gate and flow continuation state.
- **Exact files affected:**
  - `src/agents/runtime/TurnAnalysis.ts:75-83` — add `postConnectFeature: string | null` to `analyzeTurn()` input
  - `src/agents/runtime/types.ts:23-44` — add `postConnectFeature: string | null` to `TurnAnalysis` interface
  - `src/agents/runtime/RuntimeSelection.ts:171-194` — read `postConnectFeature` in `resolveActiveBundles()`
- **Change required:**
  1. In `types.ts`, add after line 36 (`kyteAuthContinuation: boolean;`):
     ```typescript
     postConnectFeature: string | null;
     ```
  2. In `TurnAnalysis.ts:75-83`, add `postConnectFeature: string | null;` to the input type (after `cachedPendingUserIntent`):
     ```typescript
     postConnectFeature: string | null;
     ```
  3. In `TurnAnalysis.ts`, include it in the return object (after line 137):
     ```typescript
     postConnectFeature: input.postConnectFeature,
     ```
  4. In `RuntimeSelection.ts:171-194`, change `resolveActiveBundles()`:
     ```typescript
     function resolveActiveBundles(input: {
       analysis: TurnAnalysis;
       operatorSkillManagement: boolean;
     }): PortfolioToolBundle[] {
       const bundles: PortfolioToolBundle[] = ['core'];

       if (input.analysis.kyteFeatureGate || input.analysis.kyteFlowContinuation || input.analysis.postConnectFeature) {
         bundles.push('kyte');
       }
       // ... rest unchanged
     ```
  5. In `PortfolioAgent.ts` wherever `analyzeTurn()` is called, pass `postConnectFeature: this.getPostConnectFeature(cache, wid)`.

- **Why this fixes root cause:** When `postConnectFeature` is in cache (set by Task 4), the `kyte` bundle stays active for subsequent turns. The LLM gets access to `search_kyte_docs`, `get_kyte_price`, and other Kyte tools to guide the user through feature setup.
- **Dependencies/preconditions:** Task 4 (cache write must exist).
- **Risks introduced:** The `kyte` bundle stays active for up to 10 minutes (Task 4 TTL) after connection. This is intentional — a user who just connected should have Kyte tools available. The bundle adds 4 tools to the LLM context.
- **Acceptance test:**
  ```typescript
  it('includes kyte bundle when postConnectFeature is in cache', () => {
    const analysis = analyzeTurn({
      message: 'me ajuda a configurar isso?',
      runContext: makeContext(),
      userSkills: [],
      operatorSkillManagement: false,
      cachedPendingUserIntent: null,
      heartbeatContext: null,
      postConnectFeature: 'online_payment',
    });
    const selection = resolveRuntimeSelection({
      analysis,
      userSkills: [],
      operatorSkillManagement: false,
      enableUserSkills: false,
    });
    expect(selection.activeBundles).toContain('kyte');
  });
  ```
- **Status:** READY

**Files:**
- Modify: `src/agents/runtime/types.ts:36` (add field)
- Modify: `src/agents/runtime/TurnAnalysis.ts:75-83` (add input param), `:137` (add to return)
- Modify: `src/agents/runtime/RuntimeSelection.ts:177` (add condition)
- Modify: `src/agents/PortfolioAgent.ts` (pass postConnectFeature to analyzeTurn)
- Test: `src/__tests__/agents/runtime/TurnAnalysis.spec.ts`
- Test: `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`

**Step 1: Write failing test for TurnAnalysis**

Add to `TurnAnalysis.spec.ts`:
```typescript
it('passes postConnectFeature through to analysis output', () => {
  const analysis = analyzeTurn({
    message: 'me ajuda a configurar?',
    runContext: makeContext(),
    userSkills: [],
    operatorSkillManagement: false,
    cachedPendingUserIntent: null,
    heartbeatContext: null,
    postConnectFeature: 'online_payment',
  });
  expect(analysis.postConnectFeature).toBe('online_payment');
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/__tests__/agents/runtime/TurnAnalysis.spec.ts -v`
Expected: FAIL — `postConnectFeature` not in type / not returned.

**Step 3: Add `postConnectFeature` to types.ts, TurnAnalysis.ts input, and TurnAnalysis.ts return**

Apply changes to `types.ts:36`, `TurnAnalysis.ts:75-83`, `TurnAnalysis.ts:137`.

**Step 4: Run TurnAnalysis test to verify it passes**

Run: `npx vitest run src/__tests__/agents/runtime/TurnAnalysis.spec.ts -v`
Expected: PASS

**Step 5: Write failing test for RuntimeSelection**

Add to `RuntimeSelection.spec.ts`:
```typescript
it('includes kyte bundle when postConnectFeature is set', () => {
  const analysis = makeAnalysis({
    postConnectFeature: 'online_payment',
    kyteFeatureGate: null,
    kyteFlowContinuation: false,
  });
  const selection = resolveRuntimeSelection({
    analysis,
    userSkills: [],
    operatorSkillManagement: false,
    enableUserSkills: false,
  });
  expect(selection.activeBundles).toContain('kyte');
});
```

**Step 6: Run test to verify it fails**

Run: `npx vitest run src/__tests__/agents/runtime/RuntimeSelection.spec.ts -v`
Expected: FAIL — `kyte` not in activeBundles when only `postConnectFeature` is set.

**Step 7: Add `postConnectFeature` check to `resolveActiveBundles` in RuntimeSelection.ts:177**

Change line 177 from:
```typescript
if (input.analysis.kyteFeatureGate || input.analysis.kyteFlowContinuation) {
```
to:
```typescript
if (input.analysis.kyteFeatureGate || input.analysis.kyteFlowContinuation || input.analysis.postConnectFeature) {
```

**Step 8: Run RuntimeSelection test to verify it passes**

Run: `npx vitest run src/__tests__/agents/runtime/RuntimeSelection.spec.ts -v`
Expected: PASS

**Step 9: Update PortfolioAgent to pass postConnectFeature**

Find the call to `analyzeTurn()` in `PortfolioAgent.ts` and add `postConnectFeature: this.getPostConnectFeature(cache, wid)` to the input object.

**Step 10: Run all affected test suites**

Run: `npx vitest run src/__tests__/agents/runtime/ src/__tests__/PortfolioAgent.spec.ts -v`
Expected: All pass.

**Step 11: Commit**

```bash
git add src/agents/runtime/types.ts src/agents/runtime/TurnAnalysis.ts src/agents/runtime/RuntimeSelection.ts src/agents/PortfolioAgent.ts src/__tests__/agents/runtime/TurnAnalysis.spec.ts src/__tests__/agents/runtime/RuntimeSelection.spec.ts
git commit -m "feat(post-connect): keep kyte bundle active when postConnectFeature is in cache"
```

---

### Task 6: Clear `postConnectFeature` when user starts a new topic

- **ID:** FIX-2C
- **Title:** Clear the `postConnectFeature` cache entry when the routing layer detects a new non-Kyte intent
- **Problem being fixed:** Without clearing, the `kyte` bundle stays active for the full 10-minute TTL even if the user moves to a completely unrelated topic (e.g., heartbeat reminder, general chat). This wastes token budget on unused Kyte tools.
- **Verified evidence:** N/A — this is a design decision for the new state, not a fix for an observed bug.
- **Root cause:** The 10-minute TTL is a safety net but not a precise cleanup mechanism.
- **Exact files affected:**
  - `src/agents/PortfolioAgent.ts` — in `preparePortfolioSession()` or the main orchestration method, after `analyzeTurn()` completes: if `postConnectFeature` is set AND `primaryIntent` is not `'general'` and not `'kyte'` (i.e., user explicitly triggered a different intent like heartbeat or research), clear it.
- **Change required:** After the `analyzeTurn()` call in the orchestration flow, add:
  ```typescript
  const postConnectFeature = this.getPostConnectFeature(cache, wid);
  if (postConnectFeature && analysis.primaryIntent !== 'general' && analysis.primaryIntent !== 'kyte') {
    this.clearPostConnectFeature(cache, wid);
  }
  ```
- **Why this fixes root cause:** Prevents stale Kyte tools from polluting unrelated turns. Only `'general'` (where the user might be continuing setup questions) and `'kyte'` (where Kyte tools are needed by definition) preserve the state.
- **Dependencies/preconditions:** Task 4, Task 5.
- **Risks introduced:** If the user says something that triggers heartbeat detection (e.g., "me lembra de configurar isso amanhã"), the post-connect state is cleared. This is acceptable — heartbeat takes priority.
- **Acceptance test:**
  ```typescript
  it('clears postConnectFeature when user triggers a non-kyte intent', async () => {
    // Setup: postConnectFeature:'online_payment' in cache
    // Action: user sends "me lembra de fazer isso amanhã" (heartbeat intent)
    // Verify: postConnectFeature is cleared from cache
  });
  ```
- **Status:** READY

**Files:**
- Modify: `src/agents/PortfolioAgent.ts` (add clearing logic after analyzeTurn)
- Test: `src/__tests__/PortfolioAgent.spec.ts`

**Step 1: Write the failing test**

**Step 2: Run to verify failure**

**Step 3: Implement the clearing logic**

**Step 4: Run to verify pass**

**Step 5: Commit**

```bash
git add src/agents/PortfolioAgent.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "feat(post-connect): clear postConnectFeature on non-kyte intent"
```

---

## Phase 3: Semantic Intent Classification (Root Cause Fix)

---

### Task 7: Create `SemanticIntentClassifier` module with structured output schema

- **ID:** FIX-1A
- **Title:** Create a new module that uses a lightweight LLM structured-output call to classify user intent when the deterministic layer returns `general`
- **Problem being fixed:** The deterministic routing layer (`analyzeTurn` → `resolveKyteFeatureIntent` → `classifyIntentMode`) depends on ~250 hardcoded keyword patterns. Any user message that does not contain an expected substring falls to `primaryIntent: 'general'` with stripped capabilities. This causes Issues 1, 3, 4, and 6.
- **Verified evidence:**
  - `KyteFeatureIntentResolver.ts:18-31` — ACTION_PATTERNS has 12 entries. "procurando", "buscando", "looking for", "I need" are absent.
  - `KyteFeatureIntentResolver.ts:65-72` — `classifyIntentMode()` defaults to `'ambiguous'` when no pattern matches.
  - `specialists.ts:18-34` — `kai_capability_listing` triggers miss "que skills" (user said "que skills", triggers have "quais skills").
  - `specialists.ts:55-70` — `expertise_finance_advisor` triggers miss "financas" (user said "financas", triggers have "fluxo de caixa", "despesas", "lucro").
  - Session Turn 2: "estou procurando" → ambiguous → rigid A/B/C menu.
  - Session Turn 7: "que skills voce tem disponiveis" → no trigger match → LLM hallucinated a list.
  - Session Turn 8: "marketing, financas" → no trigger match → "no momento minhas habilidades sao as que listei".
- **Root cause:** The routing layer uses substring matching against a finite word list. Natural language is infinite. Three languages compound the problem.
- **Exact files affected:**
  - Create: `src/agents/runtime/SemanticIntentClassifier.ts`
- **Change required:** Create the module with:
  1. A Zod schema for the classification output:
     ```typescript
     import { z } from 'zod';

     export const SemanticIntentSchema = z.object({
       domain: z.enum([
         'kyte_feature',
         'expertise_finance',
         'expertise_operations',
         'expertise_retail',
         'expertise_digital',
         'capability_query',
         'general',
       ]),
       kyteFeatureKey: z.enum([
         'inventory_control',
         'supplier_management',
         'cash_flow_management',
         'online_catalog_orders',
         'online_payment',
         'delivery_options',
         'product_variations',
         'open_orders_management',
         'customer_credit',
       ]).nullable(),
       intentMode: z.enum(['action', 'informational', 'discovery']).nullable(),
       confidence: z.number().min(0).max(1),
     });

     export type SemanticIntent = z.infer<typeof SemanticIntentSchema>;
     ```
  2. A classification function that takes the current message + a one-line summary of the last 2 turns (from conversation history available in the agent context):
     ```typescript
     export async function classifyIntent(input: {
       message: string;
       recentContext: string; // e.g. "User just connected a Kyte account for online payment + POS"
       locale: string;
     }): Promise<SemanticIntent>
     ```
  3. The function calls the same model (or a cheaper model) with a system prompt that instructs classification, using Zod-validated structured output via the OpenAI SDK's `response_format` with `json_schema`.
  4. A fallback: if the LLM call fails (timeout, error), return `{ domain: 'general', kyteFeatureKey: null, intentMode: null, confidence: 0 }`.

- **Why this fixes root cause:** The LLM understands "estou procurando um sistema de pagamento online" as a product discovery intent without needing "procurando" in a keyword list. It understands "que skills voce tem" and "quais skills" as the same intent. It handles Portuguese, English, and Spanish natively.
- **Dependencies/preconditions:** Access to the OpenAI API (already available — the system uses `gpt-5-mini` per `agent-setup.json`).
- **Risks introduced:**
  - Adds ~100-300ms latency per turn (only when deterministic classifier returns `general`).
  - LLM may hallucinate a domain. Mitigated by Zod validation — invalid output falls back to `general`.
  - Cost: one extra API call per ambiguous turn. Acceptable given the model is gpt-5-mini.
- **Acceptance test:**
  ```typescript
  it('classifies "estou procurando um sistema de pagamento online com pdv" as kyte_feature/online_payment/discovery', async () => {
    const result = await classifyIntent({
      message: 'Estou procurando um sistema de pagamento online, de preferencia que tenha pdv.',
      recentContext: '',
      locale: 'pt-BR',
    });
    expect(result.domain).toBe('kyte_feature');
    expect(result.kyteFeatureKey).toBe('online_payment');
    expect(result.intentMode).toBe('discovery');
  });

  it('classifies "que skills voce tem disponiveis" as capability_query', async () => {
    const result = await classifyIntent({
      message: 'Kai, que skills voce tem disponiveis?',
      recentContext: '',
      locale: 'pt-BR',
    });
    expect(result.domain).toBe('capability_query');
  });

  it('classifies "me ajuda com marketing" as expertise_digital', async () => {
    const result = await classifyIntent({
      message: 'Me ajuda com marketing?',
      recentContext: '',
      locale: 'pt-BR',
    });
    expect(result.domain).toBe('expertise_digital');
  });

  it('classifies "quiero cobrar en linea y vender en tienda" as kyte_feature/online_payment', async () => {
    const result = await classifyIntent({
      message: 'Quiero cobrar en linea y vender en tienda',
      recentContext: '',
      locale: 'es',
    });
    expect(result.domain).toBe('kyte_feature');
    expect(result.kyteFeatureKey).toBe('online_payment');
  });

  it('returns general with confidence 0 on LLM failure', async () => {
    // Mock API to throw
    const result = await classifyIntent({
      message: 'anything',
      recentContext: '',
      locale: 'pt-BR',
    });
    expect(result.domain).toBe('general');
    expect(result.confidence).toBe(0);
  });
  ```
- **Status:** READY

**Files:**
- Create: `src/agents/runtime/SemanticIntentClassifier.ts`
- Test: `src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts`

**Step 1: Write the failing tests (all 5 above)**

**Step 2: Run to verify they fail**

Run: `npx vitest run src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts -v`
Expected: FAIL — module does not exist.

**Step 3: Implement the module**

Create `SemanticIntentClassifier.ts` with the schema, classification function, system prompt, and fallback.

**Step 4: Run tests to verify they pass**

Run: `npx vitest run src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts -v`
Expected: All 5 pass. (Note: the LLM-dependent tests require either a live API call in CI or a mocked response. Use mocked responses for unit tests; add a separate integration test file for live validation.)

**Step 5: Commit**

```bash
git add src/agents/runtime/SemanticIntentClassifier.ts src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts
git commit -m "feat(routing): add SemanticIntentClassifier with structured LLM output"
```

---

### Task 8: Integrate `SemanticIntentClassifier` into `analyzeTurn` as a fallback

- **ID:** FIX-1B
- **Title:** When `analyzeTurn()` returns `primaryIntent: 'general'`, call `classifyIntent()` and override the analysis fields if the LLM returns a non-general domain with confidence > 0.6
- **Problem being fixed:** The deterministic routing layer falls to `general` for any message that doesn't hit a keyword. The semantic classifier can recover these cases.
- **Verified evidence:** All Issues 1, 3, 4, 6 stem from the `general` fallback.
- **Root cause:** `resolvePrimaryIntent()` at `TurnAnalysis.ts:72` returns `'general'` as the default. No secondary classification exists.
- **Exact files affected:**
  - `src/agents/runtime/TurnAnalysis.ts:75-145` — make `analyzeTurn()` async; add semantic fallback after deterministic analysis
  - `src/agents/PortfolioAgent.ts` — update call site to `await analyzeTurn()`
  - `src/agents/runtime/types.ts` — no change (TurnAnalysis type already has all needed fields)
- **Change required:**
  1. Change `analyzeTurn` to `async function analyzeTurn(...)` and change return type to `Promise<TurnAnalysis>`.
  2. After the current return statement (line 113-145), restructure:
     ```typescript
     const deterministicResult: TurnAnalysis = { /* current return object */ };

     // If deterministic routing found a specific intent, trust it
     if (deterministicResult.primaryIntent !== 'general') {
       return deterministicResult;
     }

     // Semantic fallback for unresolved turns
     const semantic = await classifyIntent({
       message: latestUserMessage,
       recentContext: input.recentContext ?? '',
       locale,
     });

     if (semantic.confidence < 0.6 || semantic.domain === 'general') {
       return deterministicResult;
     }

     // Apply semantic classification to override deterministic result
     return applySemanticOverride(deterministicResult, semantic);
     ```
  3. Add a helper `applySemanticOverride(analysis: TurnAnalysis, semantic: SemanticIntent): TurnAnalysis` that maps semantic domains to the correct TurnAnalysis fields:
     - `kyte_feature` → set `kyteFeatureGate` override, set `primaryIntent: 'kyte'`
     - `expertise_*` → add the matching skill ID to `specialistSkillCandidateIds`, set `primaryIntent: 'specialist'`
     - `capability_query` → set `capabilityListRequest: true`, set `primaryIntent: 'capability_listing'`
  4. Add `recentContext?: string` to the `analyzeTurn` input type.

- **Why this fixes root cause:** The LLM classifier recovers all the cases that the keyword matcher misses. The deterministic layer still runs first as a fast-path — no latency added for messages that already match keywords.
- **Dependencies/preconditions:** Task 7 (SemanticIntentClassifier must exist).
- **Risks introduced:**
  - `analyzeTurn` becomes async. All call sites must be updated. There is one primary call site in `PortfolioAgent.ts`.
  - The semantic classifier may misclassify. The 0.6 confidence threshold and the deterministic-first approach mitigate this.
  - If the LLM API is slow or down, the fallback returns the deterministic `general` result (no degradation).
- **Acceptance test:**
  ```typescript
  it('recovers "estou procurando pagamento online" from general to kyte via semantic fallback', async () => {
    const analysis = await analyzeTurn({
      message: 'Estou procurando um sistema de pagamento online com pdv',
      runContext: makeContext(),
      userSkills: [],
      operatorSkillManagement: false,
      cachedPendingUserIntent: null,
      heartbeatContext: null,
      postConnectFeature: null,
    });
    expect(analysis.primaryIntent).toBe('kyte');
  });

  it('recovers "que skills voce tem" from general to capability_listing via semantic fallback', async () => {
    const analysis = await analyzeTurn({
      message: 'Kai, que skills voce tem disponiveis?',
      runContext: makeContext(),
      userSkills: [],
      operatorSkillManagement: false,
      cachedPendingUserIntent: null,
      heartbeatContext: null,
      postConnectFeature: null,
    });
    expect(analysis.primaryIntent).toBe('capability_listing');
    expect(analysis.capabilityListRequest).toBe(true);
  });

  it('does not override deterministic result when deterministic is confident', async () => {
    const analysis = await analyzeTurn({
      message: 'quero ativar pagamento online',  // "quero" is in ACTION_PATTERNS
      runContext: makeContext(),
      userSkills: [],
      operatorSkillManagement: false,
      cachedPendingUserIntent: null,
      heartbeatContext: null,
      postConnectFeature: null,
    });
    // Should be 'kyte' from deterministic, not from semantic fallback
    expect(analysis.primaryIntent).toBe('kyte');
  });
  ```
- **Status:** READY

**Files:**
- Modify: `src/agents/runtime/TurnAnalysis.ts:75-145` (make async, add fallback)
- Modify: `src/agents/PortfolioAgent.ts` (await analyzeTurn)
- Test: `src/__tests__/agents/runtime/TurnAnalysis.spec.ts`

**Step 1-5:** Follow the TDD cycle as in previous tasks.

**Step 6: Update all call sites to await**

Grep for `analyzeTurn(` across the codebase and change each to `await analyzeTurn(`.

**Step 7: Run the full test suite**

Run: `npx vitest run -v`
Expected: All tests pass. Any test that calls `analyzeTurn` synchronously must be updated to async.

**Step 8: Commit**

```bash
git add src/agents/runtime/TurnAnalysis.ts src/agents/PortfolioAgent.ts src/__tests__/agents/runtime/TurnAnalysis.spec.ts
git commit -m "feat(routing): integrate semantic fallback into analyzeTurn for unresolved intents"
```

---

### Task 9: Handle `discovery` intentMode in the kyte gate skill resolution

- **ID:** FIX-1C
- **Title:** When the semantic classifier returns `intentMode: 'discovery'` for a kyte feature, route to `suggest_kyte` instead of the `kyte_feature_intent_clarify` (A/B/C menu) skill
- **Problem being fixed:** Currently, `kyte_feature_intent_clarify` fires for `intentModes: ['ambiguous']`. A "discovery" user ("I'm looking for...") should get a consultative suggestion, not a clarification menu.
- **Verified evidence:** Session Turn 2: user in discovery mode → routed to `kyte_feature_intent_clarify` → rigid A/B/C menu. `src/agents/skills/builtin/kyte.ts` — `kyte_feature_intent_clarify` has `when: { kyteGateAllowed: false, intentModes: ['ambiguous'] }`.
- **Root cause:** The system has no `discovery` intent mode. Everything that is not `action` or `informational` is `ambiguous`. `ambiguous` triggers a clarification mandate.
- **Exact files affected:**
  - `src/agents/kyte/KyteFeatureIntentResolver.ts:4` — add `'discovery'` to `KyteIntentMode` union
  - `src/agents/skills/builtin/kyte.ts` — add a new skill `kyte_feature_discovery_suggest` with `when: { kyteGateAllowed: false, intentModes: ['discovery'] }` and `allowedTools: ['suggest_kyte']`
  - `src/agents/contracts/content/` — create `kyte-discovery.mandate.md` with instructions for consultative suggestion behavior
- **Change required:**
  1. In `KyteFeatureIntentResolver.ts:4`:
     ```typescript
     export type KyteIntentMode = 'action' | 'informational' | 'ambiguous' | 'discovery';
     ```
  2. In `kyte.ts` (builtin skills), add before `kyte_feature_intent_clarify`:
     ```typescript
     {
       id: 'kyte_feature_discovery_suggest',
       name: 'Kyte feature discovery suggest',
       source: 'builtin',
       priority: 275, // between kyte_feature_support (280) and kyte_feature_intent_clarify (270)
       mandateFile: 'src/agents/contracts/content/kyte-discovery.mandate.md',
       allowedTools: ['suggest_kyte'],
       when: {
         kyteGateAllowed: false,
         kyteGateReasons: ['no_account'],
         intentModes: ['discovery'],
       },
       behavior: {
         goal: 'suggest Kyte as a solution to the user\'s expressed need with a consultative tone',
         responseStyle: 'supportive',
         questionPolicy: 'avoid_questions_when_possible',
         toolPolicy: 'prefer_existing_context',
       },
       rules: [
         'describe how Kyte addresses the specific need the user expressed',
         'do not present an A/B/C menu',
         'do not ask clarifying questions unless the need is genuinely unclear',
         'after suggesting, offer to help the user get started if they are interested',
       ],
     },
     ```
  3. Create `src/agents/contracts/content/kyte-discovery.mandate.md`:
     ```markdown
     # Kyte Discovery Branch — Behavioral Mandate

     ## Branch Condition
     KYTE_GATE: allowed=false, reason=no_account, intent_mode=discovery

     ## Response Style
     The user is exploring whether Kyte fits their needs. Respond consultatively:
     - Confirm that Kyte can address the specific need they described.
     - Mention 1-2 concrete Kyte capabilities that match their request.
     - Keep the tone warm and informative, not salesy.

     ## Next Step
     After suggesting, offer one clear next step: "Want me to help you get started?"
     Do not present multiple options as a menu.

     ## Hard Guardrail
     Never claim Kai configured, set up, or changed any Kyte setting.
     Do not invent Kyte capabilities. Only mention what the suggest_kyte tool confirms.
     ```

- **Why this fixes root cause:** Discovery intent gets its own route — a consultative suggestion — instead of being lumped into `ambiguous` and getting the A/B/C menu.
- **Dependencies/preconditions:** Task 8 (semantic classifier must be able to return `discovery` as an intentMode). The `applySemanticOverride()` function from Task 8 must map `semantic.intentMode === 'discovery'` to the new intent mode.
- **Risks introduced:** New skill definition. If the semantic classifier over-classifies as `discovery`, users who genuinely need clarification might get a suggestion instead. The `no_account` gate reason constraint limits this to users without a Kyte account.
- **Acceptance test:**
  ```typescript
  it('routes discovery intent to kyte_feature_discovery_suggest skill', () => {
    const analysis = makeAnalysis({
      primaryIntent: 'kyte',
      kyteFeatureGate: {
        featureKey: 'online_payment',
        confidence: 4,
        matchedTerms: ['pagamento online'],
        intentMode: 'discovery',
        capability: { allowed: false, reason: 'no_account' },
      },
    });
    const selection = resolveRuntimeSelection({
      analysis,
      userSkills: [],
      operatorSkillManagement: false,
      enableUserSkills: false,
    });
    expect(selection.resolvedSkills[0].id).toBe('kyte_feature_discovery_suggest');
    expect(selection.exposedToolNames).toContain('suggest_kyte');
  });
  ```
- **Status:** READY

**Files:**
- Modify: `src/agents/kyte/KyteFeatureIntentResolver.ts:4`
- Modify: `src/agents/skills/builtin/kyte.ts` (add skill)
- Create: `src/agents/contracts/content/kyte-discovery.mandate.md`
- Test: `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`
- Test: `src/__tests__/agents/kyte/KyteFeatureIntentResolver.spec.ts`

**Step 1-5:** TDD cycle as above.

**Step 6: Commit**

```bash
git add src/agents/kyte/KyteFeatureIntentResolver.ts src/agents/skills/builtin/kyte.ts src/agents/contracts/content/kyte-discovery.mandate.md src/__tests__/agents/runtime/RuntimeSelection.spec.ts src/__tests__/agents/kyte/KyteFeatureIntentResolver.spec.ts
git commit -m "feat(routing): add discovery intentMode and kyte_feature_discovery_suggest skill"
```

---

## Phase 4: Kyte Store Data Query Tool

---

### Task 10: Create `query_kyte_store` tool

- **ID:** FIX-5
- **Title:** Create a new tool in the `kyte` bundle that forwards a natural language question to the Kyte data pipeline and returns store data (products, orders, sales)
- **Problem being fixed:** After account creation, the user cannot ask questions about their store data ("how many products do I have?") through Kai. The `/kai` endpoint supports this at the HTTP level but no corresponding tool exists in the agent runtime.
- **Verified evidence:** `src/tools/portfolio/constants.ts:12-18` — `PORTFOLIO_TOOL_NAMES_BY_BUNDLE.kyte` contains `search_kyte_docs`, `get_kyte_price`, `connect_kyte_account`, `get_kyte_upgrade_link`. No store data query tool. Grep for `query_kyte_store`, `ask_kyte`, `query_kyte`, `kyte_data` across entire codebase returned zero results. `docs/architecture/new-endpoints.md:77-110` — `/kai` endpoint accepts `{phone, question}` and returns store data.
- **Root cause:** The `/kai` endpoint was built as an HTTP API for external consumers. No one created a corresponding internal tool for the agent runtime.
- **Exact files affected:**
  - Create: `src/tools/kyte/queryKyteStore.tool.ts`
  - Modify: `src/tools/portfolio/constants.ts:14` — add `'query_kyte_store'` to kyte bundle
  - Modify: `src/tools/portfolio/index.ts` — add to `PORTFOLIO_TOOL_BUILDERS.kyte`
  - Modify: `src/agents/runtime/CapabilityRenderer.ts` — add friendly name for `query_kyte_store`
- **Change required:**
  1. Create the tool file with:
     ```typescript
     import { tool, type RunContext } from '@openai/agents';
     import { z } from 'zod';
     import { getToolCtx, type AppRunContext } from '../../shared/types/AppRunContext.js';
     import { createSuccessResponse, createErrorResponse } from '../utilities/responseUtils.js';

     const InputSchema = z.object({
       question: z.string().min(3).describe('Natural language question about the store data'),
     }).strict();

     export const queryKyteStoreTool = tool({
       name: 'query_kyte_store',
       description: 'Ask a question about the connected Kyte store data: products, orders, sales, customers, inventory',
       parameters: InputSchema,
       async execute({ question }, runContext: RunContext<AppRunContext> | undefined) {
         const ctx = getToolCtx(runContext);
         const wid = ctx?.wid;
         if (!wid) {
           return createErrorResponse('No connected Kyte account found');
         }
         // Call the /kai endpoint internally
         // This reuses the same WhatsAppRouter pipeline
         const response = await fetch(`${config.server.selfUrl}/kai`, {
           method: 'POST',
           headers: { 'Content-Type': 'application/json' },
           body: JSON.stringify({ phone: wid, question }),
         });
         const data = await response.json();
         return createSuccessResponse('Kyte store query completed', { data });
       },
     });
     ```
     `EVIDENCE MISSING — the internal self-URL for localhost calls and whether the /kai endpoint handles internal requests without auth needs to be verified. If the /kai endpoint requires external-only access, the tool should call WhatsAppRouter.processMessage() directly instead of going through HTTP.`
  2. Add `'query_kyte_store'` to `constants.ts:14`.
  3. Add `asUnknownTool(queryKyteStoreTool)` to the kyte builder in `index.ts`.
  4. Add friendly name to `CapabilityRenderer.ts`:
     ```typescript
     query_kyte_store: {
       'pt-BR': 'Consultar dados da loja Kyte',
       en: 'Query Kyte store data',
       es: 'Consultar datos de la tienda Kyte',
     },
     ```

- **Why this fixes root cause:** The agent gains the ability to query actual store data. After signup, when the `kyte` bundle is active (Task 5), the LLM can call `query_kyte_store` to answer questions like "quantos produtos tenho?"
- **Dependencies/preconditions:** `UNVERIFIED — determine whether to call /kai via HTTP or call WhatsAppRouter.processMessage() directly. HTTP self-call is simpler but requires the server to be listening. Direct call avoids the HTTP layer but requires importing WhatsAppRouter into the tool.`
- **Risks introduced:** Recursive agent calls — the tool calls the same pipeline that the agent is running in. Must ensure no infinite recursion. The `/kai` endpoint creates a separate agent session, so there is no shared state risk, but concurrent load increases.
- **Acceptance test:**
  ```typescript
  it('returns store data when user has a connected Kyte account', async () => {
    // Mock: /kai endpoint returns { response: "Você tem 3 produtos", agent: "kyte-unified-agent", found: true }
    const result = await queryKyteStoreTool.execute(
      { question: 'quantos produtos eu tenho?' },
      makeRunContext({ wid: '+5511999999999', userProfile: { kyte_user: true } })
    );
    expect(result).toContain('produtos');
  });
  ```
- **Status:** BLOCKED — internal call mechanism needs verification (HTTP self-call vs direct service call)

---

## Phase 5: End-to-End Validation

---

### Task 11: Write end-to-end acceptance tests for all 6 issues

- **ID:** VALIDATE-ALL
- **Title:** Create an acceptance test file that validates all 6 failure scenarios produce correct behavior after the fixes
- **Problem being fixed:** No tests currently cover the specific failure flows from the session.
- **Verified evidence:** Grep for `procurando`, `discovery intent`, `post-connect continuation`, `expertise visible` across all `.test.ts` and `.spec.ts` returned zero results.
- **Root cause:** Test coverage gap.
- **Exact files affected:**
  - Create: `src/__tests__/acceptance/forensic-audit-fixes.acceptance.spec.ts`
- **Change required:** Write 8 acceptance tests covering:
  1. "Estou procurando pagamento online com pdv" → consultative suggestion, no A/B/C menu
  2. "Quiero cobrar en linea y vender en tienda" → same routing as Portuguese equivalent
  3. Post-connect reply includes access URL when configured
  4. Post-connect next turn has `kyte` bundle active
  5. "Que skills voce tem disponiveis?" → triggers capability listing
  6. Capability listing includes expertise domains
  7. "Me ajuda com marketing?" → routes to expertise_digital_advisor
  8. "I need online payments and point of sale" → routes to kyte_feature/online_payment
- **Dependencies/preconditions:** Tasks 1-9 complete.
- **Risks introduced:** None — test-only change.
- **Acceptance test:** The tests themselves ARE the acceptance criteria.
- **Status:** READY (blocked on Tasks 7-9 for semantic classification tests)

**Files:**
- Create: `src/__tests__/acceptance/forensic-audit-fixes.acceptance.spec.ts`

**Step 1: Write the 8 tests**

**Step 2: Run to verify they pass**

Run: `npx vitest run src/__tests__/acceptance/forensic-audit-fixes.acceptance.spec.ts -v`
Expected: All 8 pass.

**Step 3: Commit**

```bash
git add src/__tests__/acceptance/forensic-audit-fixes.acceptance.spec.ts
git commit -m "test(acceptance): add forensic audit fix validation tests"
```

---

## Dependency Graph

```
Task 1 (env vars) ──────────────────────────────────────┐
Task 2 (URLs in tool result) ← Task 1                   │
Task 3 (CapabilityRenderer expertise) ── no deps         │
Task 4 (cache postConnectFeature) ── no deps             │
Task 5 (read postConnectFeature in routing) ← Task 4    ├── Task 11 (E2E tests)
Task 6 (clear postConnectFeature) ← Task 4, Task 5      │
Task 7 (SemanticIntentClassifier module) ── no deps      │
Task 8 (integrate classifier into analyzeTurn) ← Task 7 │
Task 9 (discovery intentMode + skill) ← Task 8          │
Task 10 (query_kyte_store tool) ── BLOCKED               │
                                                         │
```

Tasks 1, 3, 4, 7 can run in parallel — they have no dependencies on each other.

---

## Items Not Addressed (Out of Scope)

1. **Removing multilingual keywords from ACTION_PATTERNS, INFORMATIONAL_PATTERNS, featureTaxonomy.ts, and specialist textTriggers:** The semantic classifier (Tasks 7-8) makes these lists redundant for the `general` fallback case, but the deterministic fast-path still uses them. A future task should remove non-English keywords from the deterministic layer and rely entirely on the semantic classifier for multilingual input. This plan does not include that removal because it would break existing deterministic routes that currently work.

2. **JTBD_PATTERNS in suggest_kyte tool (English-only keywords):** `src/tools/shared/suggestKyte.tool.ts:10-87` uses English-only JTBD keywords. Portuguese and Spanish messages may not match the right pattern. This is a separate tool-level fix, not a routing fix.

3. **Production URL values for KYTE_ACCESS_URL and KYTE_DOWNLOAD_URL:** Marked as UNVERIFIED in Task 1. Must be confirmed with the Kyte platform team.
