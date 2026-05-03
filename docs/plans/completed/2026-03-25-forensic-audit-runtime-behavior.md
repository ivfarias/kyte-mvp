# Forensic Audit: Kai Runtime Behavior Failures

**Date:** 2026-03-25
**Session analyzed:** `logs/dev-session-20260325-220605/`
**Scope:** Issues 1–5 from manual QA session

---

## 1. Executive Conclusion

**What is broken:** Five interconnected failures stem from two root architectural problems:

1. **The turn analysis layer is stateless and keyword-dependent.** Every user message is classified in isolation using substring matching against hardcoded trigger lists. The LLM has full conversation context, but the deterministic routing layer that decides *which tools, skills, and contracts the LLM receives* does not. This means the routing layer cannot understand pronoun references ("configura isso"), generic category terms ("marketing"), or any user phrasing not pre-enumerated in trigger lists.

2. **The post-signup flow is treated as terminal.** After `connect_kyte_account` succeeds, the system emits a deterministic hardcoded reply, clears the pending intent, and resets to baseline routing. There is no state transition that says "this user just signed up for feature X, keep guiding them." The next turn starts from scratch with only `core` bundle tools.

**Verdict:** The current approach is **not patchable by adding more patterns**. The system needs structural changes to:
- Give the routing layer access to conversational state (not just the current message)
- Treat signup as a state transition, not a terminus
- Make expertise skills discoverable without exact keyword matches
- Wire post-signup Kyte interaction capabilities into the runtime

**Primary failure category:** Architecture (stateless routing) + State handling (no post-connect continuation) + Skill discovery design (keyword-only gating).

---

## 2. Evidence Inventory

