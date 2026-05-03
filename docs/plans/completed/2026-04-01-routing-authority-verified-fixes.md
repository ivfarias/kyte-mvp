# Routing Authority Verified Fixes — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use ceo:executing-plans to implement this plan task-by-task.

**Goal:** Fix the six verified production defects identified by forensic audit of the routing authority design and code review report: add error observability to the semantic routing path, feed recent context into semantic routing, resolve dead deterministic renderer paths, align prompt precedence, update stale architecture docs, and remove orphaned code.

**Architecture:** The live runtime follows `TurnAnalysis` → `RuntimeSelection` → `PortfolioAgent` orchestration. These changes are surgical fixes to verified gaps in that existing pipeline — not a redesign. Each task is independent and can ship separately.

**Cross-reference:** Findings from `CODE_REVIEW_REPORT.md` (March 31, 2026) that overlap with the routing path are incorporated here as Task 6. Remaining code review items (HeartbeatOrchestrator sequential writes, O(n²) context dedup, stringly-typed error detection) are tracked separately.

**Tech Stack:** TypeScript, Vitest, OpenAI Agents SDK (`@openai/agents`), Zod

---

## Task 1: Feed recent conversation context into semantic routing

**Why:** `analyzeTurn()` accepts a `recentContext` parameter but `ensureRuntimeArtifacts()` never passes it. The semantic classifier always receives an empty string, making multi-turn routing effectively single-message. A follow-up like "e sobre aquilo?" after a Kyte feature discussion routes as `general` instead of `kyte_feature`.

**Files:**
- Create: `src/agents/runtime/RecentContextExtractor.ts`
- Test: `src/__tests__/agents/runtime/RecentContextExtractor.spec.ts`
- Modify: `src/agents/PortfolioAgent.ts:1780-1829` (`ensureRuntimeArtifacts`)
- Test: `src/__tests__/agents/runtime/TurnAnalysis.spec.ts` (add recentContext test)

### Step 1: Write the failing test for RecentContextExtractor

```typescript
// src/__tests__/agents/runtime/RecentContextExtractor.spec.ts
import { describe, expect, it } from 'vitest';

import { extractRecentContext } from '../../../agents/runtime/RecentContextExtractor.js';

describe('extractRecentContext', () => {
  it('returns empty string when history is empty', () => {
    expect(extractRecentContext([])).toBe('');
  });

  it('returns empty string when history has no user or assistant messages', () => {
    const items = [
      { type: 'message', role: 'system', content: 'system prompt' },
    ];
    expect(extractRecentContext(items as never[])).toBe('');
  });

  it('extracts the last 3 user/assistant exchanges', () => {
    const items = [
      { type: 'message', role: 'system', content: 'system prompt' },
      { type: 'message', role: 'user', content: 'quero ver meu estoque' },
      { type: 'message', role: 'assistant', content: 'Vou verificar seu estoque.' },
      { type: 'message', role: 'user', content: 'e o financeiro?' },
      { type: 'message', role: 'assistant', content: 'Aqui está o resumo financeiro.' },
      { type: 'message', role: 'user', content: 'e sobre aquilo?' },
      { type: 'message', role: 'assistant', content: 'Sobre o estoque, temos 42 produtos.' },
    ];
    const result = extractRecentContext(items as never[]);
    expect(result).toContain('quero ver meu estoque');
    expect(result).toContain('e o financeiro?');
    expect(result).toContain('e sobre aquilo?');
    expect(result).not.toContain('system prompt');
  });

  it('caps output at maxTurns=3 pairs by default', () => {
    const items = Array.from({ length: 20 }, (_, i) => ({
      type: 'message',
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `message ${i}`,
    }));
    const result = extractRecentContext(items as never[]);
    // Should only contain the last 6 items (3 pairs)
    expect(result).toContain('message 14');
    expect(result).toContain('message 19');
    expect(result).not.toContain('message 0');
  });

  it('handles items with nested content arrays', () => {
    const items = [
      {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: 'oi, quero ajuda' }],
      },
      {
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'Como posso ajudar?' }],
      },
    ];
    const result = extractRecentContext(items as never[]);
    expect(result).toContain('oi, quero ajuda');
    expect(result).toContain('Como posso ajudar?');
  });
});
```

