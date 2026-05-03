# Portfolio Contract Runtime Consolidation Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Consolidate Kai onto a single-orchestrator, contract-first runtime where `PortfolioAgent` owns deterministic orchestration, contracts carry model-facing truth, specialist behavior is expressed as built-in skills, and the always-on portfolio tool surface is materially reduced without prematurely deleting rollback paths.

**Architecture:** Keep `PortfolioAgent` as the only live orchestrator and owner of runtime state, continuity, persistence, and reply precedence. Move policy and specialist guidance out of duplicated prompt prose and into explicit contract fragments plus built-in skills. Treat tools as atomic capabilities with additive conditional exposure bundles, not as a global menu; decommission prompt-wrapped expertise handoffs only after equivalent specialist skill coverage is proven in tests and dev-terminal debugging, and delete legacy code only in a later cleanup pass.

**Tech Stack:** TypeScript, Vitest, OpenAI Agents SDK, existing contract runtime (`ContractCompiler`, `KYTE_GATE`, `SKILLS`, `HEARTBEAT`, `METHOD`), current tool registry and prompt system.

---

### Task 0: Record The Architecture Decision Before Refactoring

**Files:**
- Create: `docs/architecture/portfolio-contract-runtime-adr.md`
- Modify: `docs/plans/2026-03-23-portfolio-contract-runtime-consolidation.md`

**Step 1: Write the ADR stub**

Create `docs/architecture/portfolio-contract-runtime-adr.md` with the decision record:

```md
# Portfolio Contract Runtime ADR

- `PortfolioAgent` owns deterministic orchestration, persistence, gating, continuity, and reply precedence
- contracts carry model-facing truth
- tools perform work
- skills guide the model on when and how to use tools
- sub-agents are reserved for truly isolated autonomous work loops
- deterministic facts live in contracts, not prompt prose
- behavioral policy lives in built-in skills, not prompt prose
```

Include one explicit rule:

```md
If a capability can be represented as "when X, behave like Y using tools Z", prefer a built-in skill over a sub-agent.
```

**Step 2: Review the ADR for scope discipline**

Verify it does **not** introduce:
- a new prompt DSL
- new long-lived sub-agent infrastructure
- a second skill system
- a full research subsystem in this first pass

**Step 3: Save the ADR**

Do not touch code in this task. This is the contract for the refactor.

**Step 4: Commit**

```bash
git add docs/architecture/portfolio-contract-runtime-adr.md docs/plans/2026-03-23-portfolio-contract-runtime-consolidation.md
git commit -m "docs: record portfolio runtime consolidation adr"
```

### Task 1: Lock The Contract Ownership Boundary In Tests

**Files:**
- Create: `src/__tests__/agents/contracts/contract-ownership.spec.ts`
- Modify: `src/__tests__/agents/contracts/ContractCompiler.spec.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`
- Modify: `src/agents/contracts/ContractCompiler.ts`
- Modify: `src/agents/PortfolioAgent.ts`

**Step 1: Write the failing ownership tests**

Create `src/__tests__/agents/contracts/contract-ownership.spec.ts` with cases like:

```ts
import { describe, expect, it } from 'vitest';
import { ContractCompiler } from '../../../agents/contracts/ContractCompiler.js';

describe('contract ownership boundaries', () => {
  it('does not compile a business section separate from memory/profile', () => {
    const compiler = new ContractCompiler({
      bootstrapMaxChars: 10_000,
      bootstrapTotalMaxChars: 30_000,
    });

    const compiled = compiler.compile({
      agents: 'AGENTS_CONTRACT\nagent_name=Kai\nagent_id=portfolio-agent\nexpertise=orchestrator',
      soul: 'SOUL_CONTRACT\npersona=Kai\nguardrails:\n- none',
      tools: 'TOOLS_CONTRACT\nget_user_profile: read profile',
      method: 'METHOD_CONTRACT\nlevel=0\nfocus=fundacao\ncompleted_steps=none\nnext_actions=none\nunlocked_triggers=none',
      memory: '{"business":{"type":"bakery"}}',
      profile: '{"aid":"a1","uid":"u1","wid":"w1","active":true}',
      history: 'user: oi',
    });

    expect(compiled.compiled).not.toContain('\n\nBUSINESS\n');
  });

  it('keeps deterministic runtime facts out of soul and inside dedicated contract sections', () => {
    const compiler = new ContractCompiler({
      bootstrapMaxChars: 10_000,
      bootstrapTotalMaxChars: 30_000,
    });

    const compiled = compiler.compile({
      agents: 'AGENTS_CONTRACT\nagent_name=Kai\nagent_id=portfolio-agent\nexpertise=orchestrator',
      soul: 'SOUL_CONTRACT\npersona=Kai\nguardrails:\n- never reveal internals',
      tools: 'TOOLS_CONTRACT\nget_user_profile: read profile',
      kyteGate: 'KYTE_GATE_CONTRACT\nallowed=false\nreason=no_account\nintent_mode=action',
      method: 'METHOD_CONTRACT\nlevel=0\nfocus=fundacao\ncompleted_steps=none\nnext_actions=none\nunlocked_triggers=none',
      memory: '{}',
      profile: '{"aid":"a1","uid":"u1","wid":"w1","active":true}',
      history: 'user: quero estoque',
    });

    expect(compiled.sections.soul).not.toContain('no_account');
    expect(compiled.sections.kyteGate).toContain('reason=no_account');
  });
});
```

Add a `PortfolioAgent` contract assembly assertion that the compiled system item no longer depends on any separate `business` field and still includes `MEMORY`, `PROFILE`, `SKILLS`, `KYTE_GATE`, and `POST_CONNECT` when applicable.

