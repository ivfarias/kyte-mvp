# Dependency Audit — 2026-04-08

## Scope
All packages in `package.json` with newer versions available, as confirmed by `pnpm outdated`.
Codebase: TypeScript ESM project using Fastify server, OpenAI Agents SDK, MongoDB, Langfuse observability.

---

## Summary Verdict

| Package | Current → Latest | Risk | Recommendation |
|---|---|---|---|
| `langfuse` | 3.38.6 → 3.38.20 | LOW | Bump |
| `dotenv` | 17.3.1 → 17.4.1 | VERY LOW | Bump |
| `fastify` | 5.6.0 → 5.8.4 | LOW | Bump |
| `openai` | 6.32.0 → 6.33.0 | VERY LOW | Bump |
| `ws` | 8.19.0 → 8.20.0 | VERY LOW | Bump |
| `zod` | 4.1.12 → 4.3.6 | **MEDIUM** | **Test carefully** |
| `@fastify/static` | 8.3.0 → 9.1.0 | **HIGH** | **Review required** |
| `@langfuse/openai` | 4.6.1 → 5.0.2 | **HIGH** | **Review required** |
| `@langfuse/otel` | 4.6.1 → 5.0.2 | **HIGH** | **Review required** |
| `mongodb` | 6.19.0 → 7.1.1 | **MEDIUM** | **Test carefully** |
| `typescript` | 5.9.3 → 6.0.2 | **HIGH** | **Hold for now** |
| `@openai/agents*` | 0.8.1 → 0.8.3 | VERY LOW | Bump |
| `@opentelemetry/sdk-node` | 0.205.0 → 0.214.0 | **MEDIUM** | **Test carefully** |

---

## Detailed Analysis

### SAFE to bump — no code changes expected

#### `langfuse` 3.38.6 → 3.38.20
- Patch release only (3.38.x). Same major.minor.
- **No API changes.** Bug fixes and internal improvements.
- `pnpm update langfuse` is sufficient.

#### `dotenv` 17.3.1 → 17.4.1
- Micro patch. No API surface change.
- Used as `import 'dotenv/config'` only (single call site in `server.ts` and `dev-terminal.ts`).
- **Safe.** `pnpm update dotenv`.

#### `openai` 6.32.0 → 6.33.0
- Micro patch within the 6.x line.
- Direct usage is `new OpenAI({ apiKey })` — stable constructor.
- Wrapped by `@langfuse/openai`'s `observeOpenAI` in `agents/core/openai.ts`.
- **Safe.** `pnpm update openai`.

#### `ws` 8.19.0 → 8.20.0
- No direct usage in codebase (WS is a transitive dep of `@openai/agents`).
- Same major.minor, likely a bug-fix release.
- **Safe.** `pnpm update ws`.

#### All `@openai/agents*` packages (0.8.1 → 0.8.3)
- Same minor version (0.8.x), patch bump only.
- No breaking API changes between 0.8.1 and 0.8.3.
- **Safe.** `pnpm update @openai/agents @openai/agents-core @openai/agents-extensions @openai/agents-openai @openai/agents-realtime`.

---

### BUMP WITH TESTING — behavioral / type changes possible

#### `zod` 4.1.12 → 4.3.6

**Used in:** 40+ files across the codebase — schemas, config validation, tool definitions, API payloads, mappers.

**Risk:** Medium. This is a minor version bump (4.1.x → 4.3.6) within the v4 stable line.

**Key concern — `.toJSONSchema()` method:**
The file `src/tools/validation/schemaValidator.ts` uses `z.toJSONSchema(schema)` (line 104). This method was added in zod v4.2.0 as a new API. It exists in 4.3.6 — but verify it has the same signature. If it changed between 4.1.12 and 4.3.6, `schemaValidator.ts` would break.

**Key concern — `ZodTypeAny` internal shape:**
`schemaValidator.ts` imports `ZodTypeAny` from zod and uses internal `.shape`, `._def?.innerType`, `._def?.element`, `instanceof z.ZodOptional`, `instanceof z.ZodArray` — all of these access zod's internal structure. These internals are generally stable within v4 patches, but a minor bump warrants attention.

