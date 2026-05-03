# Kyte Feature Gating Stage 3 User-Authored Skills Plan

**Arc Position:** Stage 3 of the three-stage Kyte skill-native arc.
This stage is the extensibility layer. It should be executed against the shared built-in skill runtime established in Stage 2, not as a parallel runtime path.

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Add tenant-scoped, user-authored Kai skills that feel OpenClaw-like to power users while remaining constrained, auditable, and safe inside Kai's existing contract runtime.

**Architecture:** Store user-authored skills as structured profile data, validate them against tool and policy guardrails, resolve only published/applicable skills per turn, and compile them into a new `SKILLS` contract fragment in `PortfolioAgent`. Borrow Nanobot's loader, summary, and packaging ideas, but do not copy its raw filesystem-loaded prompt model into Kai's shopper-facing runtime.

**Tech Stack:** TypeScript, OpenAI Agents SDK, Zod, existing profile/conversation APIs, Vitest.

---

## Current Validation Result

- Live probe executed on 2026-03-18 against the configured stage profile API host `kyte-api-stage.kyte.site`
- `PUT /user-profile` with top-level `skills` returned `200`
- `GET /user-profile` for the same throwaway identity returned `200`
- `skills` was absent from both responses

Conclusion:

- the current remote profile API silently drops top-level `skills`
- Kai cannot use `UserProfile.skills` as v1 storage until the remote contract is extended
- local runtime work must be sequenced after remote contract support lands

## Scope

- Power users can create reusable Kai skills/workflows.
- Skills are structured data, not arbitrary code and not unrestricted system prompts.
- Skills are tenant-scoped and persisted with the profile payload for v1.
- Only validated, published skills can influence live runs.
- Skill authoring tools are gated behind explicit runtime access checks.

## Non-Goals

- Do not support arbitrary executable tools in v1.
- Do not support filesystem-installed tenant skills in Kai production runtime.
- Do not expose skill authoring in the public shopper path without owner/auth gating.
- Do not add subagent spawning or external API/plugin registration for user skills in v1.

## Nanobot-Derived Constraints

Keep these ideas:

- Built-in vs custom skill precedence
- Progressive skill loading via summaries instead of injecting every skill body
- Skill metadata and validation before activation
- Packaging/export as a later distribution primitive

Do not copy these parts directly:

- Filesystem directory as the source of truth for tenant skills
- Raw `SKILL.md` prompt injection without Kai-specific validation
- Tool/file/shell freedom that makes sense in nanobot but not in a tenant-scoped WhatsApp agent

### Task 0: Extend the Remote Profile API Contract for Skills

**Files:**
- Modify: external profile API schema/service outside this repository
- Modify: `src/infrastructure/external/clients/profile/UserProfileApiClient.ts`
- Modify: `src/shared/mappers/userProfile.ts`
- Test: external profile API contract tests outside this repository
- Test: `src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts`

**Step 1: Write the failing remote contract test**

The remote profile API must prove that a top-level `skills` array:

- is accepted on `PUT /user-profile`
- is persisted
- is returned on `GET /user-profile`
- preserves nested `behavior`, `triggers`, and `allowedTools`

**Step 2: Reproduce the current failure**

Use the same throwaway identity probe that was already run:

```bash
set -a
source .env
set +a
node --input-type=module <<'EOF'
const baseUrl = (process.env.CONVERSATION_API_BASE_URL || '').replace(/\/+$/, '');
const key = process.env.CONVERSATION_API_SUBSCRIPTION_KEY || '';
const suffix = `skillprobe-${Date.now()}-${Math.floor(Math.random()*10000)}`;
const ident = {
  aid: `aid-${suffix}`,
  uid: `uid-${suffix}`,
  wid: `55119999${String(Math.floor(Math.random()*10000)).padStart(4, '0')}`,
};
const payload = {
  ...ident,
  active: true,
  kyte_user: false,
  identities: [`+${ident.wid}`],
  preferences: { language: 'en' },
  progress: {},
  skills: [{
    id: 'bundle-offer',
    name: 'Bundle Offer',
    status: 'draft',
    allowedTools: ['get_user_profile'],
    triggers: { keywords: ['bundle'] },
    behavior: {
      goal: 'Lead with bundles first.',
      doRules: ['Offer complementary bundles first.'],
      dontRules: ['Do not invent prices.'],
    },
    priority: 50,
  }],
};
const headers = {
  'Content-Type': 'application/json',
  'Ocp-Apim-Subscription-Key': key,
};
const putRes = await fetch(`${baseUrl}/user-profile`, { method: 'PUT', headers, body: JSON.stringify(payload) });
const putJson = await putRes.json();
const getUrl = new URL(`${baseUrl}/user-profile`);
for (const [k, v] of Object.entries(ident)) getUrl.searchParams.set(k, v);
const getRes = await fetch(getUrl, { headers });
const getJson = await getRes.json();
console.log(JSON.stringify({
  putStatus: putRes.status,
  getStatus: getRes.status,
  putHasSkills: Object.prototype.hasOwnProperty.call(putJson, 'skills'),
  getHasSkills: Object.prototype.hasOwnProperty.call(getJson, 'skills'),
}, null, 2));
EOF
```

Expected now: `putHasSkills=false` and `getHasSkills=false`

**Step 3: Extend the remote contract**

Required remote changes:

- add top-level `skills` to the profile API schema
- preserve unknown-free validation for nested skill structure
- return `skills` in the normalized profile response
- confirm no existing clients regress when `skills` is absent

**Step 4: Update the local client contract**

Modify `src/infrastructure/external/clients/profile/UserProfileApiClient.ts` so `PutProfilePayload` and `UserProfileDTO` explicitly include:

```ts
skills?: Record<string, unknown>[];
```

**Step 5: Add repository regression coverage**

Extend [UserProfileRepository.spec.ts](/Users/ivanfarias/Documents/Development/kyte/kai-v2/kai/src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts) so mocked API round-trips cover `skills`.

**Step 6: Re-run the live probe**

Run the throwaway identity script again.

Expected: `putHasSkills=true` and `getHasSkills=true`

**Step 7: Commit**

```bash
git add src/infrastructure/external/clients/profile/UserProfileApiClient.ts src/shared/mappers/userProfile.ts src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts
git commit -m "feat: extend profile api contract for skills"
```

### Task 1: Define the Skill Domain Model and Persistence Shape

**Files:**
- Create: `src/shared/types/Skill.ts`
- Modify: `src/shared/types/UserProfile.ts`
- Modify: `src/shared/types/index.ts`
- Modify: `src/shared/mappers/userProfile.ts`
- Modify: `src/infrastructure/external/clients/profile/UserProfileApiClient.ts`
- Test: `src/__tests__/shared/types/Skill.spec.ts`
- Test: `src/__tests__/shared/mappers/userProfile.spec.ts`
- Test: `src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts`

**Step 1: Write the failing type and mapper tests**

```ts
import { describe, expect, it } from 'vitest';
import { SkillDefinitionSchema } from '../../../shared/types/Skill.js';

describe('SkillDefinitionSchema', () => {
  it('accepts a published skill with bounded instructions and allowed tools', () => {
    const parsed = SkillDefinitionSchema.parse({
      id: 'bundle-offer',
      name: 'Bundle Offer',
      status: 'published',
      allowedTools: ['get_user_profile'],
      triggers: { intents: ['upsell'] },
      behavior: {
        goal: 'Promote bundles before single-item offers.',
        doRules: ['Offer complementary bundles first.'],
        dontRules: ['Do not invent pricing.'],
      },
    });

    expect(parsed.status).toBe('published');
  });
});
```

**Step 2: Run tests to verify they fail**

Run: `pnpm test -- src/__tests__/shared/types/Skill.spec.ts src/__tests__/shared/mappers/userProfile.spec.ts src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts`

Expected: FAIL because `Skill.ts` does not exist and profile mapping does not round-trip `skills`.

**Step 3: Write the minimal domain model**

Create `src/shared/types/Skill.ts` with:

```ts
import { z } from 'zod';

export const SkillStatusSchema = z.enum(['draft', 'published', 'disabled']);
export const SkillChannelSchema = z.enum(['whatsapp']);

export const SkillDefinitionSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(240).optional(),
  status: SkillStatusSchema.default('draft'),
  allowedTools: z.array(z.string().trim().min(1)).max(8).default([]),
  triggers: z.object({
    intents: z.array(z.string().trim().min(1)).max(8).optional(),
    keywords: z.array(z.string().trim().min(1)).max(12).optional(),
    channels: z.array(SkillChannelSchema).max(2).optional(),
  }).default({}),
  behavior: z.object({
    goal: z.string().trim().min(1).max(500),
    doRules: z.array(z.string().trim().min(1)).max(8).default([]),
    dontRules: z.array(z.string().trim().min(1)).max(8).default([]),
    examples: z.array(z.object({
      user: z.string().trim().min(1).max(280),
      assistant: z.string().trim().min(1).max(500),
    })).max(3).optional(),
  }),
  priority: z.number().int().min(0).max(100).default(50),
});

export type SkillDefinition = z.infer<typeof SkillDefinitionSchema>;
```

**Step 4: Extend profile types and API mapping**

- Add `skills?: SkillDefinition[]` to `UserProfile`.
- Teach `remoteToUserProfile`, `mergeUserProfile`, and outbound payload conversion to preserve `skills`.
- Use the explicit `skills` contract added in Task 0. Do not add fallback storage in unrelated fields.

**Step 5: Re-run the targeted tests**

Run: `pnpm test -- src/__tests__/shared/types/Skill.spec.ts src/__tests__/shared/mappers/userProfile.spec.ts src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts`

Expected: PASS with profile round-trip coverage for `draft`, `published`, and `disabled` skills.

**Step 6: Commit**

```bash
git add src/shared/types/Skill.ts src/shared/types/UserProfile.ts src/shared/types/index.ts src/shared/mappers/userProfile.ts src/infrastructure/external/clients/profile/UserProfileApiClient.ts src/__tests__/shared/types/Skill.spec.ts src/__tests__/shared/mappers/userProfile.spec.ts src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts
git commit -m "feat: add tenant skill data model"
```

### Task 2: Add Skill Guardrails, Validation, and Resolution

**Files:**
- Create: `src/agents/skills/SkillValidator.ts`
- Create: `src/agents/skills/SkillResolver.ts`
- Create: `src/agents/skills/index.ts`
- Modify: `src/agents/contracts/toolRegistry.ts`
- Modify: `src/shared/config/config.ts`
- Test: `src/__tests__/agents/skills/SkillValidator.spec.ts`
- Test: `src/__tests__/agents/skills/SkillResolver.spec.ts`

**Step 1: Write failing validator and resolver tests**

```ts
import { describe, expect, it } from 'vitest';
import { validateSkillDefinition } from '../../../agents/skills/SkillValidator.js';

describe('validateSkillDefinition', () => {
  it('rejects tools not registered for portfolio', () => {
    const result = validateSkillDefinition({
      id: 'bad',
      name: 'Bad Skill',
      status: 'published',
      allowedTools: ['rm_everything'],
      triggers: {},
      behavior: { goal: 'Bad', doRules: [], dontRules: [] },
    });

    expect(result.ok).toBe(false);
  });
});
```

**Step 2: Run tests to verify they fail**

Run: `pnpm test -- src/__tests__/agents/skills/SkillValidator.spec.ts src/__tests__/agents/skills/SkillResolver.spec.ts`

Expected: FAIL because the validator/resolver modules do not exist.

**Step 3: Implement validation rules**

Implement `SkillValidator.ts` to enforce:

- allowed tools must exist in `getRegisteredToolsForAgent('portfolio')`
- reject XML/system-prompt shaped content such as `<system`, `<tool`, `AGENTS_CONTRACT`, `SOUL_CONTRACT`
- reject empty trigger sets for `published` skills
- cap total text budget per skill
- normalize whitespace and deduplicate keyword/intents

Return a structured result:

```ts
type SkillValidationResult =
  | { ok: true; value: SkillDefinition }
  | { ok: false; errors: string[] };
```

**Step 4: Implement resolution rules**

Implement `SkillResolver.ts` with:

```ts
resolveActiveSkills({
  skills,
  latestUserMessage,
  channel,
  allowedToolNames,
}): SkillDefinition[]
```

Resolver rules:

- only `published` skills participate
- only skills with matching channel or no channel restriction
- keyword/intention match against the latest user message
- sort by `priority` descending, then `name`
- hard cap returned skills to 3

**Step 5: Add feature flag**

Add `ENABLE_USER_SKILLS` parsing in `src/shared/config/config.ts` and expose `config.featureFlags.userSkills`.

**Step 6: Re-run targeted tests**

Run: `pnpm test -- src/__tests__/agents/skills/SkillValidator.spec.ts src/__tests__/agents/skills/SkillResolver.spec.ts`

Expected: PASS with coverage for invalid tool names, prompt-injection markers, match ordering, and skill caps.

**Step 7: Commit**

```bash
git add src/agents/skills src/agents/contracts/toolRegistry.ts src/shared/config/config.ts src/__tests__/agents/skills/SkillValidator.spec.ts src/__tests__/agents/skills/SkillResolver.spec.ts
git commit -m "feat: add user skill validation and resolution"
```

### Task 3: Add a `SKILLS` Contract Fragment to the Runtime

**Files:**
- Create: `src/agents/contracts/skills.contract.ts`
- Modify: `src/agents/contracts/ContractCompiler.ts`
- Modify: `src/agents/PortfolioAgent.ts`
- Test: `src/__tests__/agents/contracts/skills.contract.spec.ts`
- Modify: `src/__tests__/agents/contracts/ContractCompiler.spec.ts`
- Modify: `src/__tests__/agents/contracts/fragments.spec.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`
- Modify: `src/__tests__/integration/agent-runtime.spec.ts`

**Step 1: Write the failing contract tests**

```ts
import { describe, expect, it } from 'vitest';
import { buildSkillsContract } from '../../../agents/contracts/skills.contract.js';

describe('buildSkillsContract', () => {
  it('renders a compact contract for resolved skills', () => {
    const contract = buildSkillsContract({
      skills: [{
        id: 'bundle-offer',
        name: 'Bundle Offer',
        status: 'published',
        allowedTools: ['get_user_profile'],
        triggers: { keywords: ['bundle'] },
        behavior: {
          goal: 'Lead with bundles.',
          doRules: ['Offer bundle before single item.'],
          dontRules: ['Do not invent inventory.'],
        },
        priority: 90,
      }],
    });

    expect(contract).toContain('SKILLS_CONTRACT');
    expect(contract).toContain('bundle-offer');
  });
});
```

**Step 2: Run tests to verify they fail**

Run: `pnpm test -- src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/integration/agent-runtime.spec.ts`

Expected: FAIL because the compiler has no `skills` section and `PortfolioAgent` never resolves skills.

**Step 3: Implement the fragment**

Create `src/agents/contracts/skills.contract.ts`:

```ts
import type { SkillDefinition } from '../../shared/types/Skill.js';

export function buildSkillsContract(input: { skills: SkillDefinition[] }): string {
  const lines = ['SKILLS_CONTRACT'];
  for (const skill of input.skills) {
    lines.push(`skill=${skill.id}`);
    lines.push(`name=${skill.name}`);
    lines.push(`goal=${skill.behavior.goal}`);
    lines.push(`allowed_tools=${skill.allowedTools.join(',') || 'none'}`);
    lines.push(`do=${skill.behavior.doRules.join(' | ') || 'none'}`);
    lines.push(`dont=${skill.behavior.dontRules.join(' | ') || 'none'}`);
  }
  return lines.join('\n');
}
```

**Step 4: Extend the compiler**

- Add optional `skills?: string | null` to `ContractCompilerInput`
- Add `skills` to compiled sections
- Insert `SKILLS` between `TOOLS` and `METHOD`

**Step 5: Resolve skills in `PortfolioAgent`**

- Pass `message` into the pre-input/contract build path
- Resolve active skills from `input.effectiveProfile?.skills`
- Only apply when `config.featureFlags.userSkills` is enabled
- Include resolved skills in the contract system item

**Step 6: Re-run targeted tests**

Run: `pnpm test -- src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/integration/agent-runtime.spec.ts`

Expected: PASS and contract snapshots show `SKILLS` only when a matching published skill exists.

**Step 7: Commit**