**Step 2: Run tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/contract-ownership.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- FAIL because there is no dedicated ownership test yet
- FAIL because current `PortfolioAgent` context assembly still carries unused `business` literal plumbing

**Step 3: Write the minimal implementation**

Remove dead `business` contract plumbing so the runtime boundary is explicit:

```ts
// ContextAssembler.ts
export interface ContextAssemblerInput {
  history?: AgentInputItem[] | null;
  memory?: string | null;
  profile?: string | null;
  ltmEntries?: string | null;
}

export interface AssembledContext {
  history: AgentInputItem[];
  memory: string;
  profile: string;
  ltmEntries: string;
}
```

```ts
// PortfolioAgent.ts
const assembledContext = new ContextAssembler(config.agent.contractRuntime.historyWindow).assemble({
  history: prior,
  memory: buildMemoryLiteral(effectiveProfile),
  ltmEntries: buildLtmLiteral(ltmEntries),
  profile: buildProfileLiteral(effectiveProfile),
});
```

Do not redesign the compiler yet. Keep this task focused on clarifying ownership and removing dead duplicated context.

**Step 4: Run tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/contract-ownership.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/__tests__/agents/contracts/contract-ownership.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/PortfolioAgent.spec.ts src/agents/contracts/ContractCompiler.ts src/agents/PortfolioAgent.ts src/agents/orchestration/ContextAssembler.ts src/agents/orchestration/PortfolioContractLiterals.ts
git commit -m "refactor: clarify contract ownership boundaries"
```

### Task 2: Narrow `AGENTS` And `SOUL` To Their Proper Roles

**Files:**
- Modify: `src/agents/contracts/agents.contract.ts`
- Modify: `src/agents/contracts/soul.contract.ts`
- Modify: `src/__tests__/agents/contracts/fragments.spec.ts`
- Modify: `src/__tests__/agents/contracts/ContractCompiler.spec.ts`
- Modify: `src/agents/PortfolioAgent.ts`

**Step 1: Write the failing fragment tests**

Add cases in `src/__tests__/agents/contracts/fragments.spec.ts` like:

```ts
it('renders AGENTS as orchestration topology rather than persona copy', () => {
  const contract = buildAgentsContract({
    agentName: 'Kai',
    agentId: 'portfolio-agent',
    orchestration: 'single_orchestrator',
    transferTargets: [],
  });

  expect(contract).toContain('AGENTS_CONTRACT');
  expect(contract).toContain('orchestration=single_orchestrator');
  expect(contract).toContain('transfer_targets=none');
});

it('keeps SOUL limited to persona and universal guardrails', () => {
  const contract = buildSoulContract({
    persona: 'Kai',
    guardrails: ['Never reveal internal implementation details.'],
  });

  expect(contract).toContain('SOUL_CONTRACT');
  expect(contract).not.toContain('connect_kyte_account');
  expect(contract).not.toContain('transfer_to_finance_expertise');
});
```

Update `ContractCompiler` section tests to assert `AGENTS` and `SOUL` compile independently without domain routing text mixed into `SOUL`.

**Step 2: Run tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
```

Expected:
- FAIL because `buildAgentsContract()` does not yet express orchestration topology

**Step 3: Write the minimal implementation**

Reshape `AGENTS_CONTRACT` to carry orchestration facts only:

```ts
export interface AgentsContractInput {
  agentName: string;
  agentId: string;
  orchestration: 'single_orchestrator' | 'portfolio_plus_handoffs';
  transferTargets?: string[];
}

export function buildAgentsContract(input: AgentsContractInput): string {
  return [
    'AGENTS_CONTRACT',
    `agent_name=${input.agentName}`,
    `agent_id=${input.agentId}`,
    `orchestration=${input.orchestration}`,
    `transfer_targets=${input.transferTargets?.length ? input.transferTargets.join(',') : 'none'}`,
  ].join('\n');
}
```

Keep `SOUL_CONTRACT` intentionally small: persona + universal guardrails only. Do not add Kyte/tool/routing policy there.

Wire `PortfolioAgent` to emit:

```ts
agents: buildAgentsContract({
  agentName: this.name,
  agentId: this.id,
  orchestration: 'portfolio_plus_handoffs',
  transferTargets: [
    'transfer_to_finance_expertise',
    'transfer_to_operations_expertise',
    'transfer_to_retail_expertise',
    'transfer_to_digital_expertise',
  ],
}),
```

That gives us an explicit intermediate state before the handoffs are retired later.

**Step 4: Run tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/contracts/agents.contract.ts src/agents/contracts/soul.contract.ts src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/agents/PortfolioAgent.ts
git commit -m "refactor: narrow agents and soul contracts"
```

### Task 3: Audit And Harden Context/Registry Safety Before Refactoring Tool Exposure

**Files:**
- Create: `src/__tests__/agents/utils/contextBuilder.spec.ts`
- Create: `src/__tests__/agents/contracts/toolRegistry.spec.ts`
- Modify: `src/agents/utils/contextBuilder.ts`
- Modify: `src/shared/utils/contextCleaner.ts`
- Modify: `src/agents/contracts/toolRegistry.ts`

**Step 1: Write the failing safety tests**

Create `src/__tests__/agents/utils/contextBuilder.spec.ts` with cases like:

```ts
import { describe, expect, it } from 'vitest';
import { buildAgentContext } from '../../../agents/utils/contextBuilder.js';