### Step 2: Run test to verify it fails

Run: `npx vitest run src/__tests__/agents/runtime/RecentContextExtractor.spec.ts`
Expected: FAIL — module not found

### Step 3: Write minimal implementation

```typescript
// src/agents/runtime/RecentContextExtractor.ts

const DEFAULT_MAX_TURNS = 3;

interface MessageItem {
  type?: string;
  role?: string;
  content?: unknown;
}

function extractText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (typeof part === 'object' && part !== null && 'text' in part && typeof part.text === 'string') {
          return part.text;
        }
        return '';
      })
      .filter(Boolean)
      .join(' ');
  }
  return '';
}

export function extractRecentContext(
  history: readonly unknown[],
  maxTurns: number = DEFAULT_MAX_TURNS
): string {
  const conversational = (history as MessageItem[]).filter(
    (item) =>
      item.type === 'message' &&
      (item.role === 'user' || item.role === 'assistant')
  );

  const maxItems = maxTurns * 2;
  const recent = conversational.slice(-maxItems);

  if (recent.length === 0) return '';

  return recent
    .map((item) => {
      const prefix = item.role === 'user' ? 'User' : 'Assistant';
      return `${prefix}: ${extractText(item.content)}`;
    })
    .join('\n');
}
```

### Step 4: Run test to verify it passes

Run: `npx vitest run src/__tests__/agents/runtime/RecentContextExtractor.spec.ts`
Expected: PASS (all 5 tests)

### Step 5: Commit

```bash
git add src/agents/runtime/RecentContextExtractor.ts src/__tests__/agents/runtime/RecentContextExtractor.spec.ts
git commit -m "feat: add RecentContextExtractor for multi-turn semantic routing"
```

### Step 6: Write the failing integration test for recentContext in TurnAnalysis

Add to `src/__tests__/agents/runtime/TurnAnalysis.spec.ts`:

```typescript
it('passes recentContext to semantic classifier when provided', async () => {
  classifyIntentMock.mockResolvedValue({
    primaryDomain: 'kyte_feature',
    secondaryDomains: [],
    kyteFeatureKey: 'inventory_control',
    specialistSkillId: null,
    relationship: 'single_topic',
    intentMode: 'action',
    confidence: 0.9,
  });

  await analyzeTurn({
    message: 'e sobre aquilo?',
    runContext: makeContext(),
    userSkills: [],
    operatorSkillManagement: false,
    cachedPendingUserIntent: null,
    heartbeatContext: null,
    recentContext: 'User: quero ver meu estoque\nAssistant: Vou verificar.',
  });

  expect(classifyIntentMock).toHaveBeenCalledWith(
    expect.objectContaining({
      recentContext: 'User: quero ver meu estoque\nAssistant: Vou verificar.',
    })
  );
});
```

### Step 7: Run test to verify it passes

This test should already pass because `analyzeTurn` at `TurnAnalysis.ts:345` already forwards `input.recentContext ?? ''` to `classifyIntent`. The test verifies the wiring exists.

Run: `npx vitest run src/__tests__/agents/runtime/TurnAnalysis.spec.ts`
Expected: PASS

### Step 8: Wire recentContext into ensureRuntimeArtifacts

Modify `src/agents/PortfolioAgent.ts`. The `ensureRuntimeArtifacts` method needs access to the conversation history. Since it receives `runContext` (a `MutableRunContext`), thread the history through a new field.

In `preparePortfolioSession` (line 1153), after `prior` is loaded, seed it into the agent context:

```typescript
// After line 1172 (const agentContext = buildAgentContext(...)):
(agentContext as Record<string, unknown>).conversationHistory = prior;
```

In `ensureRuntimeArtifacts` (line 1799), add the `recentContext` parameter:

```typescript
import { extractRecentContext } from './runtime/RecentContextExtractor.js';

// Inside ensureRuntimeArtifacts, before the analyzeTurn call:
const conversationHistory =
  (mutableContext as Record<string, unknown>).conversationHistory as unknown[] | undefined;
const recentContext = extractRecentContext(conversationHistory ?? []);

// Add to the analyzeTurn call:
const turnAnalysis = await analyzeTurn({
  message: this.extractLatestUserMessage(mutableContext) ?? '',
  runContext: mutableContext,
  userSkills,
  operatorSkillManagement,
  cachedPendingUserIntent: this.extractPendingUserIntent(mutableContext),
  heartbeatContext: this.extractHeartbeatContext(mutableContext),
  postConnectFeature: wid
    ? this.getConversationState(mutableContext.userProfile as UserProfile | null | undefined).postConnectFeature
    : null,
  recentContext,
  kyteFeatureGateOverride:
    mutableContext.kyteFeatureGate === undefined ? undefined : mutableContext.kyteFeatureGate,
});
```

### Step 9: Run the full test suite to verify no regressions

Run: `npx vitest run src/__tests__/agents/runtime/`
Expected: All existing tests PASS

### Step 10: Commit

```bash
git add src/agents/PortfolioAgent.ts src/__tests__/agents/runtime/TurnAnalysis.spec.ts
git commit -m "feat: wire recentContext into semantic routing for multi-turn classification"
```

---

## Task 2: Remove dead deterministic renderer paths (login_link, post_connect)

**Why:** `resolveRuntimeSelection()` is called without `detectedPostConnect` from `ensureRuntimeArtifacts()` (line 1814). The `login_link` and `post_connect` renderer branches in `resolveDeterministicRenderer()` (lines 165-171) are unreachable dead code. `renderPostConnect()` exists and is tested but is never called by any production module. The architecture doc claims these are live deterministic overrides — they are not.

**Decision:** Remove the dead renderer kinds. Post-connect output is model-assisted via `POST_CONNECT` contract directives (`kyte-post-connect.mandate.md`), which is the live production behavior and works correctly. Keeping dead code that documentation claims is live is more dangerous than removing it.

**Files:**
- Modify: `src/agents/runtime/RuntimeSelection.ts:157-183` (remove dead branches)
- Modify: `src/agents/runtime/RuntimeSelection.ts:227-285` (remove `detectedPostConnect` param)
- Modify: `src/agents/runtime/types.ts:19-26` (remove `login_link`, `post_connect` from type)
- Modify: `src/agents/runtime/types.ts:60-76` (remove `detectedPostConnect` field)
- Delete: `src/agents/runtime/PostConnectRenderer.ts`
- Delete: `src/__tests__/agents/runtime/PostConnectRenderer.spec.ts`
- Test: `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`

### Step 1: Write the failing test proving the renderers are unreachable

Add to `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`:

```typescript
it('never produces login_link or post_connect renderer kinds', async () => {
  // Simulate kyteAuthContinuation — the only condition that could trigger login_link/post_connect
  const analysis = await analyzeTurn({
    message: 'kyte_connected',
    runContext: makeContext({
      userProfile: {
        _id: 'profile-1',
        aid: 'aid-1',
        uid: 'uid-1',
        wid: '5511999999999',
        active: true,
        kyte_user: true,
        preferences: {},
        creationDate: new Date(),
        updatedAt: new Date(),
      },
    }),
    userSkills: [],
    operatorSkillManagement: false,
    cachedPendingUserIntent: 'quero controle de estoque',
    heartbeatContext: null,
  });

  // Without detectedPostConnect, these renderers are impossible
  const selection = resolveSelection({ analysis, kyteUserConnected: true });
  expect(selection.deterministicRenderer).not.toBe('login_link');
  expect(selection.deterministicRenderer).not.toBe('post_connect');
});
```

### Step 2: Run test to verify it passes (proving the dead code)

Run: `npx vitest run src/__tests__/agents/runtime/RuntimeSelection.spec.ts`
Expected: PASS — confirms the renderers are unreachable

### Step 3: Commit the evidence test

```bash
git add src/__tests__/agents/runtime/RuntimeSelection.spec.ts
git commit -m "test: prove login_link and post_connect renderers are unreachable"
```

### Step 4: Remove dead code from types

Modify `src/agents/runtime/types.ts`:

Remove `'post_connect'` and `'login_link'` from `DETERMINISTIC_RENDERERS` array (lines 22-23):