| # | Claim | Status | Evidence | Files Inspected |
|---|-------|--------|----------|-----------------|
| 1 | Turn analysis classifies each message in isolation using only current message text | **Verified** | `analyzeTurn()` takes `message` string, normalizes it, and runs all pattern matching against that single string. No conversation history is passed to the routing layer. | `src/agents/runtime/TurnAnalysis.ts` |
| 2 | Kyte feature detection is keyword/phrase substring matching with score thresholds | **Verified** | `resolveKyteFeatureIntent()` iterates `KYTE_FEATURE_TAXONOMY` entries, scores phrase matches (3pts) and keyword matches (1pt), requires MIN_TOP_SCORE=3, MIN_SCORE_GAP=2 | `src/agents/kyte/KyteFeatureIntentResolver.ts` |
| 3 | Expertise skills exist (finance, operations, retail, digital) but are triggered only by text triggers | **Verified** | 4 expertise skills defined with `textTriggers` arrays; no `when` conditions → resolved only when `countTriggerMatches() > 0` for the normalized current message | `src/agents/skills/builtin/specialists.ts` |
| 4 | Expertise skills are NOT represented in the CapabilityRenderer output | **Verified** | `renderCapabilityReport()` only renders tool friendly names from `exposedToolNames`, Kyte feature descriptions, and operator/research tool status. No specialist/expertise skill rendering exists. | `src/agents/runtime/CapabilityRenderer.ts` |
| 5 | The `kai_capability_listing` trigger list does not match "que skills voce tem disponiveis" | **Verified** | Triggers: `"liste suas skills"`, `"quais skills"`, `"o que voce pode fazer"`, etc. User's normalized message: `"obrigado. kai, voce pode me dizer que skills voce tem disponiveis?"` — none of these triggers are contained in that string. | `src/agents/skills/builtin/specialists.ts`, `logs/dev-session-20260325-220605/runtime-turns.json` turn 6 |
| 6 | Post-connect reply is deterministic and hardcoded, not LLM-generated | **Verified** | `buildKytePostConnectReply()` constructs a fixed string using POST_CONNECT_GUIDANCE lookup table. No LLM involvement. | `src/agents/PortfolioAgent.ts` L845-860 |
| 7 | Pending intent is cleared after post-connect reply | **Verified** | Line 629: `if (!exactLoginLinkReply && exactPostConnectReply && postConnectPendingUserIntent) { this.clearPendingUserIntent(...) }` | `src/agents/PortfolioAgent.ts` L629 |
| 8 | Replay mechanism only fires for `kyte_auth_continuation`, not for direct email connections | **Verified** | `shouldReplayPendingIntent()`: first guard is `if (!runtimeSelection.policyFlags.requiresAuthContinuation) return false`. This flag is only true when `primaryIntent === 'kyte_auth_continuation'` (user sends literal 'kyte_connected'). | `src/agents/PortfolioAgent.ts` L1337-1348 |
| 9 | `config.kyteAuth.accessUrl` and `downloadUrl` are empty in dev env | **Verified** | Test at L32: `expect(config.kyteAuth.accessUrl).toBe('')`; config reads from `KYTE_ACCESS_URL` env var which defaults to empty. Post-connect reply falls back to "Abra a Kyte e". | `src/shared/config/config.ts` L317-318, `src/shared/config/__tests__/config.kyteAuth.test.ts` L32 |
| 10 | The /kai endpoint exists and is wired, but is NOT available as a tool inside PortfolioAgent | **Verified** | `/kai` route calls `whatsAppRouter.processMessage()` which goes through the full agent pipeline externally. No `ask_kyte` or `query_kyte_data` tool exists in any tool bundle. | `src/presentation/web/controllers/KaiController.ts`, `src/tools/portfolio/constants.ts` |
| 11 | "pagamento online + pdv" message was classified as ambiguous intent because no action keyword was detected | **Verified** | Turn 2 log: `intentMode: "ambiguous"` because message "estou procurando um sistema de pagamento online, de preferencia que tenha pdv" matched the feature `online_payment` (score 4: phrase "pagamento online" 3pt + keyword "pagamento" 1pt) but the `classifyIntentMode()` found no action pattern ("procurando" is not in the ACTION_PATTERNS list) and no informational pattern either → default "ambiguous" | `src/agents/kyte/KyteFeatureIntentResolver.ts`, `logs/dev-session-20260325-220605/runtime-turns.json` turn 2 |
| 12 | `connect_kyte_account` CAN return login links but only for existing users needing re-auth | **Verified** | Return type: `{ action: 'send_login_link'; link: string }` for existing users, `{ connected: true }` for new users. For this session, new_user path was taken → no link. | `src/tools/shared/connectKyteAccount.tool.ts` |
| 13 | No `plan.md` file exists at workspace root | **Verified** | File search for `**/plan.md` returned no results | Workspace file search |

---

## 3. Issue-by-Issue Findings

### Issue 1 — Bad Kyte Suggestion Flow

**Observed behavior:** User said "Estou procurando um sistema de pagamento online, de preferencia que tenha pdv." Kai responded with a rigid A/B/C menu: "(A) conectar nova conta Kyte, (B) ver planos/upgrade, (C) ajuda com recurso Kyte que já usa?"

**Verified cause chain:**

1. `resolveKyteFeatureIntent()` scored `online_payment` at 4 (phrase "pagamento online" = 3pts + keyword "pagamento" = 1pt). This exceeded `MIN_TOP_SCORE=3`.
   - Evidence: `logs/dev-session-20260325-220605/runtime-turns.json` turn 2: `kyteFeatureGate.featureKey: "online_payment"`, `matchedTerms: ["pagamento online", "pagamento"]`, `confidence: 4`

2. `classifyIntentMode()` found no match in ACTION_PATTERNS (which includes "quero", "preciso", "ativar", "configurar" — but NOT "procurando") and no match in INFORMATIONAL_PATTERNS → returned `"ambiguous"`.
   - Evidence: `src/agents/kyte/KyteFeatureIntentResolver.ts` L33-50, the ACTION_PATTERNS list explicitly used in `classifyIntentMode`