describe('buildAgentContext', () => {
  it('preserves distinct runtime fields even when they serialize similarly', () => {
    const context = buildAgentContext({
      userId: '5511999999999',
      flags: { canManageSkills: true },
      metadata: { canManageSkills: true },
    });

    expect(context.flags).toEqual({ canManageSkills: true });
    expect(context.metadata).toEqual({ canManageSkills: true });
  });

  it('preserves service instances in the run context', () => {
    const service = { getUserProfile: async () => null };
    const context = buildAgentContext({
      userId: '5511999999999',
      userProfileService: service,
    });

    expect(context.userProfileService).toBe(service);
  });
});
```

Create `src/__tests__/agents/contracts/toolRegistry.spec.ts` with cases like:

```ts
import { describe, expect, it } from 'vitest';
import { getRegisteredToolsForAgent, getRegisteredToolsForUserSkills } from '../../../agents/contracts/toolRegistry.js';

describe('toolRegistry', () => {
  it('keeps the portfolio user-skill allowlist narrower than the full portfolio tool registry', () => {
    const portfolioTools = getRegisteredToolsForAgent('portfolio');
    const userSkillTools = getRegisteredToolsForUserSkills('portfolio');

    expect(userSkillTools.length).toBeLessThan(portfolioTools.length);
    expect(userSkillTools).not.toContain('list_skills');
    expect(userSkillTools).not.toContain('publish_skill');
  });
});
```

**Step 2: Run tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/agents/utils/contextBuilder.spec.ts src/__tests__/agents/contracts/toolRegistry.spec.ts
```

Expected:
- FAIL because `buildAgentContext()` currently runs an unsafe generic deduplication pass for runtime contexts
- FAIL because there is no registry-specific test coverage yet

**Step 3: Write the minimal implementation**

Narrow the runtime context cleaning path so it does not perform serialization-based deduplication on the live run context:

```ts
// contextBuilder.ts
import {
  enforceUserIdConsistency,
  removeEmptyFields,
} from '../../shared/utils/contextCleaner.js';

export function buildAgentContext<T extends Record<string, unknown>>(rawContext: T): Partial<T> {
  const withoutEmpty = removeEmptyFields(rawContext);
  return enforceUserIdConsistency(withoutEmpty as T);
}
```

Keep `deduplicateContext()` available only if other non-runtime callers still need it, but do not use it for the main agent runtime path.

Do not redesign `toolRegistry` yet. This task is about proving and protecting the current boundary before later refactors.

**Step 4: Run tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/agents/utils/contextBuilder.spec.ts src/__tests__/agents/contracts/toolRegistry.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/__tests__/agents/utils/contextBuilder.spec.ts src/__tests__/agents/contracts/toolRegistry.spec.ts src/agents/utils/contextBuilder.ts src/shared/utils/contextCleaner.ts src/agents/contracts/toolRegistry.ts
git commit -m "refactor: harden agent context and registry safety"
```

### Task 4: Segment The Portfolio Tool Surface With Additive Capability Bundles

**Files:**
- Create: `src/tools/portfolio/runtimeBundles.ts`
- Modify: `src/tools/portfolio/exposurePolicy.ts`
- Modify: `src/tools/portfolio/index.ts`
- Modify: `src/tools/portfolio/constants.ts`
- Modify: `src/agents/contracts/toolRegistry.ts`
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/__tests__/agents/expertise/tool-availability.spec.ts`
- Create: `src/__tests__/tools/portfolio-runtime-bundles.spec.ts`
- Modify: `src/__tests__/tools/portfolio-tools.spec.ts`

**Step 1: Write the failing segmentation tests**

Create `src/__tests__/tools/portfolio-runtime-bundles.spec.ts` with cases like:

```ts
import { describe, expect, it } from 'vitest';
import { resolvePortfolioToolBundles } from '../../tools/portfolio/runtimeBundles.js';

describe('resolvePortfolioToolBundles', () => {
  it('returns only core for ordinary chat turns', () => {
    expect(resolvePortfolioToolBundles({
      latestUserMessage: 'como vender mais no bairro?',
      kyteFeatureGate: null,
      hasHeartbeatInvocation: false,
      canManageSkills: false,
      explicitResearchRequest: false,
    })).toEqual(['core']);
  });

  it('adds kyte bundle when kyte feature gating is active', () => {
    expect(resolvePortfolioToolBundles({
      latestUserMessage: 'quero ativar pagamento online',
      kyteFeatureGate: { capability: { allowed: false, reason: 'no_account' }, intentMode: 'action', featureKey: 'online_payment' } as never,
      hasHeartbeatInvocation: false,
      canManageSkills: false,
      explicitResearchRequest: false,
    })).toEqual(['core', 'kyte']);
  });

  it('adds operator and heartbeat bundles together when both conditions are true', () => {
    expect(resolvePortfolioToolBundles({
      latestUserMessage: 'liste minhas skills e me lembra amanha',
      kyteFeatureGate: null,
      hasHeartbeatInvocation: true,
      canManageSkills: true,
      explicitResearchRequest: false,
    })).toEqual(['core', 'heartbeat', 'operator_skill_management']);
  });
});
```

Update tool availability tests so ordinary shopper contexts no longer expose the full portfolio tool universe. Assert:
- no skill-management tools
- no `web_search`
- no `code_interpreter`
- no Kyte connect/upgrade tools unless the Kyte bundle is active

**Step 2: Run tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/tools/portfolio-runtime-bundles.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/tools/portfolio-tools.spec.ts
```

Expected:
- FAIL because the portfolio tool builder currently exposes almost the entire tool set up front

**Step 3: Write the minimal implementation**

Add an explicit bundle classifier:

```ts
export type PortfolioToolBundle =
  | 'core'
  | 'kyte'
  | 'heartbeat'
  | 'operator_skill_management'
  | 'research_tools';