```typescript
export const DETERMINISTIC_RENDERERS = [
  'none',
  'capability_report',
  'mixed_intent_clarification',
] as const;
```

Remove `detectedPostConnect` from the `RuntimeSelection` interface (line 68):

```typescript
// Remove this line:
//   detectedPostConnect: PostConnectRenderInput | null;
```

Also remove the `PostConnectRenderInput` import if it becomes unused.

### Step 5: Remove dead code from RuntimeSelection.ts

Modify `src/agents/runtime/RuntimeSelection.ts`:

Remove the `detectedPostConnect` parameter from `resolveDeterministicRenderer` (lines 158-171):

```typescript
function resolveDeterministicRenderer(
  analysis: TurnAnalysis
): RuntimeSelection['deterministicRenderer'] {
  if (analysis.capabilityListRequest) {
    return 'capability_report';
  }

  const kyteReason =
    analysis.kyteFeatureGate &&
    'reason' in analysis.kyteFeatureGate.capability
      ? analysis.kyteFeatureGate.capability.reason
      : undefined;
  if (analysis.semanticArbitration?.relationship === 'mixed_goal' && kyteReason === 'no_account') {
    return 'mixed_intent_clarification';
  }

  return 'none';
}
```

Remove `detectedPostConnect` from `resolveRuntimeSelection` input type (line 232) and internal usage (lines 265-266, 276):

```typescript
// Remove from input type:
//   detectedPostConnect?: PostConnectRenderInput | null;

// Simplify internal usage:
const deterministicRenderer = resolveDeterministicRenderer(input.analysis);

// Remove from return object:
//   detectedPostConnect,
```

Remove the `PostConnectRenderInput` import at the top of the file.

### Step 6: Delete orphaned PostConnectRenderer

```bash
rm src/agents/runtime/PostConnectRenderer.ts
rm src/__tests__/agents/runtime/PostConnectRenderer.spec.ts
```

### Step 7: Fix any TypeScript compilation errors

Run: `npx tsc --noEmit`

Fix any references to `detectedPostConnect` in test fixtures:
- `src/__tests__/PortfolioAgent.spec.ts:2575` — remove `detectedPostConnect: null`
- `src/__tests__/fixtures/runtime-turn.schema.spec.ts:64` — remove `detectedPostConnect: null`
- `src/__tests__/agents/PortfolioAgent.proofless-clarification.spec.ts:52` — remove `detectedPostConnect: null`

### Step 8: Run full test suite

Run: `npx vitest run`
Expected: All tests PASS

### Step 9: Commit

```bash
git add -u
git commit -m "fix: remove dead login_link/post_connect renderer paths and orphaned PostConnectRenderer"
```

---

## Task 3: Align prompt precedence model

**Why:** Both prompt sources (`portfolio.ts:31,46` and `whatsapp.portfolio.instructions.md:20,34`) say `SOUL guardrails — override everything, always`. The design doc proposes `AGENTS > SOUL` on operational matters. This is a contradiction. The live prompt is the production truth. The design doc should be updated to match — not the other way around, because changing SOUL precedence is a product behavior change that affects tone and guardrail arbitration.

**Decision:** Keep `SOUL > everything`. Update the design doc to reflect the actual production precedence model.

**Files:**
- Modify: `docs/plans/2026-04-01-routing-authority-contract-ownership-design.md` (lines 229-239)

### Step 1: Update the design doc precedence model

Replace the precedence section in the design doc with:

```markdown
## Precedence Model

To keep the architecture stable, the following precedence rules are required:

1. SOUL guardrails override everything, always. This is the production rule and the product intent.
2. Runtime facts win over prompt inference (evidence precedence, not behavioral precedence).
3. `RuntimeSelection` is the only authority allowed to finalize user-facing routing decisions (bundles, tools, skills, deterministic renderer).
4. Contract builders are pure renderers and may not reinterpret routing.
5. `ACTIVE_SKILL` outranks `SKILLS` on behavioral ambiguity.
6. Turn-scoped deterministic sections may narrow what is valid for the current turn, but may not invent a second routing model.

Note: "SOUL overrides everything" governs identity, voice, and guardrail arbitration. "Runtime facts win over prompt inference" governs evidence trust. These are different axes. A runtime fact about Kyte access state takes precedence as evidence, but SOUL guardrails still govern how Kai communicates that fact.

This precedence model is mandatory. Without it, the ownership model is only descriptive and can still drift in implementation.
```