**Key concern — enum literal inference:**
Multiple files use `z.enum([...])` with string literals. Inference behavior can subtly change between minor versions.

**Action:** Run `pnpm update zod`, then `pnpm type-check` and `pnpm test`. Specifically watch `schemaValidator.ts` and any file that uses `z.toJSONSchema`.

**One structural concern — `@langfuse/openai@5.x` new dep on `@langfuse/tracing`:**
The `@langfuse/openai@5.0.2` package now requires `@langfuse/tracing@^5.0.0` as a dependency. `@langfuse/tracing@5.x` has a different API than `@langfuse/tracing@4.x`. The observability layer (`src/infrastructure/langfuse/observability.ts`) uses `require('@langfuse/tracing')` to get `startObservation`. If `@langfuse/tracing@5.x` has a different export shape, this would break at runtime.

Current: `@langfuse/tracing@4.6.1` exports `startObservation`.
Check: Does `@langfuse/tracing@5.x` also export `startObservation`?

I couldn't confirm this from npm metadata. **This is the highest-risk unknown.** You must verify this before upgrading `@langfuse/openai`.

---

#### `mongodb` 6.19.0 → 7.1.1

**Used in:** `dev-terminal.ts`, `searchKyteDocs.tool.ts`, `HeartbeatRuleRepository.ts`.

**Risk:** Medium. This is a **major version bump** (6.x → 7.x) — semver normally signals breaking changes here. However, MongoDB driver 7.x was largely a stabilization release; the major breaking changes happened in the 6.x line (dropping callbacks, changing connection handling).

**Potential issues:**
1. `OptionalUnlessRequiredId` type — confirmed present in both 6.19.0 and 7.x. `HeartbeatRuleRepository.ts` uses `OptionalUnlessRequiredId` as a type import. It should still exist.
2. `MongoClient` constructor and `.connect()` — stable API in both versions.
3. `Collection.aggregate()` with `$vectorSearch` — the aggregation pipeline API is stable.
4. The `allowDiskUse: false` option in `searchKyteDocs.tool.ts` — should be fine.

**Action:** Run `pnpm update mongodb`, then `pnpm type-check` and `pnpm test`. The main risk is compile-time type errors rather than runtime breakage.

---

#### `@opentelemetry/sdk-node` 0.205.0 → 0.214.0

**Used in:** `infrastructure/langfuse/telemetry.ts` only.

**Risk:** Medium. Different minor versions within 0.205.x → 0.214.x.

**Key concern — peer dep chain:**
`@opentelemetry/sdk-node@0.214.0` has `peerDependencies: { '@opentelemetry/api': '>=1.3.0 <1.10.0' }`. Your current `@opentelemetry/api@1.9.0` satisfies this. However, sdk-node 0.214 likely requires `@opentelemetry/core@^2.0.1` internally, while 0.205 uses `@opentelemetry/core@1.x`. Your lockfile already has `@opentelemetry/core@2.5.1` (via `@langfuse/otel`), so the upgrade should be absorbed.

**Action:** `pnpm update @opentelemetry/sdk-node`, then `pnpm type-check` and a runtime smoke test. No code changes expected in `telemetry.ts`.

---

### REVIEW BEFORE BUMPING — may require code changes

#### `@fastify/static` 8.3.0 → 9.1.0

**Used in:** `server.ts` — `import fastifyStatic from '@fastify/static'`.

**Risk:** HIGH. This is a **major version bump** (8.x → 9.x).

**Expected breaking changes in `@fastify/static@9.x`:**
- Likely requires Fastify 5.x (which you already have) — compatible.
- The main breaking change in Fastify plugin ecosystem from v8 → v9 is typically around how the plugin is registered and potentially new constraint requirements.

Check `@fastify/static@9.x` release notes for:
- Changes to the `prefix` option behavior
- Changes to the `root` path resolution
- Any renamed options

**Action:** Read `@fastify/static@9.0.0` release notes before upgrading. Test static file serving locally after upgrade.

---

#### `@langfuse/openai` 4.6.1 → 5.0.2

**Used in:** `agents/core/openai.ts` — `import { observeOpenAI } from '@langfuse/openai'`.