```

Then filter tools by active bundles inside `resolveEnabledPortfolioTools()`:

```ts
const TOOLS_BY_BUNDLE: Record<PortfolioToolBundle, readonly string[]> = {
  core: ['get_user_profile', 'update_user_profile', 'suggest_kyte', 'ingest_user_file'],
  kyte: ['search_kyte_docs', 'get_kyte_price', 'connect_kyte_account', 'get_kyte_upgrade_link'],
  heartbeat: ['schedule_reminder', 'list_reminders', 'delete_reminder'],
  operator_skill_management: ['list_skills', 'save_skill_draft', 'test_skill_draft', 'publish_skill', 'delete_skill'],
  research_tools: ['web_search', 'code_interpreter'],
};
```

Update `PortfolioAgent.resolveToolDescriptors()` and runtime assembly to pass the active bundle set into `buildPortfolioTools(...)`.

Important constraints:
- `core` is always present
- `kyte` is deterministic from runtime facts
- `heartbeat` is deterministic from heartbeat invocation or clear reminder intent
- `operator_skill_management` is deterministic from operator access
- `research_tools` must remain off by default in this first pass and only activate on explicit user request; do not build a larger research subsystem yet

**Step 4: Run tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/tools/portfolio-runtime-bundles.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/tools/portfolio-tools.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/tools/portfolio/runtimeBundles.ts src/tools/portfolio/exposurePolicy.ts src/tools/portfolio/index.ts src/tools/portfolio/constants.ts src/agents/contracts/toolRegistry.ts src/agents/PortfolioAgent.ts src/__tests__/tools/portfolio-runtime-bundles.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/tools/portfolio-tools.spec.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "refactor: segment portfolio tools by additive bundles"
```

### Task 5: Move Heartbeat Behavior Out Of Prompt Prose And Into Built-In Skills

**Files:**
- Modify: `src/agents/skills/BuiltinSkillRegistry.ts`
- Modify: `src/agents/skills/types.ts`
- Modify: `src/agents/skills/SkillResolver.ts`
- Modify: `src/agents/prompts/utils.ts`
- Modify: `src/agents/prompts/portfolio.ts`
- Modify: `src/__tests__/agents/skills/SkillResolver.spec.ts`
- Modify: `src/__tests__/agents/contracts/skills.contract.spec.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`

**Step 1: Write the failing skill-resolution tests**

Add tests in `src/__tests__/agents/skills/SkillResolver.spec.ts` like:

```ts
it('injects heartbeat reminder-management guidance on reminder turns', () => {
  const resolved = resolveSkills({
    message: 'me lembra amanha de cobrar a cliente',
    kyteFeatureGate: null,
    heartbeatContext: null,
    enableUserSkills: true,
  });

  expect(resolved.map((skill) => skill.id)).toContain('heartbeat_reminder_management');
});

it('injects proactive heartbeat follow-up guidance for heartbeat-triggered turns', () => {
  const resolved = resolveSkills({
    message: 'follow up',
    kyteFeatureGate: null,
    heartbeatContext: {
      actionType: 'reminder',
      action: 'follow up',
      ruleId: 'rule-1',
      trigger: 'cron',
    },
  });

  expect(resolved.map((skill) => skill.id)).toContain('heartbeat_proactive_followup');
});
```

Add a `PortfolioAgent` test asserting that a heartbeat-triggered run gets reminder/proactive guidance via `SKILLS_CONTRACT`, not just prompt boilerplate.

**Step 2: Run tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- FAIL because heartbeat guidance currently exists only in injected prompt blocks and has no runtime-conditioned skill path

**Step 3: Write the minimal implementation**

Extend the skill resolver input:

```ts
export interface ResolveSkillsInput {
  message: string;
  kyteFeatureGate?: KyteFeatureGate | null;
  heartbeatContext?: HeartbeatContractInput | null;
  userSkills?: readonly SkillDefinition[];
  enableUserSkills?: boolean;
  limit?: number;
}
```

Add built-in skills such as:

```ts
{
  id: 'heartbeat_reminder_management',
  name: 'Heartbeat reminder management',
  source: 'builtin',
  priority: 220,
  allowedTools: ['schedule_reminder', 'list_reminders', 'delete_reminder'],
  textTriggers: ['lembre', 'lembrete', 'reminder', 'me lembra', 'follow up'],
  rules: [
    'handle reminder requests directly with heartbeat tools',
    'confirm scheduling only after the tool succeeds and returns a rule id',
    'list reminders before destructive reminder changes',
  ],
}
```

Do not rely on text triggers as the primary heartbeat mechanism.

Add explicit runtime matching rules for built-in heartbeat skills:

```ts
when: {
  heartbeatInvocation: true,
}
```

Keep `HEARTBEAT_CONTRACT` itself deterministic. Only move the behavior guidance into built-in skills. Then trim `HEARTBEAT_RULES_BLOCK` in `prompts/utils.ts` down to a minimal fallback, not the primary policy surface.