### Step 2: Remove the contradictory claim from section 5 (Recommendation review in critique)

The critique doc and meta-critique already flag this correctly. No changes needed to those files — they are analysis artifacts.

### Step 3: Commit

```bash
git add docs/plans/2026-04-01-routing-authority-contract-ownership-design.md
git commit -m "docs: align design doc precedence model with production prompt (SOUL > everything)"
```

---

## Task 4: Update architecture doc to match live runtime

**Why:** `portfolio-contract-runtime.md:25` claims "deterministic exact-reply overrides for login links and post-connect guidance." After Task 2 removes the dead renderer kinds, this claim is definitively false. The architecture doc must match the code.

**Files:**
- Modify: `docs/architecture/portfolio-contract-runtime.md` (line 25)

### Step 1: Update the architecture doc

Replace line 25:

```markdown
- deterministic exact-reply overrides for login links and post-connect guidance
```

With:

```markdown
- model-assisted post-connect guidance via POST_CONNECT contract directives
- deterministic exact-reply override for mixed-intent clarification
```

### Step 2: Verify the doc is internally consistent

Read the full doc and ensure no other claim references deterministic login-link or post-connect overrides.

### Step 3: Commit

```bash
git add docs/architecture/portfolio-contract-runtime.md
git commit -m "docs: update architecture doc to match live post-connect and renderer behavior"
```

---

## Task 5: Add regression test for capability_report renderer behavior

**Why:** `capability_report` is listed in `DETERMINISTIC_RENDERERS` but is NOT a model bypass — it adds extra system items (`buildCapabilityReportContract` + `renderCapabilityFacts`) then still runs the model. This is correct behavior, but the type name is misleading. Rather than renaming (which would be churn), add a test that documents the actual behavior.

**Files:**
- Test: `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`

### Step 1: Add documentation test

Add to `src/__tests__/agents/runtime/RuntimeSelection.spec.ts`:

```typescript
it('capability_report is a deterministic renderer kind that enriches model input (not a model bypass)', async () => {
  const analysis = await analyzeTurn({
    message: 'liste suas skills',
    runContext: makeContext(),
    userSkills: [],
    operatorSkillManagement: false,
    cachedPendingUserIntent: null,
    heartbeatContext: null,
  });

  const selection = resolveSelection({ analysis, enableUserSkills: true });

  // capability_report IS a deterministic renderer kind
  expect(selection.deterministicRenderer).toBe('capability_report');
  // But it does NOT bypass the model — PortfolioAgent adds extra system items
  // (capabilityReportContract + capabilityFacts) then runs the model normally.
  // This test documents that distinction.
  expect(selection.policyFlags.requiresCapabilityEvidence).toBe(true);
});
```

### Step 2: Run test

Run: `npx vitest run src/__tests__/agents/runtime/RuntimeSelection.spec.ts`
Expected: PASS

### Step 3: Commit

```bash
git add src/__tests__/agents/runtime/RuntimeSelection.spec.ts
git commit -m "test: document capability_report renderer as model-enriching, not model-bypassing"
```

---

## Task 6: Add error observability to semantic routing path (P0 from code review)

**Why:** The code review report (March 31, 2026) identifies `SemanticIntentClassifier.ts:128` and `suggestKyte.tool.ts:138` as P0 silent-catch issues. The classifier is the exact function that receives the `recentContext` we're wiring in Task 1. If the classifier silently swallows API timeouts, parse failures, or network errors, we cannot distinguish "the model classified this as general" from "the model never ran." This directly undermines the value of Task 1.

**Additionally:** `buildSystemPrompt()` at `SemanticIntentClassifier.ts:54` rebuilds the prompt string on every classification call. Since we're already in this file, hoist it to module scope.

**Files:**
- Modify: `src/agents/runtime/SemanticIntentClassifier.ts:54-73` (hoist buildSystemPrompt)
- Modify: `src/agents/runtime/SemanticIntentClassifier.ts:75-131` (add logging to catch/fallback paths)
- Modify: `src/tools/shared/suggestKyte.tool.ts:100-141` (add logging to catch/fallback paths)
- Test: `src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts` (new — verify warn is called on failure)