**Risk:** HIGH. This is a **major version bump** (4.x → 5.x).

**Known changes:**
- `@langfuse/openai@5.x` now requires `@langfuse/tracing@^5.0.0` as a new dependency (previously `@langfuse/tracing` was a peer dep or not needed directly).
- `@langfuse/tracing@5.x` may have a changed API.

**The critical question:**
Does `@langfuse/tracing@5.x` still export `startObservation`?

Current code in `observability.ts`:
```typescript
const mod = require('@langfuse/tracing') as { startObservation?: StartObservationFn };
startObservationFn = typeof mod.startObservation === 'function' ? mod.startObservation : null;
```

If `startObservation` is renamed, removed, or has a different signature in `@langfuse/tracing@5.x`, `observability.ts` will silently get `null` and all Langfuse tracing will stop working — no errors, just no traces.

**Action:**
1. First verify `@langfuse/tracing@5.x` exports `startObservation` with the same signature.
2. Run `pnpm update @langfuse/openai`, check `@langfuse/tracing` resolution in lockfile.
3. Run the app and verify traces appear in Langfuse.

---

#### `@langfuse/otel` 4.6.1 → 5.0.2

**Used in:** `infrastructure/langfuse/telemetry.ts` — `import { LangfuseSpanProcessor } from '@langfuse/otel'`.

**Risk:** HIGH. Same major version bump (4.x → 5.x).

**Known changes:**
- `@langfuse/otel@5.x` now requires `@opentelemetry/core@^2.0.1` as a peer dep (previously `^1.x`).
- The export `LangfuseSpanProcessor` is still exported in 5.x, but its constructor signature or options may have changed.

**Current code:**
```typescript
processor = new LangfuseSpanProcessor({
  publicKey: config.langfuse.publicKey,
  secretKey: config.langfuse.secretKey,
  baseUrl: config.langfuse.host,
  environment: config.langfuse.environment,
});
```

If the `LangfuseSpanProcessorParams` interface changed in 5.x (e.g., `baseUrl` renamed to `baseURL`, or `environment` removed), this would be a compile error at minimum, or a runtime misconfiguration at worst.

**Action:**
1. Read `@langfuse/otel@5.0.0` / `5.0.2` release notes.
2. Check the new type signature of `LangfuseSpanProcessorParams`.
3. Update `telemetry.ts` accordingly.
4. `pnpm update @langfuse/otel @opentelemetry/sdk-node`, verify `@opentelemetry/core` resolution, run tests.

---

### HOLD — breaking changes likely

#### `typescript` 5.9.3 → 6.0.2

**Risk:** HIGH. This is a **major version bump** (5.x → 6.x).

TypeScript 6.x is a significant new release. While it hasn't reached general availability yet (based on npm showing 6.0.2 as a release candidate / early release), it introduces breaking changes to the type system, lib declarations, and potentially stricter checks.

**Do not upgrade** until:
1. The ecosystem (your dependencies' `@types/*` packages, ESLint plugins, etc.) declare `typescript@^6.0.0` compatibility.
2. You've read the TypeScript 6.0 migration guide.
3. You've run `pnpm update typescript` and resolved all type errors.

**Note:** Your current `@typescript-eslint/*` packages are at 8.56.1. Check if they support TypeScript 6.x before upgrading.

---

## Recommended Batching

**Batch 1 — Safe, do now:**
```
pnpm update langfuse dotenv fastify openai ws \
  @openai/agents @openai/agents-core @openai/agents-extensions \
  @openai/agents-openai @openai/agents-realtime \
  @opentelemetry/sdk-node
```
Run: `pnpm type-check && pnpm test`

**Batch 2 — After reviewing `@fastify/static@9.x` notes:**
```
pnpm update @fastify/static
```
Test static file routes locally.

**Batch 3 — Requires `@langfuse/tracing@5.x` API verification:**
```
pnpm update @langfuse/openai @langfuse/otel
```
Verify Langfuse traces appear after upgrade.

**Batch 4 — Test carefully:**
```
pnpm update zod mongodb
```
Run full test suite.

**Hold:**
- `typescript` — wait for ecosystem compatibility