```bash
git add src/agents/contracts/skills.contract.ts src/agents/contracts/ContractCompiler.ts src/agents/PortfolioAgent.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/integration/agent-runtime.spec.ts
git commit -m "feat: inject resolved user skills into agent contract"
```

### Task 4: Add Skill Authoring and Management Tools Inside Kai

**Files:**
- Create: `src/tools/skills/listSkills.tool.ts`
- Create: `src/tools/skills/saveSkillDraft.tool.ts`
- Create: `src/tools/skills/publishSkill.tool.ts`
- Create: `src/tools/skills/deleteSkill.tool.ts`
- Create: `src/tools/skills/testSkillDraft.tool.ts`
- Create: `src/tools/skills/index.ts`
- Modify: `src/tools/portfolio/index.ts`
- Modify: `src/agents/prompts/portfolio.ts`
- Test: `src/__tests__/tools/skills/listSkills.tool.spec.ts`
- Test: `src/__tests__/tools/skills/saveSkillDraft.tool.spec.ts`
- Test: `src/__tests__/tools/skills/publishSkill.tool.spec.ts`
- Test: `src/__tests__/tools/skills/deleteSkill.tool.spec.ts`
- Test: `src/__tests__/tools/skills/testSkillDraft.tool.spec.ts`
- Modify: `src/__tests__/agents/expertise/tool-availability.spec.ts`

**Step 1: Write the failing tool tests**

```ts
import { describe, expect, it } from 'vitest';
import { saveSkillDraftTool } from '../../../tools/skills/saveSkillDraft.tool.js';

describe('saveSkillDraftTool', () => {
  it('persists a validated draft to the user profile', async () => {
    const result = await saveSkillDraftTool.execute(
      {
        skill: {
          id: 'bundle-offer',
          name: 'Bundle Offer',
          status: 'draft',
          allowedTools: ['get_user_profile'],
          triggers: { keywords: ['bundle'] },
          behavior: { goal: 'Lead with bundles.', doRules: [], dontRules: [] },
        },
      },
      mockRunContext,
    );

    expect(result.ok).toBe(true);
  });
});
```

**Step 2: Run tests to verify they fail**

Run: `pnpm test -- src/__tests__/tools/skills/listSkills.tool.spec.ts src/__tests__/tools/skills/saveSkillDraft.tool.spec.ts src/__tests__/tools/skills/publishSkill.tool.spec.ts src/__tests__/tools/skills/deleteSkill.tool.spec.ts src/__tests__/tools/skills/testSkillDraft.tool.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts`

Expected: FAIL because the tools do not exist.

**Step 3: Implement access policy**

Every skill-management tool must use `isEnabled` and reject execution unless one of these is true:

- `ctx.flags?.canManageSkills === true`
- `ctx.metadata?.canManageSkills === true`
- a dedicated internal/dev mode flag is set

Do not infer authoring access from a shopper conversation alone.

**Step 4: Implement the tools**

Tool behaviors:

- `list_skills`: returns current drafts/published/disabled skills
- `save_skill_draft`: validates and upserts draft skill data
- `publish_skill`: validates draft and flips to `published`
- `delete_skill`: hard delete by `id`
- `test_skill_draft`: resolves the draft against a sample user message and returns the exact `SKILLS_CONTRACT` preview without changing live behavior

Persist through `UserProfileService.updateUserProfile`, not ad hoc storage.

**Step 5: Register tools and update prompt rules**

- Add tools to `buildPortfolioTools()`
- Keep them hidden by `isEnabled` unless the authoring policy passes
- Update `src/agents/prompts/portfolio.ts` so Kai knows:
  - never create/publish skills without explicit user request
  - prefer `test_skill_draft` before `publish_skill`
  - describe constraints honestly

**Step 6: Re-run targeted tests**

Run: `pnpm test -- src/__tests__/tools/skills/listSkills.tool.spec.ts src/__tests__/tools/skills/saveSkillDraft.tool.spec.ts src/__tests__/tools/skills/publishSkill.tool.spec.ts src/__tests__/tools/skills/deleteSkill.tool.spec.ts src/__tests__/tools/skills/testSkillDraft.tool.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts`

Expected: PASS and availability tests confirm shopper contexts do not receive skill-management tools.