### Step 1: Write the failing test for classifier error logging

```typescript
// src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { openaiCreateMock } = vi.hoisted(() => ({
  openaiCreateMock: vi.fn(),
}));

vi.mock('../../../agents/core/openai.js', () => ({
  openai: {
    chat: {
      completions: {
        create: openaiCreateMock,
      },
    },
  },
}));

const { warnMock } = vi.hoisted(() => ({
  warnMock: vi.fn(),
}));

vi.mock('../../../shared/utils/logging.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../shared/utils/logging.js')>();
  return {
    ...original,
    createLogger: () => ({
      info: vi.fn(),
      warn: warnMock,
      error: vi.fn(),
      debug: vi.fn(),
    }),
  };
});

import { classifyIntent } from '../../../agents/runtime/SemanticIntentClassifier.js';

describe('classifyIntent error observability', () => {
  beforeEach(() => {
    openaiCreateMock.mockReset();
    warnMock.mockReset();
  });

  it('logs a warning when the API call throws', async () => {
    openaiCreateMock.mockRejectedValue(new Error('timeout'));

    const result = await classifyIntent({
      message: 'test message',
      recentContext: '',
      locale: 'pt-BR',
    });

    expect(result.primaryDomain).toBe('general');
    expect(result.confidence).toBe(0);
    expect(warnMock).toHaveBeenCalledWith(
      expect.stringContaining('classifyIntent'),
      expect.objectContaining({ error: expect.any(String) })
    );
  });

  it('logs a warning when the response cannot be parsed', async () => {
    openaiCreateMock.mockResolvedValue({
      choices: [{ message: { content: 'not json' } }],
    });

    const result = await classifyIntent({
      message: 'test message',
      recentContext: '',
      locale: 'pt-BR',
    });

    expect(result.primaryDomain).toBe('general');
    expect(warnMock).toHaveBeenCalled();
  });
});
```

### Step 2: Run test to verify it fails

Run: `npx vitest run src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts`
Expected: FAIL — `warnMock` is never called because there is no logging

### Step 3: Add logger and observability to SemanticIntentClassifier.ts

```typescript
// Add import at top of file:
import { createLogger } from '../../shared/utils/logging.js';

const logger = createLogger('SemanticIntentClassifier');
```

Hoist `buildSystemPrompt` — change the function to a pre-computed constant since locale is the only variable, and the set of locales is small:

```typescript
// Replace lines 54-73 (function buildSystemPrompt) with:
function buildSystemPrompt(locale: string): string {
  return SYSTEM_PROMPT_TEMPLATE.replace('{{locale}}', locale);
}

const SYSTEM_PROMPT_TEMPLATE = [
  'You classify user intent for Kai runtime routing.',
  'Locale: {{locale}}.',
  'Return JSON only.',
  'Set primaryDomain to kyte_feature, specialist, capability_query, or general.',
  'Use capability_query when the user is asking what Kai can do, what skills or features are available, what it is able to help with, or requesting a list of capabilities — regardless of phrasing or language.',
  'Examples of capability_query: "o que você pode fazer?", "quais são suas habilidades?", "você tem outras skills?", "me mostre o que você sabe fazer", "what can you help me with?", "qué puedes hacer?".',
  'Populate secondaryDomains with any additional advisory or kyte signals.',
  'Set specialistSkillId to a concrete advisor id when specialist intent is present (for example expertise_digital_advisor), else null.',
  'If the message contains both a Kyte product/store request and a separate advisory request, set relationship=mixed_goal.',
  'If both signals refer to the same underlying topic, set relationship=single_topic.',
  'Use relationship=unclear when intent is ambiguous.',
  'Use intentMode=discovery when the user is exploring solutions or looking for a tool fit.',
  'Use intentMode=action when the user wants to activate, configure, connect, or start doing something.',
  'Use intentMode=informational when the user wants explanation, pricing, or how-it-works guidance.',
  'Set kyteFeatureKey only when kyte_feature is present; otherwise set it to null.',
  'Set confidence conservatively between 0 and 1.',
].join('\n');
```

