# Kyte Feature Gating Stage 3 Shared-Runtime User Skills Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Add tenant-scoped, user-authored skills that resolve through the existing Stage 2 skill runtime without introducing a second skill-selection or contract path.

**Architecture:** Stage 2 already established the correct split: `PortfolioAgent` owns deterministic runtime facts, continuity, and reply precedence; the skill runtime owns behavior selection through `SKILLS_CONTRACT`. Stage 3 must extend that exact path by storing validated user-authored skills in the profile payload, merging them with built-in skills inside the existing resolver, and serializing both sources through the current compact `SKILLS_CONTRACT` format.

**Tech Stack:** TypeScript, Zod, Vitest, existing profile/conversation APIs, existing Stage 2 `PortfolioAgent`, `SkillResolver`, and `SKILLS_CONTRACT` runtime.

---

This plan supersedes the earlier Stage 3 draft that still assumed `SkillResolver`, `skills.contract.ts`, and compiler wiring did not exist yet. Do not recreate those components. Extend the current Stage 2 runtime in place.

### Task 0: Extend The Remote Profile API Contract For Skills

**Files:**
- Modify: external profile API schema/service outside this repository
- Modify: `src/infrastructure/external/clients/profile/UserProfileApiClient.ts`
- Modify: `src/shared/mappers/userProfile.ts`
- Test: external profile API contract tests outside this repository
- Test: `src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts`

**Step 1: Write the failing remote contract test**

The remote profile API must prove that top-level `skills`:

- is accepted on `PUT /user-profile`
- is persisted without dropping nested fields
- is returned on `GET /user-profile`
- remains optional for clients that do not send it

Use a representative payload shape:

```ts
const payload = {
  aid: 'aid-skill-probe',
  uid: 'uid-skill-probe',
  wid: '551199991234',
  skills: [
    {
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
    },
  ],
};
```

**Step 2: Run the existing live probe to verify the current failure**

Run:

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

Expected: `putHasSkills=false` and `getHasSkills=false`

**Step 3: Implement the remote contract**

Add explicit top-level `skills` support in the remote profile API and keep nested validation strict. Update the local client DTOs to match the remote shape:

```ts
export interface SkillDefinitionDTO {
  id: string;
  name: string;
  status: 'draft' | 'published' | 'disabled';
  allowedTools: string[];
  triggers: {
    intents?: string[];
    keywords?: string[];
    channels?: string[];
  };
  behavior: {
    goal: string;
    doRules: string[];
    dontRules: string[];
    examples?: Array<{ user: string; assistant: string }>;
  };
  priority?: number;
}

export interface UserProfileDTO {
  // existing fields...
  skills?: SkillDefinitionDTO[];
}
```

**Step 4: Run the repository regression test**

Run:

```bash
pnpm test -- src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts
```

Expected: FAIL first, then PASS once the DTO and mapper round-trip `skills`

**Step 5: Re-run the live probe**

Run the same Node probe from Step 2.

Expected: `putHasSkills=true` and `getHasSkills=true`

**Step 6: Commit**

```bash
git add src/infrastructure/external/clients/profile/UserProfileApiClient.ts src/shared/mappers/userProfile.ts src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts
git commit -m "feat: extend profile api contract for user skills"
```

### Task 1: Add The Shared Skill Domain Model And Profile Mapping

**Files:**
- Create: `src/shared/types/Skill.ts`
- Modify: `src/shared/types/UserProfile.ts`
- Modify: `src/shared/types/index.ts`
- Modify: `src/shared/mappers/userProfile.ts`
- Modify: `src/infrastructure/external/clients/profile/UserProfileApiClient.ts`
- Test: `src/__tests__/shared/types/Skill.spec.ts`
- Test: `src/__tests__/shared/mappers/userProfile.spec.ts`
- Test: `src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts`

**Step 1: Write the failing type tests**

Create `src/__tests__/shared/types/Skill.spec.ts`:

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
      triggers: { keywords: ['bundle'] },
      behavior: {
        goal: 'Lead with bundles first.',
        doRules: ['Offer complementary bundles first.'],
        dontRules: ['Do not invent prices.'],
      },
      priority: 80,
    });

    expect(parsed.status).toBe('published');
  });
});
```

**Step 2: Run the targeted tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/shared/types/Skill.spec.ts src/__tests__/shared/mappers/userProfile.spec.ts src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts
```