3. `resolveKyteFeatureGate()` produced `{allowed: false, reason: "no_account", intentMode: "ambiguous"}`.

4. `resolveRuntimeSelection()` matched the builtin skill `kyte_feature_intent_clarify` via runtime conditions: `kyteGateAllowed: false`, `intentModes: ["ambiguous"]`.
   - Evidence: `src/agents/skills/builtin/kyte.ts` — skill definition with `when: { kyteGateAllowed: false, intentModes: ['ambiguous'] }`

5. This skill's rules instruct: "ask one clarifying question before taking any action" and "do not connect, upgrade, or replay the user intent until the intent becomes clear." Its compiled contract injects the A/B/C question format from `kyte-ambiguous-intent.mandate.md`.
   - Evidence: Turn 2 compiled contracts contain `KYTE_GATE_CONTRACT...intent_mode=ambiguous` followed by the "Kyte Ambiguous Intent Branch — Behavioral Mandate" which says: *"Offer 2–3 options the user can confirm or select from"*

**Why this fails the product requirement:**
The user is in a *product discovery context*. They said "estou procurando" (I'm looking for). This is not an ambiguous Kyte intent — it's a prospective customer exploring whether Kyte meets their needs. The correct response is a consultative suggestion: "Kyte has online payment + POS, here's why it fits you…"

The system cannot distinguish between:
- "I'm looking for a payment system" (product discovery — should suggest)
- "I want to activate online payment" (Kyte action — should connect)
- "How does online payment work?" (informational — should explain)

because the intent classification is based on hardcoded keyword lists, not on understanding the user's actual context. The word "procurando" (looking for) indicates exploration, but it's not in any pattern list.

**What is still unknown:** Whether the `suggest_kyte` tool (exposed in `core` bundle) would have produced a better result if the system had not been intercepted by the kyte gate machinery first. The kyte gate takes priority in the intent resolution chain.

---

### Issue 2 — Missing Login/Access/Download Link After Account Creation

**Observed behavior:** After the email was provided and `connect_kyte_account` succeeded, Kai said: "Sua conta na Kyte foi conectada. Abra a Kyte e conclua o cadastro inicial e siga para as configuracoes de pagamento online e PDV dentro do app." — no access URL, no download link, no login link.

**Verified cause:**

1. `connect_kyte_account` returned `{connected: true, connection_kind: "new_user", subscription: {...}}`. This is the new_user path — it does NOT return a login link.
   - Evidence: `logs/dev-session-20260325-220605/tools.json` — result is `{"connected":true,"connection_kind":"new_user","subscription":{...}}`

2. The login link path (`{action: 'send_login_link', link: '...'}`) is only triggered for existing users who need re-authentication.
   - Evidence: `src/tools/shared/connectKyteAccount.tool.ts` — ConnectKyteAccountResult type definition

3. `buildKytePostConnectReply()` reads `config.kyteAuth.accessUrl` and `config.kyteAuth.downloadUrl`. Both are empty strings in dev environment.
   - Evidence: `src/shared/config/config.ts` L317-318 — reads from `KYTE_ACCESS_URL` / `KYTE_DOWNLOAD_URL` env vars; `src/shared/config/__tests__/config.kyteAuth.test.ts` L32 confirms default is `''`

4. When `accessUrl` is empty, the reply falls back to "Abra a Kyte e..." (generic, no link).
   - Evidence: `src/agents/PortfolioAgent.ts` L850: `const accessInstruction = accessTarget ? \`Abra ${accessTarget} e \` : 'Abra a Kyte e ';`

**The handoff break is at three levels:**
- **Tool level:** `connect_kyte_account` does not return access/download URLs for new users (it could, but doesn't).
- **Config level:** `KYTE_ACCESS_URL` and `KYTE_DOWNLOAD_URL` are not set in dev.
- **Design level:** Even when URLs are configured, the post-connect reply is a deterministic string composed from a lookup table. It cannot dynamically generate a login link for a newly created account because the tool output doesn't include one.

---

### Issue 3 — No Continuation Into Feature Setup After Signup

**Observed behavior:** After account creation (with PDV + online payment as the original intent), the flow stopped at "Abra a Kyte e conclua o cadastro..." The next turn ("Você pode me ajudar/ensinar como configura isso?") was classified as `primaryIntent: "general"`, `activeBundles: ["core"]` — all Kyte tools were stripped.

**Verified cause chain:**

1. **Replay mechanism didn't fire.** `shouldReplayPendingIntent()` requires `policyFlags.requiresAuthContinuation === true`. This is only set when `analysis.primaryIntent === 'kyte_auth_continuation'`, which requires the user to send the literal string `'kyte_connected'`. The email-based direct connection flow does NOT trigger auth continuation.
   - Evidence: `src/agents/PortfolioAgent.ts` L1337-1340, `src/agents/runtime/RuntimeSelection.ts` L231

2. **Pending intent was cleared.** After the deterministic post-connect reply was generated, PortfolioAgent cleared the cached pending intent at line 629: `if (!exactLoginLinkReply && exactPostConnectReply && postConnectPendingUserIntent) { this.clearPendingUserIntent(...) }`

3. **Next turn's routing was blind to context.** Turn 5 message "Você pode me ajudar/ensinar como configura isso?" normalized to "voce pode me ajudar/ensinar como configura isso?" — the analyzer ran:
   - `resolveKyteFeatureIntent()`: No feature taxonomy match (no domain keywords)
   - Feature gate: null
   - No builtin text trigger matches
   - No specialist skill matches
   - Result: `primaryIntent: "general"`, `activeBundles: ["core"]`
   - Evidence: `logs/dev-session-20260325-220605/runtime-turns.json` turn 5

4. **The routing layer is stateless.** `analyzeTurn()` takes only the current message string. It has no access to conversation history, no knowledge that the user just connected a Kyte account, and no concept of "ongoing flow."
   - Evidence: `src/agents/runtime/TurnAnalysis.ts` — `analyzeTurn()` signature takes `message: string`, no history parameter

5. **Despite stripped tools, the LLM gave a reasonable answer.** The LLM, which DOES have conversation history in its context window, correctly understood the context and provided step-by-step PDV/payment setup instructions. But it did so using only its training knowledge — without `search_kyte_docs` or any Kyte-specific tools, because those were removed by the routing layer.

**Why the current behavior fails:**
The architecture creates a paradox: the component that understands context (LLM) has no routing control, while the component that controls routing (TurnAnalysis) has no context. After signup, the user needs guided feature setup — but the routing layer treats the conversation as starting from zero.

---

### Issue 4 — Expertise Skills Invisible / Wrong Skills Exposed

**Observed behavior:** User asked "Kai, você pode me dizer que skills você tem disponíveis?" and Kai listed only Kyte-centric capabilities. User followed up with "Você não tem skills de marketing, finanças, etc?" and Kai said "No momento minhas habilidades expostas aqui são as que listei."

**Verified cause — two cascading failures:**

**Failure A: Capability listing skill was not triggered.**

The `kai_capability_listing` skill has these textTriggers:
```
'liste suas skills', 'quais skills', 'suas capacidades', 'o que voce pode fazer',
'o que kai pode fazer', 'suas funcionalidades', 'list your skills', 'what can you do', ...
```

The normalized user message was: `"obrigado. kai, voce pode me dizer que skills voce tem disponiveis?"`

None of the triggers are substrings of this message:
- `"quais skills"` → user said `"que skills"` not `"quais skills"`
- `"o que voce pode fazer"` → not present
- `"suas capacidades"` → not present
- `"liste suas skills"` → not present

Result: `capabilityListRequest: false`, `deterministicRenderer: "none"`. The deterministic capability renderer was never invoked.
- Evidence: `logs/dev-session-20260325-220605/runtime-turns.json` turn 6: `capabilityListRequest: false`, `builtinTextCandidateIds: []`

**Failure B: Expertise skills were not triggered by "marketing, finanças" either.**

Turn 7 normalized message: `"voce nao tem skills de marketing, financas, etc?"`

- `expertise_digital_advisor` requires triggers like `"marketing digital"`, `"vender pelo whatsapp"`, `"instagram"`. The word `"marketing"` alone does NOT appear as a keyword.
- `expertise_finance_advisor` requires triggers like `"fluxo de caixa"`, `"despesas"`, `"lucro"`, `"orcamento"`. The word `"financas"` does NOT appear in any trigger.
- Evidence: `src/agents/skills/builtin/specialists.ts` — full trigger lists for all 4 expertise skills

Result: `builtinTextCandidateIds: []`, `specialistSkillCandidateIds: []`.

**Failure C: CapabilityRenderer has no expertise skill section.**

Even if the capability listing HAD triggered, `renderCapabilityReport()` would not have mentioned expertise skills. It renders three buckets:
1. Bucket 1: Exposed tool friendly names (from `TOOL_FRIENDLY_NAMES`)
2. Bucket 2: Blocked Kyte features (from `KYTE_FEATURE_DESCRIPTIONS`)
3. Bucket 3: Operator-only and unavailable features

There is no bucket or logic for "expertise areas" or "specialist skills". Expertise skills are completely absent from the capability report design.
- Evidence: `src/agents/runtime/CapabilityRenderer.ts` — complete renderer, no mention of expertise/specialist skills

**Architectural flaw:** Expertise skills exist in the registry but are invisible to the user by design. The only way to activate them is to use exact domain keywords in a message. A user who asks "do you know about marketing?" gets nothing. A user who says "marketing digital" gets the digital advisor. This is a brittle discovery mechanism that makes the system appear less capable than it actually is.

---

### Issue 5 — No Visible Ability to Interact with Kyte After Account Creation

**Observed behavior:** After account creation, the user cannot ask Kyte data questions ("how many orders do I have?") through Kai.

**Verified findings from `docs/architecture/new-endpoints.md`:**

The `/kai` endpoint exists and is fully wired:
- `POST /kai` accepts `{phone, question}`, resolves the phone to a Kyte account, and routes to either a "Data Agent" (for found users: sales, inventory, customers, finances) or "Growth Agent" (for onboarding).
- Implementation at `src/presentation/web/controllers/KaiController.ts` L107-141: calls `this.whatsAppRouter.processMessage()` with the resolved user context.
- Response format: `{response, agent, found}`

**The disconnect:** This endpoint is an HTTP API for external consumers (WhatsApp integration, app). It is NOT exposed as a tool inside the PortfolioAgent runtime. There is no `query_kyte_data`, `ask_kyte`, or equivalent tool in any tool bundle.

- Evidence: `src/tools/portfolio/constants.ts` — `PORTFOLIO_TOOL_NAMES_BY_BUNDLE` lists all 5 bundles. None contains a Kyte data query tool. The `kyte` bundle has: `connect_kyte_account`, `search_kyte_docs`, `get_kyte_price`, `get_kyte_upgrade_link`.

**This means:** After signup, Kai can help the user *connect* to Kyte, *search Kyte documentation*, and *generate upgrade links*, but cannot *read the user's actual store data* (products, orders, sales). The documented capability ("Quantos produtos tenho?" → "Sua loja possui 1 produto ativo") exists at the API level but is not available through the conversational agent's toolset.

---

## 4. Architectural Diagnosis

### Is the system over-reliant on keyword/pattern enumeration?

**Yes. Verified.**

The entire routing layer — which determines what tools, skills, and behavioral contracts the LLM receives — is driven by substring matching against hardcoded lists:

| Component | Matching Mechanism | Evidence |
|-----------|-------------------|----------|
| Feature gate detection | Phrase (3pt) + keyword (1pt) substring matching against `KYTE_FEATURE_TAXONOMY` | `src/agents/kyte/KyteFeatureIntentResolver.ts` |
| Intent mode classification | Hardcoded ACTION_PATTERNS and INFORMATIONAL_PATTERNS substring check | `src/agents/kyte/KyteFeatureIntentResolver.ts` L33-50 |
| Builtin skill triggering | `countTriggerMatches()` — checks if trigger substrings are contained in normalized message | `src/agents/runtime/TurnAnalysis.ts` L14-20 |
| Capability listing detection | Same trigger matching against 15 hardcoded phrases | `src/agents/skills/builtin/specialists.ts` |
| Kyte flow continuation | Regex pattern matching for emails and short confirmations | `src/tools/portfolio/runtimeBundles.ts` L14-30 |
| Research request detection | Regex with explicit keywords (`google`, `pesquise`, `web search`) | `src/tools/portfolio/runtimeBundles.ts` L20-22 |

### Is that acceptable here?

**No.** This system is an LLM-first conversational agent for small business owners who speak casually, use pronoun references, and don't know the system's internal vocabulary. The routing layer's keyword dependence creates a gap between what the LLM can understand and what the routing layer allows it to do. Every message that uses unexpected phrasing falls through to `general` intent with stripped capabilities.

### What architectural principle should replace it?

**Principle: Route by semantic intent classification, not substring enumeration.**

The LLM should help classify the turn's intent. This can be done via:
1. A lightweight LLM classification step (already have context) that outputs structured intent data
2. OR a two-pass approach: fast deterministic check first (for high-confidence exact matches), then LLM-assisted classification for ambiguous cases
3. OR pushing all routing decisions into the LLM prompt itself by always exposing the full tool surface and letting the LLM decide what to use (simpler but less controlled)

### What should be decided by LLM reasoning vs deterministic routing vs tool policy?

| Decision | Current | Should Be |
|----------|---------|-----------|
| Which Kyte feature the user wants | Deterministic keyword scoring | LLM classification (user phrasing is too varied) |
| Whether user has account access | Deterministic (profile check) | **Keep deterministic** — factual, binary |
| Which tools to expose | Deterministic bundle selection | Expose wider tool surface, let LLM + policy decide usage |
| Post-connect next step | Deterministic hardcoded reply | LLM-guided with context (knows the original intent) |
| Whether user is asking about skills | Keyword trigger matching | LLM classification or much broader trigger set |
| When to escalate/hand off | Not implemented | Deterministic policy |

---

## 5. Permanent Fixes

### Fix 1: Replace stateless turn analysis with context-aware intent classification

**Exact change:** Add a lightweight structured LLM extraction before `analyzeTurn()` (or as a fallback when `analyzeTurn()` returns `general`) that classifies:
- Does this turn reference a prior Kyte feature flow?
- Is the user asking about capabilities?
- What domain expertise is relevant?

**Where:** New module in `src/agents/runtime/` (e.g., `SemanticIntentClassifier.ts`) called from `PortfolioAgent.preparePortfolioSession()` when deterministic analysis returns `general` but conversation history suggests otherwise.

**Type:** Architecture + Orchestration.

**Why root cause:** The routing layer's blindness to conversation context is the root cause of Issues 1, 3, and 4. Fixing the keyword lists would help marginally but cannot solve the pronoun reference problem ("configura isso") or the infinite phrasing variation problem.

### Fix 2: Implement post-connect continuation state

**Exact change:** After `connect_kyte_account` succeeds:
1. Do NOT clear `pendingUserIntent` immediately
2. Set a `postConnectState` flag in the session/cache (e.g., `{feature: 'online_payment', phase: 'setup_guidance'}`)
3. On the NEXT turn, if `postConnectState` exists, automatically activate the `kyte` tool bundle and inject a `POST_CONNECT_CONTINUATION` contract that tells the LLM to guide the user through feature setup
4. Clear the state after the user signals they're done or after N turns

**Where:** `src/agents/PortfolioAgent.ts` L629 (where pending intent is cleared), `src/agents/runtime/TurnAnalysis.ts` (to read postConnectState), `src/agents/runtime/RuntimeSelection.ts` (to consider postConnectState for bundle resolution).

**Type:** State handling + Orchestration.

**Why root cause:** The pending intent clear at L629 and the absence of any post-connect state tracking is the direct cause of Issue 3. The replay mechanism exists but only fires for the `kyte_connected` callback path, not for direct email connections.

### Fix 3: Expand capability listing triggers AND add expertise skills to capability report

**Exact change (two parts):**

**Part A:** Add broader triggers to `kai_capability_listing`:
```
'que skills', 'skills disponiveis', 'suas habilidades', 'que habilidades',
'what skills', 'available skills', 'que puedes', 'habilidades disponiveis'
```

**Part B:** Add a new bucket to `CapabilityRenderer.renderCapabilityReport()` that lists expertise domains:
```
**Posso te orientar sobre:**
• Marketing digital e vendas pelo WhatsApp
• Finanças e controle de caixa
• Operações e gestão de estoque
• Fidelização e retenção de clientes
```

This should render from the actual builtin skill registry (filter `expertise_*` skills), not from a hardcoded list.

**Where:** `src/agents/skills/builtin/specialists.ts` (triggers), `src/agents/runtime/CapabilityRenderer.ts` (renderer).

**Type:** Skill registry + Prompt design.

**Why root cause:** Issue 4 has two causes: (a) listing never triggered (trigger gap), and (b) even if it had triggered, expertise skills are absent from the report (renderer gap). Both must be fixed.

### Fix 4: Configure access/download URLs and include them in connect_kyte_account result

**Exact change:**
1. Set `KYTE_ACCESS_URL` and `KYTE_DOWNLOAD_URL` environment variables in all environments
2. Modify `connect_kyte_account` tool to include `accessUrl` and `downloadUrl` in its return payload for `connected: true` results, so the information is available to the LLM even when the deterministic post-connect path is bypassed

**Where:** Environment configuration, `src/tools/shared/connectKyteAccount.tool.ts`.

**Type:** Config + Tool-level.

**Why root cause:** Issue 2 occurs because the URLs are empty in dev and the tool result doesn't carry them. Fix addresses both levels.

### Fix 5: Wire Kyte data query capability into PortfolioAgent

**Exact change:** Create a new tool (e.g., `query_kyte_store`) in the `kyte` bundle that internally calls the same logic as the `/kai` endpoint — resolving the user's Kyte account and forwarding a natural language question to the Kyte data/growth agent. This tool should be available when the user has a connected Kyte account.

**Where:** New tool in `src/tools/kyte/`, add to `kyte` bundle in `src/tools/portfolio/constants.ts`.

**Type:** API integration + Tooling.

**Why root cause:** Issue 5 exists because documented `/kai` endpoint capability has no corresponding tool in the conversational agent. The capability exists at the API boundary but is not reachable from within the agent runtime.

### Fix 6: Add "procurando" / "buscando" to ACTION_PATTERNS (or reclassify as a discovery intent)

**Exact change:** Either:
- Add "procurando", "buscando", "looking for" to ACTION_PATTERNS in `KyteFeatureIntentResolver.ts`
- OR (better) create a new intent mode `discovery` that triggers `suggest_kyte` instead of the ambiguous clarification skill

**Where:** `src/agents/kyte/KyteFeatureIntentResolver.ts` L33-42.

**Type:** Routing logic.

**Why root cause:** Issue 1's immediate cause is that "procurando" is not recognized as an action signal, causing the flow to fall into the `ambiguous` branch and trigger the rigid A/B/C menu. This is a short-term fix; Fix 1 (semantic classification) is the permanent solution.

---

## 6. Proof That the Fix Is Complete — Acceptance Tests

### Test 1: Product discovery produces consultative suggestion
```
Input: "Estou procurando um sistema de pagamento online com pdv"
Expected: Response suggests Kyte with specific benefits mapped to the user's need.
           Must NOT contain A/B/C menu options.
           Must be conversational, not rigid.
Verify: turnAnalysis.primaryIntent should be 'kyte' with intentMode 'action' or a new 'discovery' mode.
         Response should either use suggest_kyte tool or be a direct consultative recommendation.
```

### Test 2: Post-connect reply includes access URL
```
Precondition: KYTE_ACCESS_URL='https://app.kyte.com/acessar', KYTE_DOWNLOAD_URL='https://onelink.kyte.com/download'
Input: provide email → connect_kyte_account returns {connected: true, connection_kind: 'new_user'}
Expected: Response contains the access URL string.
           Response contains the download URL string.
Verify: output includes 'https://app.kyte.com/acessar'
         output includes 'https://onelink.kyte.com/download'
```

### Test 3: Post-signup flow continues into feature guidance
```
Precondition: User connected account with pending intent "pagamento online + pdv"
Input: "Você pode me ajudar a configurar isso?"
Expected: kyte bundle is active (includes search_kyte_docs, get_kyte_price).
           LLM receives context about the pending feature (online payment + PDV).
           Response provides specific setup guidance, not a generic "unsupported action" message.
Verify: runtimeSelection.activeBundles includes 'kyte'
         resolvedSkills includes at least one kyte-related skill OR postConnectState is injected
```

### Test 4: Capability listing triggers on varied phrasings and includes expertise skills
```
Input: "Kai, que skills você tem disponíveis?"
Expected: deterministicRenderer === 'capability_report'
           Output includes expertise domains (marketing, finanças, operações, fidelização)
           Output includes Kyte tools
Verify: capabilityListRequest === true
         output contains 'marketing' or 'Marketing digital'
         output contains 'finanças' or 'Finanças'
```

### Test 5: Expertise skills activate on generic domain terms
```
Input: "Me ajuda com marketing?"
Expected: specialistSkillCandidateIds includes 'expertise_digital_advisor'
           OR semantic classifier routes to specialist intent
Verify: Response contains practical digital marketing guidance
         Response does NOT say "this action is not available"
```

### Test 6: Post-signup Kyte data query works
```
Precondition: User has connected Kyte account with active subscription
Input: "Quantos produtos eu tenho na loja?"
Expected: System calls query_kyte_store (or equivalent) tool
           Response contains actual store data
Verify: toolCalls includes a Kyte data query tool
         response contains a product count or relevant store information
```

---

## 7. Anything That Could Not Be Verified

1. **`plan.md` file:** The reference `#file:plan.md` does not correspond to any file in the workspace. No `plan.md` exists. All files under `docs/plans/` were inspected as the closest alternatives.

2. **Production environment variables:** `KYTE_ACCESS_URL` and `KYTE_DOWNLOAD_URL` default to empty in code. Whether they are actually set in staging/production environments cannot be verified from local code alone.

3. **WhatsAppRouter.processMessage() behavior for /kai endpoint:** The `/kai` controller calls `this.whatsAppRouter.processMessage()` but the full router implementation was not traced to confirm whether it uses PortfolioAgent or a separate agent pipeline. The doc says it routes to "kyte-unified-agent" or "kyte-growth-agent" which are different agent identifiers from `portfolio_sales_agent`.

4. **Whether the connect_kyte_account tool's new_user path COULD return an access URL from the auth API response:** The Kyte Auth API response structure is not fully visible from the local code. Whether the auth API returns a login/access URL for new accounts is not verifiable from the codebase alone.

5. **Whether existing tests cover any of these failure scenarios:** Test files for PortfolioAgent, ContractCompiler, and postConnect.contract exist, but were not exhaustively read to verify coverage of the "product discovery" path, "post-connect continuation" path, or "expertise skill visibility" path.