Add logging to the fallback/catch paths in `classifyIntent`:

```typescript
export async function classifyIntent(input: {
  message: string;
  recentContext: string;
  locale: string;
}): Promise<SemanticIntent> {
  try {
    const completion = await openai.chat.completions.create({
      // ... existing code unchanged ...
    });

    const raw = extractJsonContent(completion);
    if (!raw) {
      logger.warn('[classifyIntent] empty response from model', { locale: input.locale });
      return FALLBACK_INTENT;
    }

    const parsed = SemanticIntentSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      logger.warn('[classifyIntent] response failed schema validation', {
        locale: input.locale,
        error: parsed.error.message,
      });
      return FALLBACK_INTENT;
    }

    if (parsed.data.confidence < 0.5) {
      return FALLBACK_INTENT;
    }

    return parsed.data;
  } catch (err) {
    logger.warn('[classifyIntent] classification failed', {
      locale: input.locale,
      error: err instanceof Error ? err.message : String(err),
    });
    return FALLBACK_INTENT;
  }
}
```

### Step 4: Run test to verify it passes

Run: `npx vitest run src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts`
Expected: PASS

### Step 5: Add logging to suggestKyte.tool.ts

Same pattern. Add `createLogger` import and logger instance, then add `logger.warn` to the three fallback points:

```typescript
import { createLogger } from '../../shared/utils/logging.js';

const logger = createLogger('suggestKyte');

async function classifyJtbdCategoryId(latestMessage: string): Promise<JtbdCategoryId> {
  try {
    // ... existing OpenAI call ...

    const raw = extractJsonContent(completion);
    if (!raw) {
      logger.warn('[classifyJtbdCategoryId] empty response from model');
      return JTBD_PATTERNS[0].id;
    }

    const parsed = ClassifiedJTBDSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      logger.warn('[classifyJtbdCategoryId] response failed schema validation', {
        error: parsed.error.message,
      });
      return JTBD_PATTERNS[0].id;
    }

    return parsed.data.categoryId;
  } catch (err) {
    logger.warn('[classifyJtbdCategoryId] classification failed', {
      error: err instanceof Error ? err.message : String(err),
    });
    return JTBD_PATTERNS[0].id;
  }
}
```

### Step 6: Run full test suite

Run: `npx vitest run`
Expected: All tests PASS

### Step 7: Commit

```bash
git add src/agents/runtime/SemanticIntentClassifier.ts src/tools/shared/suggestKyte.tool.ts src/__tests__/agents/runtime/SemanticIntentClassifier.spec.ts
git commit -m "fix: add error observability to semantic classifier and suggestKyte (P0 silent-catch)"
```

---

## Execution order

Tasks are independent. Recommended order:

1. **Task 6** (error observability) — P0 prerequisite, must ship before Task 1 so classifier failures are visible
2. **Task 1** (recentContext) — highest UX impact, new capability
3. **Task 2** (dead renderer removal) — cleans up verified dead code
4. **Task 3** (precedence alignment) — doc-only, prerequisite for future design work
5. **Task 4** (architecture doc) — doc-only, depends on Task 2 decision
6. **Task 5** (regression test) — test-only, low risk

## Remaining code review items (NOT in scope for this plan)

These items from `CODE_REVIEW_REPORT.md` are valid but do not overlap with the routing authority path:

- **P0:** Batch `updateAfterFire()` calls in `HeartbeatOrchestrator.tick()`
- **P0:** Fix O(n²) context deduplication in `contextCleaner.ts`
- **P1:** Replace stringly-typed error detection in `KyteAccountConnectionService.ts`
- **P1:** Add memoization to `normalizeMatchingText()`
- **P1:** Fix `computeNextCronFireAt()` minute-by-minute iteration

These should be tracked as a separate plan.

## Out of scope

These items were proposed in the original design doc but are NOT supported by verified evidence:

- Helper-path consolidation (no reproduced user-facing divergence)
- Contract builder "purification" (they are already pure renderers)
- Broad directory cleanup (no UX effect)
- `AGENTS > SOUL` precedence change (contradicts production and product intent)
- Tests encoding hypothetical helper-path conflicts