Expected: FAIL because `Skill.ts` does not exist yet and profile mapping cannot round-trip `skills`

**Step 3: Implement the minimal domain model**

Create `src/shared/types/Skill.ts`:

```ts
import { z } from 'zod';

export const SkillStatusSchema = z.enum(['draft', 'published', 'disabled']);
export const SkillChannelSchema = z.enum(['whatsapp']);

export const SkillTriggerSchema = z.object({
  intents: z.array(z.string().trim().min(1)).max(8).optional(),
  keywords: z.array(z.string().trim().min(1)).max(12).optional(),
  channels: z.array(SkillChannelSchema).max(2).optional(),
}).default({});

export const SkillBehaviorSchema = z.object({
  goal: z.string().trim().min(1).max(500),
  doRules: z.array(z.string().trim().min(1)).max(8).default([]),
  dontRules: z.array(z.string().trim().min(1)).max(8).default([]),
  examples: z.array(z.object({
    user: z.string().trim().min(1).max(280),
    assistant: z.string().trim().min(1).max(500),
  })).max(3).optional(),
});

export const SkillDefinitionSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(240).optional(),
  status: SkillStatusSchema.default('draft'),
  allowedTools: z.array(z.string().trim().min(1)).max(8).default([]),
  triggers: SkillTriggerSchema,
  behavior: SkillBehaviorSchema,
  priority: z.number().int().min(0).max(100).default(50),
}).strict();

export type SkillDefinition = z.infer<typeof SkillDefinitionSchema>;
```

**Step 4: Extend profile mapping**

Add `skills?: SkillDefinition[]` to `UserProfile` and preserve it across inbound and outbound mapping. Keep storage top-level; do not stash skills in `metadata`, `progress`, or another unrelated field.

**Step 5: Re-run the targeted tests**

Run:

```bash
pnpm test -- src/__tests__/shared/types/Skill.spec.ts src/__tests__/shared/mappers/userProfile.spec.ts src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts
```

Expected: PASS with round-trip coverage for `draft`, `published`, and `disabled`

**Step 6: Commit**

```bash
git add src/shared/types/Skill.ts src/shared/types/UserProfile.ts src/shared/types/index.ts src/shared/mappers/userProfile.ts src/infrastructure/external/clients/profile/UserProfileApiClient.ts src/__tests__/shared/types/Skill.spec.ts src/__tests__/shared/mappers/userProfile.spec.ts src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts
git commit -m "feat: add profile-backed user skill data model"
```

### Task 2: Add Validation And Normalization For User-Authored Skills

**Files:**
- Create: `src/agents/skills/SkillValidator.ts`
- Modify: `src/agents/skills/index.ts`
- Modify: `src/agents/contracts/toolRegistry.ts`
- Test: `src/__tests__/agents/skills/SkillValidator.spec.ts`

**Step 1: Write the failing validator tests**

Create `src/__tests__/agents/skills/SkillValidator.spec.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { validateSkillDefinition } from '../../../agents/skills/SkillValidator.js';

describe('validateSkillDefinition', () => {
  it('rejects tools not registered for portfolio', () => {
    const result = validateSkillDefinition({
      id: 'bad-tool',
      name: 'Bad Tool',
      status: 'published',
      allowedTools: ['rm_everything'],
      triggers: { keywords: ['bundle'] },
      behavior: {
        goal: 'Bad',
        doRules: [],
        dontRules: [],
      },
    });

    expect(result.ok).toBe(false);
  });
});
```

**Step 2: Run the validator test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/agents/skills/SkillValidator.spec.ts
```

Expected: FAIL because `SkillValidator.ts` does not exist

**Step 3: Implement validation and normalization**

Create `src/agents/skills/SkillValidator.ts`:

```ts
import { getRegisteredToolsForAgent } from '../contracts/toolRegistry.js';
import { SkillDefinitionSchema, type SkillDefinition } from '../../shared/types/Skill.js';

const INJECTION_MARKERS = [
  '<system',
  '<tool',
  'AGENTS_CONTRACT',
  'SOUL_CONTRACT',
  'KYTE_GATE_CONTRACT',
  'SKILLS_CONTRACT',
];

export type SkillValidationResult =
  | { ok: true; value: SkillDefinition }
  | { ok: false; errors: string[] };