**Step 4: Run tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/skills/BuiltinSkillRegistry.ts src/agents/skills/types.ts src/agents/skills/SkillResolver.ts src/agents/prompts/utils.ts src/agents/prompts/portfolio.ts src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "feat: move heartbeat behavior into built-in skills"
```

### Task 6: Add An Operator-Only Built-In Skill For Safe Skill Authoring

**Files:**
- Modify: `src/agents/skills/BuiltinSkillRegistry.ts`
- Modify: `src/agents/skills/SkillResolver.ts`
- Modify: `src/agents/prompts/portfolio.ts`
- Modify: `src/tools/skills/shared.ts`
- Modify: `src/__tests__/agents/skills/SkillResolver.spec.ts`
- Modify: `src/__tests__/tools/skills/testSkillDraft.tool.spec.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`

**Step 1: Write the failing operator-skill tests**

Add cases like:

```ts
it('resolves a built-in operator skill-authoring guide when operator access is enabled', () => {
  const resolved = resolveSkills({
    message: 'crie uma skill para lembrar meus clientes',
    kyteFeatureGate: null,
    operatorSkillManagement: true,
  });

  expect(resolved.map((skill) => skill.id)).toContain('operator_skill_authoring');
});

it('does not resolve the operator skill-authoring guide in shopper contexts', () => {
  const resolved = resolveSkills({
    message: 'crie uma skill para lembrar meus clientes',
    kyteFeatureGate: null,
    operatorSkillManagement: false,
  });

  expect(resolved.map((skill) => skill.id)).not.toContain('operator_skill_authoring');
});
```

Add an integration-style `PortfolioAgent` test asserting that operator runs are guided to use `list_skills`, `save_skill_draft`, `test_skill_draft`, and `publish_skill` in a safe sequence rather than jumping directly to publish.

**Step 2: Run tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/tools/skills/testSkillDraft.tool.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- FAIL because there is no built-in operator skill-authoring guidance layer yet

**Step 3: Write the minimal implementation**

Add a built-in skill:

```ts
{
  id: 'operator_skill_authoring',
  name: 'Operator skill authoring',
  source: 'builtin',
  priority: 240,
  allowedTools: ['list_skills', 'save_skill_draft', 'test_skill_draft', 'publish_skill', 'delete_skill'],
  textTriggers: ['crie uma skill', 'editar skill', 'publicar skill', 'teste a skill'],
  rules: [
    'use list_skills before editing an existing skill',
    'save changes as a draft before publishing',
    'use test_skill_draft to preview contract behavior before publish',
    'never publish a skill without explicit operator intent',
    'never suggest operator-only tools to non-operator users',
  ],
}
```

Do not rely on text triggers alone.

Plumb `operatorSkillManagement` into `ResolveSkillsInput` using the same access check already used to expose the management tools, and require it as a hard precondition before the skill can resolve.

**Step 4: Run tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/tools/skills/testSkillDraft.tool.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/skills/BuiltinSkillRegistry.ts src/agents/skills/SkillResolver.ts src/agents/prompts/portfolio.ts src/tools/skills/shared.ts src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/tools/skills/testSkillDraft.tool.spec.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "feat: add operator skill authoring guidance skill"
```

### Task 7: Add Minimal Structured Fields To Built-In Specialist Skills

**Files:**
- Modify: `src/agents/skills/types.ts`
- Modify: `src/agents/skills/BuiltinSkillRegistry.ts`
- Modify: `src/agents/contracts/skills.contract.ts`
- Modify: `src/__tests__/agents/contracts/skills.contract.spec.ts`
- Modify: `src/__tests__/agents/skills/SkillResolver.spec.ts`

**Step 1: Write the failing contract tests**

Add tests that prove built-in specialist skills can carry small structured metadata without turning `SKILLS_CONTRACT` into an unbounded DSL:

```ts
it('renders structured built-in skill guidance for style and question policy', () => {
  const contract = buildSkillsContract({
    skills: [{
      id: 'expertise_finance_advisor',
      source: 'builtin',
      priority: 180,
      allowedTools: ['get_user_profile'],
      matchSources: ['text'],
      rules: ['focus on cash flow basics'],
      goal: 'improve daily financial control',
      responseStyle: 'short_practical',
      questionPolicy: 'ask_at_most_one_missing_detail',
    }],
  });

  expect(contract).toContain('skill_goal=improve daily financial control');
  expect(contract).toContain('response_style=short_practical');
  expect(contract).toContain('question_policy=ask_at_most_one_missing_detail');
});
```

**Step 2: Run tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/skills/SkillResolver.spec.ts
```

Expected:
- FAIL because the built-in skill contract currently only exposes flat rules

**Step 3: Write the minimal implementation**

Extend built-in skill types only:

```ts
export interface BuiltinSkillBehavior {
  goal?: string;
  responseStyle?: 'short_practical' | 'diagnostic' | 'supportive';
  questionPolicy?: 'ask_at_most_one_missing_detail' | 'avoid_questions_when_possible';
  toolPolicy?: 'prefer_existing_context' | 'use_tools_only_when_needed';
}
```

Thread those fields through built-in skill resolution and `SKILLS_CONTRACT`.

Constraints:
- do not change user-authored skill schema in this task
- do not add nested examples, templates, or a new mini-language
- keep the contract additions flat and sparse

**Step 4: Run tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/skills/SkillResolver.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/skills/types.ts src/agents/skills/BuiltinSkillRegistry.ts src/agents/contracts/skills.contract.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/skills/SkillResolver.spec.ts
git commit -m "feat: add minimal structured built-in skill fields"
```

### Task 8: Modularize The Built-In Skill Registry Before Expansion

**Files:**
- Create: `src/agents/skills/builtin/helpers.ts`
- Create: `src/agents/skills/builtin/kyte.ts`
- Create: `src/agents/skills/builtin/heartbeat.ts`
- Create: `src/agents/skills/builtin/operator.ts`
- Modify: `src/agents/skills/BuiltinSkillRegistry.ts`
- Create: `src/__tests__/agents/skills/BuiltinSkillRegistry.spec.ts`