**Step 7: Commit**

```bash
git add src/tools/skills src/tools/portfolio/index.ts src/agents/prompts/portfolio.ts src/__tests__/tools/skills src/__tests__/agents/expertise/tool-availability.spec.ts
git commit -m "feat: add gated skill authoring tools"
```

### Task 5: Add Safety, Rollout Guardrails, and Final Verification

**Files:**
- Modify: `src/shared/types/AppRunContext.ts`
- Modify: `src/presentation/cli/dev-terminal.ts`
- Modify: `README.md`
- Create: `docs/architecture/kai-user-skills.md`
- Modify: `src/__tests__/dev-terminal.spec.ts`
- Modify: `src/__tests__/shared/utils/AppRunContext.test.ts`

**Step 1: Write the failing access and smoke tests**

```ts
import { describe, expect, it } from 'vitest';
import { AppRunContextSchema } from '../../../shared/types/AppRunContext.js';

describe('AppRunContextSchema', () => {
  it('accepts canManageSkills in flags for operator sessions', () => {
    const parsed = AppRunContextSchema.parse({
      userId: '5511999999999',
      flags: { canManageSkills: true },
    });

    expect(parsed.userId).toBe('5511999999999');
  });
});
```

**Step 2: Run tests to verify they fail**

Run: `pnpm test -- src/__tests__/shared/utils/AppRunContext.test.ts src/__tests__/dev-terminal.spec.ts`

Expected: FAIL because run context schema and dev terminal do not expose a clean operator test path yet.

**Step 3: Add minimal operator/test support**

- Extend `AppRunContext` documentation and tests for `flags.canManageSkills`
- Add a dev-terminal shortcut or scenario fixture for exercising skill authoring in local development
- Document environment flag `ENABLE_USER_SKILLS=1`

**Step 4: Write architecture documentation**

Create `docs/architecture/kai-user-skills.md` covering:

- why Kai uses structured profile-backed skills instead of raw files
- how this borrows from Nanobot
- live resolution flow
- safety boundaries
- future path to packaged/exportable skills

**Step 5: Run full verification**

Run:

```bash
pnpm run type-check
pnpm test -- src/__tests__/shared/types/Skill.spec.ts src/__tests__/agents/skills/SkillValidator.spec.ts src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/integration/agent-runtime.spec.ts src/__tests__/tools/skills/listSkills.tool.spec.ts src/__tests__/tools/skills/saveSkillDraft.tool.spec.ts src/__tests__/tools/skills/publishSkill.tool.spec.ts src/__tests__/tools/skills/deleteSkill.tool.spec.ts src/__tests__/tools/skills/testSkillDraft.tool.spec.ts
```

Expected:

- `type-check` exits `0`
- targeted Vitest suite exits `0`
- no skill-management tool is active in non-operator runs
- published skills produce bounded `SKILLS` contracts only when they match the turn

**Step 6: Commit**

```bash
git add src/shared/types/AppRunContext.ts src/presentation/cli/dev-terminal.ts README.md docs/architecture/kai-user-skills.md src/__tests__/dev-terminal.spec.ts src/__tests__/shared/utils/AppRunContext.test.ts
git commit -m "docs: document user skills rollout and operator path"
```

## Suggested Follow-Up After This Plan

Once the core runtime is stable, the next safe expansion is:

1. Add import/export packaging modeled after Nanobot's `package_skill` flow, but package JSON skill definitions instead of raw executable content.
2. Add a review state (`draft`, `published`, `disabled`, `archived`) plus audit metadata (`createdBy`, `updatedAt`, `publishedAt`).
3. Add a first-class owner UI once auth and operator identity are strong enough to keep this out of shopper sessions.

## Implementation Notes for the Engineer

- Keep v1 limited to `PortfolioAgent`. Do not fan out skill resolution into every expertise agent until the contract proves stable.
- Prefer explicit tool allowlists over implicit tool inheritance.
- Keep skill content compact. The goal is a contract fragment, not another long prompt.
- The remote profile API `skills` contract is a hard prerequisite. Do not silently stash skills in unrelated fields if top-level persistence is unavailable.
- If Nanobot alignment becomes important later, treat it as an import/export format problem, not as a runtime architecture dependency.