export function validateSkillDefinition(input: unknown): SkillValidationResult {
  const parsed = SkillDefinitionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((issue) => issue.message) };
  }

  const skill = parsed.data;
  const allowedPortfolioTools = new Set(getRegisteredToolsForAgent('portfolio'));
  const normalized = {
    ...skill,
    allowedTools: skill.allowedTools.filter((tool) => allowedPortfolioTools.has(tool)),
    triggers: {
      intents: [...new Set(skill.triggers.intents ?? [])],
      keywords: [...new Set(skill.triggers.keywords ?? [])],
      channels: skill.triggers.channels,
    },
  };

  const errors: string[] = [];
  if (skill.allowedTools.some((tool) => !allowedPortfolioTools.has(tool))) {
    errors.push('allowedTools must be registered for portfolio');
  }
  if (skill.status === 'published' && !(normalized.triggers.intents?.length || normalized.triggers.keywords?.length)) {
    errors.push('published skills must define at least one trigger');
  }
  const textBlob = JSON.stringify(normalized).toLowerCase();
  if (INJECTION_MARKERS.some((marker) => textBlob.includes(marker.toLowerCase()))) {
    errors.push('skill content contains prompt-injection markers');
  }

  return errors.length ? { ok: false, errors } : { ok: true, value: normalized };
}
```

**Step 4: Re-run the validator test**

Run:

```bash
pnpm test -- src/__tests__/agents/skills/SkillValidator.spec.ts
```

Expected: PASS with invalid-tool and prompt-injection coverage

**Step 5: Commit**

```bash
git add src/agents/skills/SkillValidator.ts src/agents/skills/index.ts src/agents/contracts/toolRegistry.ts src/__tests__/agents/skills/SkillValidator.spec.ts
git commit -m "feat: add user skill validation guardrails"
```

### Task 3: Extend The Existing Stage 2 Skill Resolver To Merge Built-In And User Skills

**Files:**
- Modify: `src/agents/skills/types.ts`
- Modify: `src/agents/skills/SkillResolver.ts`
- Modify: `src/agents/skills/index.ts`
- Modify: `src/agents/skills/BuiltinSkillRegistry.ts`
- Test: `src/__tests__/agents/skills/SkillResolver.spec.ts`

**Step 1: Write the failing resolver tests**

Add these cases to `src/__tests__/agents/skills/SkillResolver.spec.ts`:

```ts
it('keeps runtime-matched built-in skills ahead of user-authored keyword skills', () => {
  const result = resolveSkills({
    message: 'quero ativar pagamento online',
    kyteFeatureGate: makeGate(),
    userSkills: [
      {
        id: 'bundle-offer',
        name: 'Bundle Offer',
        status: 'published',
        allowedTools: ['get_user_profile'],
        triggers: { keywords: ['pagamento'] },
        behavior: {
          goal: 'Lead with bundles.',
          doRules: ['Offer bundles first.'],
          dontRules: ['Do not invent pricing.'],
        },
        priority: 100,
      },
    ],
  });

  expect(result[0]?.id).toBe('kyte_feature_access_connect');
  expect(result.map((skill) => skill.id)).toContain('bundle-offer');
});
```

**Step 2: Run the resolver test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts
```

Expected: FAIL because the resolver only knows built-in skills today

**Step 3: Implement merged resolution inside the existing runtime**

Modify `src/agents/skills/types.ts` so the resolved contract shape can represent both sources without changing `SKILLS_CONTRACT`:

```ts
export type ResolvedSkillSource = 'builtin' | 'user';

export type BuiltinSkillKyteReason =
  | 'no_account'
  | 'plan_too_low'
  | 'subscription_expired'
  | 'incomplete_profile';

export interface ResolvedSkill {
  id: string;
  source: ResolvedSkillSource;
  priority: number;
  allowedTools: readonly string[];
  rules: readonly string[];
  matchSources: Array<'runtime' | 'text'>;
}

export interface ResolveSkillsInput {
  message: string;
  kyteFeatureGate?: KyteFeatureGate | null;
  userSkills?: readonly SkillDefinition[];
  enableUserSkills?: boolean;
  limit?: number;
}
```

Do this while you are already editing `types.ts`. Do not keep deriving `BuiltinSkillKyteReason` from `CapabilityResult`; make the union explicit here so the built-in skill runtime no longer depends on an unrelated service type for its public matching contract.