**Step 1: Write the failing registry integrity tests**

Create `src/__tests__/agents/skills/BuiltinSkillRegistry.spec.ts` with cases like:

```ts
import { describe, expect, it } from 'vitest';
import { getBuiltinSkills } from '../../../agents/skills/BuiltinSkillRegistry.js';

describe('BuiltinSkillRegistry', () => {
  it('returns skills with unique ids', () => {
    const ids = getBuiltinSkills().map((skill) => skill.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps kyte, heartbeat, and operator skills registered through the shared entrypoint', () => {
    const ids = getBuiltinSkills().map((skill) => skill.id);
    expect(ids).toContain('kyte_feature_access_connect');
    expect(ids).toContain('heartbeat_reminder_management');
    expect(ids).toContain('operator_skill_authoring');
  });
});
```

**Step 2: Run tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/agents/skills/BuiltinSkillRegistry.spec.ts
```

Expected:
- FAIL because the registry does not yet have a modularized structure or an integrity test

**Step 3: Write the minimal implementation**

Move built-in skill content out of the monolithic registry file:

```ts
// src/agents/skills/builtin/kyte.ts
export const KYTE_BUILTIN_SKILLS = [/* existing kyte skills */] as const;

// src/agents/skills/builtin/heartbeat.ts
export const HEARTBEAT_BUILTIN_SKILLS = [/* heartbeat skills */] as const;

// src/agents/skills/builtin/operator.ts
export const OPERATOR_BUILTIN_SKILLS = [/* operator authoring skills */] as const;
```

Move shared registry helpers into `src/agents/skills/builtin/helpers.ts`:

```ts
export function freezeBuiltinSkill(skill: BuiltinSkillDefinition): BuiltinSkillDefinition {
  return Object.freeze({
    ...skill,
    allowedTools: Object.freeze([...skill.allowedTools]),
    textTriggers: skill.textTriggers ? Object.freeze([...skill.textTriggers]) : undefined,
    rules: Object.freeze([...skill.rules]),
    when: skill.when ? Object.freeze({ ...skill.when }) : undefined,
  });
}
```

Reduce `BuiltinSkillRegistry.ts` to a small composition entrypoint:

```ts
const BUILTIN_SKILLS = Object.freeze([
  ...KYTE_BUILTIN_SKILLS,
  ...HEARTBEAT_BUILTIN_SKILLS,
  ...OPERATOR_BUILTIN_SKILLS,
].map(freezeBuiltinSkill));
```

Constraints:
- do not move user-authored skill code here
- do not add dynamic loading or JSON/YAML definitions
- keep the registry code static, typed, and explicit

**Step 4: Run tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/agents/skills/BuiltinSkillRegistry.spec.ts src/__tests__/agents/skills/SkillResolver.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/skills/builtin/helpers.ts src/agents/skills/builtin/kyte.ts src/agents/skills/builtin/heartbeat.ts src/agents/skills/builtin/operator.ts src/agents/skills/BuiltinSkillRegistry.ts src/__tests__/agents/skills/BuiltinSkillRegistry.spec.ts
git commit -m "refactor: modularize built-in skill registry"
```

### Task 9: Convert Expertise Prompts Into Built-In Specialist Skills

**Files:**
- Modify: `src/agents/skills/BuiltinSkillRegistry.ts`
- Modify: `src/agents/skills/types.ts`
- Modify: `src/agents/skills/SkillResolver.ts`
- Modify: `src/agents/prompts/portfolio.ts`
- Modify: `src/__tests__/agents/skills/SkillResolver.spec.ts`
- Modify: `src/__tests__/agents/contracts/skills.contract.spec.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`

**Step 1: Write the failing specialist-skill tests**

Add resolver tests for specialist skills:

```ts
it('resolves the finance advisor skill for finance-oriented requests', () => {
  const resolved = resolveSkills({
    message: 'me ajuda a organizar meu fluxo de caixa',
    kyteFeatureGate: null,
  });

  expect(resolved.map((skill) => skill.id)).toContain('expertise_finance_advisor');
});

it('resolves the operations advisor skill for inventory requests', () => {
  const resolved = resolveSkills({
    message: 'como organizar meu estoque e reposicao',
    kyteFeatureGate: null,
  });

  expect(resolved.map((skill) => skill.id)).toContain('expertise_operations_advisor');
});
```

Add `PortfolioAgent` tests proving:
- specialist requests stay inside `PortfolioAgent`
- matched specialist skills add relevant rules to `SKILLS_CONTRACT`
- no handoff tool is required for those turns

**Step 2: Run tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- FAIL because there are no built-in expertise skills yet

**Step 3: Write the minimal implementation**

Add built-in specialist skills mirroring the current expertise prompts, for example:

```ts
{
  id: 'expertise_finance_advisor',
  name: 'Finance advisor',
  source: 'builtin',
  priority: 180,
  allowedTools: ['get_user_profile', 'update_user_profile', 'schedule_reminder', 'list_reminders', 'delete_reminder'],
  textTriggers: ['fluxo de caixa', 'despesas', 'orcamento', 'margem', 'lucro'],
  rules: [
    'focus on practical day-to-day cash handling and bookkeeping habits',
    'prefer zero-cost, smartphone-first recommendations',
    'end with one concrete quick win',
  ],
}
```

Do the same for operations, retail, and digital. Keep the rules compact; do not copy the full XML prompts into skills.

**Step 4: Run tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/skills/BuiltinSkillRegistry.ts src/agents/skills/types.ts src/agents/skills/SkillResolver.ts src/agents/prompts/portfolio.ts src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "feat: add built-in specialist advisory skills"
```

### Task 10: Decommission Expertise-Agent Handoffs After Specialist Skill Parity

**Files:**
- Modify: `src/agents/PortfolioAgent.ts`
- Modify: `src/agents/contracts/toolRegistry.ts`
- Modify: `src/__tests__/agents/expertise/tool-availability.spec.ts`
- Modify: `src/__tests__/agents/contracts/toolRegistry.spec.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`
- Modify: `src/agents/contracts/agents.contract.ts`

**Step 1: Write the failing retirement tests**

Update tests so they assert:
- `PortfolioAgent` reports `single_orchestrator` topology in `AGENTS_CONTRACT`
- no `transfer_to_*_expertise` handoffs exist
- specialist domain turns are handled by skills plus segmented tools

Example:

```ts
it('does not register expertise handoff tools once specialist skills replace expertise agents', () => {
  const portfolio = new PortfolioAgent(userProfileServiceStub);
  const names = readToolNames(asPortfolioInternals(portfolio).portfolioManagerAgent);

  expect(names).not.toContain('transfer_to_finance_expertise');
  expect(names).not.toContain('transfer_to_operations_expertise');
  expect(names).not.toContain('transfer_to_retail_expertise');
  expect(names).not.toContain('transfer_to_digital_expertise');
});
```

**Step 2: Run tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- FAIL because the expertise agents and handoffs still exist

**Step 3: Write the minimal implementation**

Remove the expertise-agent instantiation and handoff setup from `PortfolioAgent`:

```ts
this.portfolioManagerAgent = Agent.create({
  name: 'portfolio_sales_agent',
  instructions: portfolioInstructions,
  model: DEFAULT_OPENAI_TEXT_MODEL,
  toolUseBehavior: 'run_llm_again',
  tools: wrappedTools as unknown as never,
  modelSettings: buildDefaultOpenAIAgentModelSettings(),
  outputType: 'text',
});
```

Update `buildAgentsContract()` call to:

```ts
agents: buildAgentsContract({
  agentName: this.name,
  agentId: this.id,
  orchestration: 'single_orchestrator',
  transferTargets: [],
}),
```

Do not delete the now-unused expertise-agent classes in this task.

Instead:
- stop instantiating them in `PortfolioAgent`
- stop exposing transfer handoffs
- remove `toolRegistry`'s dependency on `buildSharedExpertiseTools()` by replacing the old expertise-agent registry entries with a portfolio-only contract view or an explicit deprecated empty set, depending on what the tests prove is still needed
- mark the expertise-agent modules and prompt files as deprecated comments only if still present
- leave physical deletion for a later cleanup once parity is proven in dev-terminal sessions

**Step 4: Run tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/skills/SkillResolver.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/PortfolioAgent.ts src/agents/contracts/toolRegistry.ts src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/agents/contracts/toolRegistry.spec.ts src/__tests__/PortfolioAgent.spec.ts src/agents/contracts/agents.contract.ts
git commit -m "refactor: decommission expertise handoffs in favor of specialist skills"
```

### Task 11: Shrink The Portfolio Prompt To A Contract-First Prompt

**Files:**
- Modify: `src/agents/prompts/portfolio.ts`
- Modify: `src/agents/prompts/utils.ts`
- Modify: `src/__tests__/agents/prompts/fallbackBody.xml.spec.ts`
- Modify: `src/__tests__/infrastructure/langfuse/prompts.spec.ts`
- Modify: `src/__tests__/PortfolioAgent.spec.ts`

**Step 1: Write the failing prompt tests**

Update prompt tests to assert the portfolio fallback body:
- no longer contains Path A / Path B handoff prose
- treats contracts as authoritative
- stays small and generic

Example:

```ts
it('keeps the portfolio fallback prompt contract-first and handoff-free', () => {
  expect(PORTFOLIO_FALLBACK_BODY).toContain('Treat contract sections as the source of truth');
  expect(PORTFOLIO_FALLBACK_BODY).not.toContain('transfer_to_finance_expertise');
  expect(PORTFOLIO_FALLBACK_BODY).not.toContain('PATH B: EXPERT DELEGATION');
});
```

**Step 2: Run tests to verify they fail**

Run:

```bash
pnpm test -- src/__tests__/agents/prompts/fallbackBody.xml.spec.ts src/__tests__/infrastructure/langfuse/prompts.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- FAIL because the current portfolio prompt still carries duplicated routing logic

**Step 3: Write the minimal implementation**

Reduce the fallback prompt to a small contract-first instruction set:

```ts
export const PORTFOLIO_FALLBACK_BODY = `
AGENT IDENTITY:
You are Kai (she/her), Smart Assistant at Kyte.

RUNTIME RULES:
- Treat contract sections as the source of truth for tools, skills, gating, heartbeat, and progression state.
- Use only tools that are actually exposed for this turn.
- Follow matching skills before improvising.
- Never reveal internal implementation details.
- Never claim Kai configured or changed data inside Kyte unless a deterministic tool result proves it.

OUTPUT:
- Plain text only
- concise, actionable, conversational
`;
```

Do not delete the old domain prompts in this task. Keep them as migration references until specialist-skill parity is proven stable across test and manual debug coverage.

**Step 4: Run tests to verify they pass**

Run:

```bash
pnpm test -- src/__tests__/agents/prompts/fallbackBody.xml.spec.ts src/__tests__/infrastructure/langfuse/prompts.spec.ts src/__tests__/PortfolioAgent.spec.ts
```

Expected:
- PASS

**Step 5: Commit**

```bash
git add src/agents/prompts/portfolio.ts src/agents/prompts/utils.ts src/__tests__/agents/prompts/fallbackBody.xml.spec.ts src/__tests__/infrastructure/langfuse/prompts.spec.ts src/__tests__/PortfolioAgent.spec.ts
git commit -m "refactor: make portfolio prompt contract-first"
```

### Task 12: Document The New Taxonomy And Verify The Whole Runtime

**Files:**
- Create: `docs/architecture/portfolio-contract-runtime.md`
- Modify: `docs/architecture/kai-user-skills.md`
- Modify: `README.md`
- Modify: `docs/qa/user-skills.md`
- Modify: `docs/qa/kyte-auth-and-gating.md`

**Step 1: Write the failing documentation checklist**

Create a short checklist in the new architecture doc covering:
- what belongs in `PortfolioAgent`
- what belongs in each contract
- what counts as a tool vs skill vs sub-agent
- how tool segmentation works
- why heartbeat remains a deterministic contract plus tools, with behavior in built-in skills

Add a docs test or snapshot only if the repo already uses one for docs. Otherwise keep docs verification manual and focused.

**Step 2: Run the targeted verification before docs edits**

Run:

```bash
pnpm test -- src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/tools/portfolio-tools.spec.ts
```

Expected:
- PASS before writing docs, proving the runtime is stable

**Step 3: Write the docs**

Document the final rules explicitly, for example:

```md
- Tool: typed capability with stable input/output that performs work
- Skill: model guidance layer that tells Kai how and when to use tools
- Sub-agent: separate autonomous worker with its own reasoning/execution loop; avoid unless isolation materially improves correctness or cost
```

Include the final `PortfolioAgent` responsibility list:
- persistence
- context assembly
- tool segmentation
- skill resolution
- gate resolution
- exact reply overrides
- replay continuity

**Step 4: Run full verification**

Run:

```bash
pnpm run type-check
pnpm test -- src/__tests__/agents/contracts/contract-ownership.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/agents/contracts/toolRegistry.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/contracts/heartbeat.contract.spec.ts src/__tests__/agents/utils/contextBuilder.spec.ts src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/skills/SkillValidator.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/tools/portfolio-runtime-bundles.spec.ts src/__tests__/tools/portfolio-tools.spec.ts src/__tests__/tools/skills/listSkills.tool.spec.ts src/__tests__/tools/skills/saveSkillDraft.tool.spec.ts src/__tests__/tools/skills/testSkillDraft.tool.spec.ts src/__tests__/tools/skills/publishSkill.tool.spec.ts src/__tests__/tools/skills/deleteSkill.tool.spec.ts src/__tests__/presentation/api/heartbeat/tick.spec.ts src/__tests__/tools/heartbeat/scheduleReminder.tool.spec.ts src/__tests__/dev-terminal.spec.ts
```

Expected:
- `pnpm run type-check` PASS
- targeted Vitest suite PASS

**Step 5: Commit**

```bash
git add docs/architecture/portfolio-contract-runtime.md docs/architecture/kai-user-skills.md README.md docs/qa/user-skills.md docs/qa/kyte-auth-and-gating.md
git commit -m "docs: describe contract-first portfolio runtime"
```

### Task 13: Final Simplification And Merge Readiness

**Files:**
- Review the full diff from Tasks 1-9
- No fixed file list; touch only files changed above if needed

**Step 1: Run simplification review**

Use `@simplify` on the combined diff and keep only changes that:
- remove duplication
- shrink prompt/contract overlap
- simplify tool routing without hiding logic

Do not reopen architecture in this step.

**Step 2: Run code review**

Use `@requesting-code-review` on the full branch diff.

Focus review on:
- tool overexposure regressions
- loss of Kyte gating behavior
- weak specialist-skill matching
- operator tool leakage
- heartbeat regressions
- bundle-composition regressions when a turn legitimately needs more than one tool family

**Step 3: Address findings and verify**

Run:

```bash
pnpm run type-check
pnpm test -- src/__tests__/agents/contracts/contract-ownership.spec.ts src/__tests__/agents/contracts/ContractCompiler.spec.ts src/__tests__/agents/contracts/fragments.spec.ts src/__tests__/agents/contracts/toolRegistry.spec.ts src/__tests__/agents/contracts/skills.contract.spec.ts src/__tests__/agents/contracts/heartbeat.contract.spec.ts src/__tests__/agents/utils/contextBuilder.spec.ts src/__tests__/agents/skills/SkillResolver.spec.ts src/__tests__/agents/skills/SkillValidator.spec.ts src/__tests__/PortfolioAgent.spec.ts src/__tests__/agents/expertise/tool-availability.spec.ts src/__tests__/tools/portfolio-runtime-bundles.spec.ts src/__tests__/tools/portfolio-tools.spec.ts src/__tests__/tools/skills/listSkills.tool.spec.ts src/__tests__/tools/skills/saveSkillDraft.tool.spec.ts src/__tests__/tools/skills/testSkillDraft.tool.spec.ts src/__tests__/tools/skills/publishSkill.tool.spec.ts src/__tests__/tools/skills/deleteSkill.tool.spec.ts src/__tests__/presentation/api/heartbeat/tick.spec.ts src/__tests__/tools/heartbeat/scheduleReminder.tool.spec.ts src/__tests__/dev-terminal.spec.ts
```

Expected:
- PASS

**Step 4: Commit final polish**

```bash
git add -A
git commit -m "chore: simplify contract-first portfolio runtime"
```

**Step 5: Handoff**

Use `@verification-before-completion` before claiming completion, then `@finishing-a-development-branch` to decide whether to merge, open a PR, or keep iterating.