Modify `src/agents/skills/SkillResolver.ts` to add a single exported resolver:

```ts
export function resolveSkills(input: ResolveSkillsInput): ResolvedSkill[] {
  const builtin = resolveBuiltinSkills({
    message: input.message,
    kyteFeatureGate: input.kyteFeatureGate,
    limit: input.limit,
  });

  const user = input.enableUserSkills
    ? resolveUserSkills({
        message: input.message,
        skills: input.userSkills ?? [],
      })
    : [];

  return [...builtin, ...user]
    .sort((left, right) => {
      if (left.source !== right.source) return left.source === 'builtin' ? -1 : 1;
      if (right.priority !== left.priority) return right.priority - left.priority;
      return left.id.localeCompare(right.id);
    })
    .slice(0, input.limit ?? 3);
}
```

This ordering is intentional policy, not an accident:

- built-in skills sort ahead of user-authored skills
- the global cap remains `3`
- on safety-critical or Kyte-gated turns, matching built-ins may consume all visible skill slots and crowd out user-authored skills

Document that behavior in tests and architecture notes as a safety constraint. Do not try to “reserve” a slot for user skills in v1.

User-authored skills must be converted into the same compact `rules` array as built-ins:

```ts
function userSkillToResolved(skill: SkillDefinition): ResolvedSkill {
  return {
    id: skill.id,
    source: 'user',
    priority: skill.priority,
    allowedTools: skill.allowedTools,
    matchSources: ['text'],
    rules: [
      `pursue this goal: ${skill.behavior.goal}`,
      ...skill.behavior.doRules.map((rule) => `do: ${rule}`),
      ...skill.behavior.dontRules.map((rule) => `do not: ${rule}`),
    ],
  };
}
```

**Step 4: Re-run the resolver test**

Run:

```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts
```

Expected: PASS with coverage for built-in precedence, published-only matching, and result cap

**Step 5: Commit**

```bash
git add src/agents/skills/types.ts src/agents/skills/SkillResolver.ts src/agents/skills/index.ts src/agents/skills/BuiltinSkillRegistry.ts src/__tests__/agents/skills/SkillResolver.spec.ts
git commit -m "feat: merge user skills into existing skill resolver"
```

### Task 4: Keep The Existing SKILLS Contract Surface And Wire Merged Resolution Into PortfolioAgent

**Files:**
- Modify: `src/agents/contracts/skills.contract.ts`
- Modify: `src/agents/contracts/ContractCompiler.ts`
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/shared/config/config.ts`
- Test: `src/__tests__/agents/contracts/skills.contract.spec.ts`
- Modify: `src/__tests__/agents/contracts/ContractCompiler.spec.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`
- Modify: `src/__tests__/integration/agent-runtime.spec.ts`

**Step 1: Write the failing runtime tests**

Add these assertions:

```ts
it('injects built-in and user-authored skills through the same SKILLS contract', async () => {
  const contract = buildSkillsContract({
    skills: [
      {
        id: 'bundle-offer',
        source: 'user',
        priority: 80,
        allowedTools: ['get_user_profile'],
        matchSources: ['text'],
        rules: ['pursue this goal: Lead with bundles.'],
      },
    ],
  });

  expect(contract).toContain('SKILLS_CONTRACT');
  expect(contract).toContain('skill_id=bundle-offer');
  expect(contract).toContain('allowed_tools=get_user_profile');
  expect(contract).toContain('skill_rule=pursue this goal: Lead with bundles.');
});
```

**Step 2: Run the targeted tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/integration/agent-runtime.spec.ts
```

Expected: FAIL because `PortfolioAgent` still resolves only built-in skills

**Step 3: Implement the runtime wiring**

Keep the Stage 2 contract format. Do not invent a second fragment shape. Widen `buildSkillsContract()` to accept the shared `ResolvedSkill` type and switch `PortfolioAgent` to the merged resolver:

```ts
const resolvedSkills = resolveSkills({
  message: latestUserMessage ?? pendingUserIntent ?? '',
  kyteFeatureGate: input.kyteFeatureGate,
  userSkills: input.userProfile?.skills ?? [],
  enableUserSkills: config.featureFlags.userSkills,
});
```

Keep `ContractCompiler` section ordering unchanged:

- `TOOLS`
- `SKILLS`
- `KYTE_GATE`
- `POST_CONNECT`
- `METHOD`

Add `ENABLE_USER_SKILLS` parsing in `src/shared/config/config.ts` and expose `config.featureFlags.userSkills`.

**Step 4: Re-run the targeted tests**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/integration/agent-runtime.spec.ts
```

Expected: PASS and snapshots show `SKILLS` only when matching user-authored skills are published and the feature flag is enabled

**Step 5: Commit**

```bash
git add src/agents/contracts/skills.contract.ts src/agents/contracts/ContractCompiler.ts src/agents/PortfolioAgent.ts src/shared/config/config.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/integration/agent-runtime.spec.ts
git commit -m "feat: resolve profile-backed user skills through portfolio runtime"
```

### Task 5: Add Operator-Gated Skill Authoring Tools

**Files:**
- Create: `src/tools/skills/listSkills.tool.ts`
- Create: `src/tools/skills/saveSkillDraft.tool.ts`
- Create: `src/tools/skills/publishSkill.tool.ts`
- Create: `src/tools/skills/deleteSkill.tool.ts`
- Create: `src/tools/skills/testSkillDraft.tool.ts`
- Create: `src/tools/skills/index.ts`
- Modify: `src/tools/portfolio/index.ts`
- Modify: `src/shared/types/AppRunContext.ts`
- Modify: `src/agents/prompts/portfolio.ts`
- Test: `src/__tests__/tools/skills/listSkills.tool.spec.ts`
- Test: `src/__tests__/tools/skills/saveSkillDraft.tool.spec.ts`
- Test: `src/__tests__/tools/skills/publishSkill.tool.spec.ts`
- Test: `src/__tests__/tools/skills/deleteSkill.tool.spec.ts`
- Test: `src/__tests__/tools/skills/testSkillDraft.tool.spec.ts`
- Modify: `src/__tests__/agents/expertise/tool-availability.spec.ts`
- Modify: `src/__tests__/shared/utils/AppRunContext.test.ts`

**Step 1: Write the failing tool tests**

Create `src/__tests__/tools/skills/saveSkillDraft.tool.spec.ts`:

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

    expect(result.success).toBe(true);
  });
});
```

**Step 2: Run the tool tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/tools/skills/listSkills.tool.spec.ts src/__tests__/tools/skills/saveSkillDraft.tool.spec.ts src/__tests__/tools/skills/publishSkill.tool.spec.ts src/__tests__/tools/skills/deleteSkill.tool.spec.ts src/__tests__/tools/skills/testSkillDraft.tool.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/shared/utils/AppRunContext.test.ts
```

Expected: FAIL because the tools and run-context flags do not exist

**Step 3: Implement operator gating**

Extend `AppRunContextSchema` so these fields are typed and testable:

```ts
flags: z.object({
  canManageSkills: z.boolean().optional(),
}).catchall(z.unknown()).optional(),

metadata: z.object({
  canManageSkills: z.boolean().optional(),
}).catchall(z.unknown()).optional(),
```

Every skill-management tool must use `isEnabled` and reject execution unless one of these is true:

- `ctx.flags?.canManageSkills === true`
- `ctx.metadata?.canManageSkills === true`
- a dedicated internal/dev mode flag is set

**Step 4: Implement the tools**

Tool behaviors:

```ts
// list_skills
return createSuccessResponse('Skills loaded.', {
  data: { skills: ctx.userProfile?.skills ?? [] },
});

// save_skill_draft
const validated = validateSkillDefinition({ ...params.skill, status: 'draft' });
if (!validated.ok) return createErrorResponse(validated.errors.join('; '));

// test_skill_draft
const preview = buildSkillsContract({
  skills: resolveSkills({
    message: params.message,
    userSkills: [{ ...validated.value, status: 'published' }],
    enableUserSkills: true,
  }),
});
```

Persist through `UserProfileService.updateUserProfile`. Do not use ad hoc cache storage.

**Step 5: Re-run the tool tests**

Run:

```bash
pnpm test -- src/__tests__/tools/skills/listSkills.tool.spec.ts src/__tests__/tools/skills/saveSkillDraft.tool.spec.ts src/__tests__/tools/skills/publishSkill.tool.spec.ts src/__tests__/tools/skills/deleteSkill.tool.spec.ts src/__tests__/tools/skills/testSkillDraft.tool.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/shared/utils/AppRunContext.test.ts
```

Expected: PASS and tool-availability coverage proves shopper contexts do not receive skill-management tools

**Step 6: Commit**

```bash
git add src/tools/skills src/tools/portfolio/index.ts src/shared/types/AppRunContext.ts src/agents/prompts/portfolio.ts src/__tests__/tools/skills src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/shared/utils/AppRunContext.test.ts
git commit -m "feat: add operator-gated user skill authoring tools"
```

### Task 6: Add Documentation, Operator Dev Path, And Final Verification

**Files:**
- Create: `docs/architecture/kai-user-skills.md`
- Modify: `README.md`
- Modify: `src/presentation/cli/dev-terminal.ts`
- Modify: `src/__tests__/dev-terminal.spec.ts`

**Step 1: Write the failing dev-terminal and docs smoke tests**

Add a dev-terminal test that can build an operator run context with `canManageSkills=true`:

```ts
it('builds an operator run context for skill authoring smoke tests', () => {
  const ctx = buildDevTerminalContext({
    userId: '5511999999999',
    flags: { canManageSkills: true },
  });

  expect(ctx.flags?.canManageSkills).toBe(true);
});
```

**Step 2: Run the smoke test to verify it fails**

Run:

```bash
pnpm test -- src/__tests__/dev-terminal.spec.ts
```

Expected: FAIL because the operator helper does not exist yet

**Step 3: Implement the minimal operator path and docs**

Update `src/presentation/cli/dev-terminal.ts` with an explicit operator/dev toggle for local skill-authoring smoke tests. Document:

- why user-authored skills are structured profile data, not raw prompt files
- how Stage 3 extends the Stage 2 runtime instead of replacing it
- precedence rules: built-in skills sort ahead of user skills when both match
- the `3`-skill global cap may intentionally leave no room for user-authored skills on safety-critical turns
- feature-flag and operator-gating requirements
- future packaging/export work as a separate follow-up

**Step 4: Run full verification**

Run:

```bash
pnpm run type-check
pnpm test -- src/__tests__/shared/types/Skill.spec.ts src/__tests__/shared/mappers/userProfile.spec.ts src/__tests__/infrastructure/persistence/services/UserProfileRepository.spec.ts src/__tests__/agents/skills/SkillValidator.spec.ts src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/integration/agent-runtime.spec.ts src/__tests__/tools/skills/listSkills.tool.spec.ts src/__tests__/tools/skills/saveSkillDraft.tool.spec.ts src/__tests__/tools/skills/publishSkill.tool.spec.ts src/__tests__/tools/skills/deleteSkill.tool.spec.ts src/__tests__/tools/skills/testSkillDraft.tool.spec.ts src/__tests__/shared/utils/AppRunContext.test.ts src/__tests__/dev-terminal.spec.ts
```

Expected:

- `pnpm run type-check` exits `0`
- targeted Vitest suite exits `0`
- built-in Kyte skills still resolve exactly as before
- user skills only appear in `SKILLS_CONTRACT` when enabled, published, and matched
- skill-management tools remain unavailable in non-operator contexts

**Step 5: Commit**

```bash
git add docs/architecture/kai-user-skills.md README.md src/presentation/cli/dev-terminal.ts src/__tests__/dev-terminal.spec.ts
git commit -m "docs: document shared-runtime user skills rollout"
```

## Implementation Notes For The Engineer

- Do not create a second resolver, a second contract fragment, or a second prompt format for user skills.
- Reuse the Stage 2 `SKILLS_CONTRACT` surface and the current `PortfolioAgent` contract assembly path.
- Built-in skills must remain first-class and deterministic; user-authored skills are an additive extension, not an override system for Kyte gating.
- Keep `BuiltinSkillKyteReason` as an explicit local union in `src/agents/skills/types.ts`; do not derive it from `CapabilityResult`.
- Keep v1 matching text-only for user-authored skills. Do not add tool execution graphs, subagents, or filesystem-backed prompt packs in this stage.
- Treat built-ins-first ordering plus the `3`-skill cap as intentional safety policy, even when that means no user-authored skill is exposed on a given turn.
- If the remote profile API contract for `skills` is not available, stop. Do not silently store user skills in unrelated profile fields.
