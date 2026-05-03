## 1. Executive Verdict

### What the plan gets right:
	•	Constraint 6 (MEMORY mixes facts and directives) — verified true
	•	Constraint 7 (shell prompt duplicates memory/heartbeat policy) — verified true
	•	Constraint 8 (TOOLS missing dataDomain/businessScope) — verified true
	•	Constraint 9 (unsupportedAction is inert) — verified true
	•	Constraint 4 (KYTE_GATE and POST_CONNECT are already conditional) — verified true
	•	Constraint 3 (METHOD is already facts-only) — verified true
	•	Constraint 2 (AGENTS/SOUL always-on) — verified true
	•	Skill catalog rows missing activation_conditions and trigger_semantics — verified true
	•	resolvedSkills are already priority-sorted, so [0] is highest-priority builtin first — verified true

### What the plan gets wrong or overstates:
	•	PROFILE is described as a “raw JSON-like profile blob.” False. buildProfileLiteral serializes exactly 4 fields: aid, uid, wid, active. The _id test assertion
not.toContain(’”_id”:’) would already pass without any code change.
	•	AGENTS is described as needing reasoning_discipline=, prioritization=, escalation=, output_structure=. These behaviors already exist — in the shell prompt
(<global_operating_rules>, <general_turn_behavior>). The plan is proposing a migration, not filling an absence, but it frames it as filling an absence.
	•	SkillCatalogRow.activation_conditions and trigger_semantics have no backing fields in ResolvedSkill. They exist in BuiltinSkillDefinition.when and textTriggers,
which are not propagated through to ResolvedSkill. This is a type system gap the plan does not identify.
	•	The plan treats buildActiveSkillDirectives(resolvedSkills[0]) as loading mandate prose for the active skill. But buildSkillsContract currently has explicit
passing tests asserting that mandateFile does NOT inject . Adding an ACTIVE_SKILL_DIRECTIVES section reintroduces what was deliberately removed. The
plan justifies the removal but doesn’t acknowledge the prior deliberate decision.

### What the plan omits:
	•	The Langfuse live prompt path. portfolioInstructions() warns when <memory_rules> and <heartbeat_rules> are absent. After Task 3 removes them from the shell,
this guard becomes a false alarm or must also be removed. The plan never mentions this.
	•	Existing fallbackBody.xml.spec.ts test explicitly asserts toContain(’<memory_rules>’) and toContain(’<heartbeat_rules>’). Task 3 requires these tests to flip to
not.toContain. This is not called out as a conflict.
	•	The unsupported-action.mandate.md file contains a full behavioral mandate but is orphaned — buildUnsupportedActionContract() returns ‘’ and does not reference
the file. Deleting the compiler pathway (Task 7) leaves this file as dead content. Plan does not address it.
	•	Task 8’s ownership test proposes asserting an ownership object with known labels. No such object currently exists. The plan gives no construction path for it.
	•	Task 3’s proposed AGENTS enrichment hardcodes reasoning_discipline=, prioritization=, etc. as literal strings inside the builder. This is architecturally
inconsistent with the current pattern where mandate prose lives in .mandate.md files, not in builders. The plan never justifies this divergence.

Is it safe to use as the basis for implementation?

Not in full, as written. Tasks 4, 7, and the catalog-enrichment part of Task 6 are safe. Tasks 2, 3, 5 carry unresolved conflicts with existing tests and the Langfuse path. Task 6’s active-skill overlay work is safe if explicitly scoped to a new section. Task 8’s ownership map needs construction path defined before implementation.

⸻

2. Claim-by-Claim Audit

Claim: MEMORY mixes facts and full behavioral directives
	•	Status: Verified
	•	Evidence: memory.contract.ts:16–25 outputs , input.facts, , , MEMORY_MANDATE, . memory.mandate.md contains Read Policy, Write Policy, Onboarding Policy prose.

Claim: Shell prompt embeds overlapping memory and heartbeat policy
	•	Status: Verified
	•	Evidence: portfolio.ts:149,151 interpolates ${MEMORY_RULES_BLOCK} and ${HEARTBEAT_RULES_BLOCK}. These are behavioral directives sourced from utils.ts:60–75. memory.mandate.md covers the same ground (read/write/onboarding policy). Duplication is real.

Claim: TOOLS is too thin — only emits tool, purpose, when, criticalConstraint
	•	Status: Verified
	•	Evidence: tools.contract.ts:22–31, toolRegistry.ts:44–47. CompactToolDescriptor has only purpose, when, criticalConstraint. No dataDomain, businessScope, hardLimits. Confirmed against smart-assistant-tools.md which documents query_kyte_store domain coverage across sales, customers, inventory, financials, coupons, team.

Claim: unsupportedAction.contract.ts is an inert shim returning ‘’
	•	Status: Verified
	•	Evidence: unsupportedAction.contract.ts:8–10. Returns ‘’. Note: unsupported-action.mandate.md still contains a full mandate but is not referenced by any contract builder. The mandate file is orphaned.

Claim: PROFILE contains raw JSON-like profile blobs
	•	Status: False/Misleading
	•	Evidence: PortfolioContractLiterals.ts:77–84. buildProfileLiteral returns JSON.stringify({aid, uid, wid, active}) — exactly 4 fields. The plan’s proposed test expect(contract).not.toContain(’”_id”:’) would already pass without changes. The richer merchant data lives in MEMORY (via buildMemoryLiteral) which is structured but does not contain _id either.

Claim: AGENTS and SOUL lack structured behavioral fields like reasoning_discipline=, prioritization=, escalation=
	•	Status: Partially Verified / Misleading
	•	Evidence: agents.mandate.md (5 lines) and soul.mandate.md (3 lines) are both thin. The proposed fields do not appear in either mandate or builder. However, these behaviors are not absent from the system — they exist in portfolio.ts shell prompt as <global_operating_rules> and <general_turn_behavior>. The plan is proposing a migration of ownership, not filling a gap. The framing implies the behaviors don’t exist at all; they do.

Claim: SKILLS catalog is “too thin” — missing activation_conditions and trigger_semantics
	•	Status: Verified (with type system gap)
	•	Evidence: buildSkillBlock() at skills.contract.ts:54–67 emits skill_id, allowed_tools, optional behavior fields, skill_rule — no activation_conditions or
trigger_semantics. These concepts exist in BuiltinSkillDefinition.when: BuiltinSkillConditions and textTriggers, but ResolvedSkill (the actual input type to buildSkillsContract) does NOT include them (skills/types.ts:75–83). ResolvedBuiltinSkill does, as a type alias that extends BuiltinSkillDefinition. The plan does not call out that buildSkillsContract would need to type-narrow to ResolvedBuiltinSkill or the ResolvedSkill type must be extended.

Claim: KYTE_GATE and POST_CONNECT are already conditional overlays
	•	Status: Verified
	•	Evidence: kyteGate.contract.ts:46 returns ‘’ when input.gate is null. postConnect.contract.ts:31–53 returns ‘’ when input.context is null.

Claim: METHOD is facts-only
	•	Status: Verified
	•	Evidence: method.contract.ts:54–66. Outputs only  with key-value lines. No mandate or directive block.

Claim: AGENTS/SOUL are always-on
	•	Status: Verified
	•	Evidence: ContractCompiler.ts:64–99. AGENTS and SOUL are not inside any conditional guard in compileSections(). Always emitted.

Claim: There is no second-pass prompt refresh
	•	Status: Verified
	•	Evidence: PortfolioAgent.ts:1213. One compiler.compile() call. No re-compilation on selected skill.

Claim: resolvedSkills[0] is the highest-priority active skill
	•	Status: Verified
	•	Evidence: RuntimeSelection.ts:221–229. Skills sorted: builtin before user, then by priority descending. [0] is always the dominant skill. Cap at
MAX_RESOLVED_SKILLS = 3. This makes [0] a reasonable but implicit design choice. The plan does not state what “active” means when 2–3 skills are resolved simultaneously.

⸻

3. Architecture Statement

Confirmed strengths:
	•	The plan correctly identifies the shell prompt as the over-weighted behavioral authority relative to the contract layer
	•	The conditional overlay pattern for KYTE_GATE and POST_CONNECT is already proven and reusable
	•	The compact-facts-only discipline in SKILLS (no inline directives) is working and tested
	•	METHOD’s facts-only output is clean and should remain untouched
	•	Priority-sorted resolvedSkills[0] gives a stable single-skill selection without requiring new logic

Confirmed weaknesses:
	•	MEMORY’s  block creates duplication with the shell prompt’s <memory_rules>; this is a real problem that causes the same behavioral instruction to appear in two places per turn
	•	TOOLS missing dataDomain/businessScope/hardLimits means the model has no structured grounding for tool scope limits from the contract
	•	SKILLS missing activation_conditions and trigger_semantics means the catalog has no signal about when/why a skill activates

Unproven criticisms:
	•	That moving reasoning_discipline= etc. into AGENTS will improve model behavior over the current shell prompt placement. This is an architectural preference, not an evidence-based claim.
	•	That creating a USER section separate from PROFILE is necessary. The current PROFILE is already minimal (4 fields). The richer merchant data is already in MEMORY. The argument that PROFILE is a “blob” is false.

Invalid comparisons:
	•	The plan implicitly compares the current architecture to a “cleaner” target and uses framing like “too thin” without grounding the thinness in observed model behavior failures. The thinness of AGENTS/SOUL mandates is real, but whether it causes measurable problems is unverified.

⸻

4. Root-Cause Analysis

Root cause of memory policy duplication: MEMORY_RULES_BLOCK was added to utils.ts and imported into portfolio.ts directly. When buildMemoryContract was later introduced with a mandate file, the MEMORY_RULES_BLOCK in the shell was not removed. Both now exist per turn. The root cause is lack of a single-owner rule enforced by tests at the time.

Root cause of TOOLS thinness: CompactToolDescriptor was designed for brevity; domain metadata (dataDomain, businessScope) was never added to the registry. The smart-assistant-tools.md file documenting this was created separately as a reference doc, not wired into the contract.

Root cause of SKILLS missing activation_conditions/trigger_semantics: ResolvedSkill strips the when: BuiltinSkillConditions and textTriggers fields from BuiltinSkillDefinition after resolution. The compact catalog only has what’s in ResolvedSkill. These fields were never promoted.

Root cause of unsupportedAction being inert: The behavioral mandate was migrated to agents.mandate.md, the file was updated to return ‘’, but the compiler input type, the PortfolioAgent call site, and the mandate file itself were not cleaned up.

Root cause of shell prompt over-weight: Shell prompt was the original single behavioral authority. Contracts were layered on top incrementally, but the shell prompt was never pruned. No tests enforce what the shell prompt MAY NOT contain.

⸻

5. Recommendation Review

Task 1: Lock correct contract model in failing tests
	•	Supported: Partially
	•	Why: Writing tests before implementation is sound. The specific assertions are mostly correct.
	•	Risk: Test expect(contract).not.toContain(’<memory_rules>’) conflicts with the existing passing test in fallbackBody.xml.spec.ts:35 which asserts
toContain(’<memory_rules>’). The plan does not acknowledge this conflict. Implementing Task 1 as written will produce two contradictory tests.
	•	Better alternative: Before Task 1, explicitly identify and update all tests that must flip from toContain to not.toContain. Document the expected final test surface.

Task 2: Add USER section and ACTIVE_SKILL_DIRECTIVES
	•	Supported: Partially
	•	Why: ACTIVE_SKILL_DIRECTIVES is a sound new section. The USER section rationale is weak — PROFILE is already minimal, not a blob.
	•	Risk: Existing ContractCompiler.spec.ts:269 asserts toContain(’’). If USER replaces PROFILE, this test breaks. The plan acknowledges “PROFILE is no longer raw authority” but doesn’t flag this as a breaking test.
	•	Better alternative: Add USER without removing PROFILE, or clearly audit all PROFILE assertions before changing the section name.

Task 3: Re-author AGENTS/SOUL and remove shell prompt duplicates
	•	Supported: Conditionally
	•	Why: The duplication is real. The migration direction is correct.
	•	Risk 1: portfolioInstructions() has runtime guards at portfolio.ts:184,188 that console.warn if <memory_rules> or <heartbeat_rules> are absent. These must be updated or removed together with the shell prompt changes. They are not mentioned in the plan.
	•	Risk 2: Langfuse prompt in production may contain <memory_rules> and <heartbeat_rules>. If the local shell fallback removes them but the Langfuse prompt still has them (as the live path), the duplication isn’t eliminated for production.
	•	Risk 3: The plan hardcodes tone=warm_direct_practical, values=truthfulness,clarity,merchant_respect, etc. as literal strings in the contract builder. This diverges from the established pattern where mandate prose lives in .mandate.md files. The existing soul.mandate.md already has tone=warm, direct, practical. After the change there will be two tone= definitions.
	•	Better alternative: Move new behavioral lines into mandate files, not into the builder itself.

Task 4: Enrich TOOLS with ecosystem fields
	•	Supported: Yes
	•	Why: The gap is verified. The change is additive and non-breaking. No existing tests assert the absence of data_domain=.
	•	Risk: Low. Registry additions are additive.
	•	Better alternative: None needed. This is safe to implement as described.

Task 5: Replace raw PROFILE with structured USER and bounded MEMORY
	•	Supported: Weakly
	•	Why: PROFILE is not a raw blob — it’s 4 fields. The _id assertion already passes. This task’s primary premise is incorrect.
	•	Risk: The task modifies ContextAssembler.ts but the relevant profile logic lives in PortfolioContractLiterals.ts. The plan points at the wrong file.
	•	Better alternative: The actual change needed is in buildMemoryLiteral if MEMORY’s JSON payload is the concern. But before changing, verify which actual merchant data fields are causing behavioral problems.

Task 6: Rebuild SKILLS with catalog and activated-skill overlay
	•	Supported: Partially
	•	Why: Adding catalog metadata is sound. The ACTIVE_SKILL_DIRECTIVES section as a separate section from SKILLS is architecturally clean.
	•	Risk 1: activation_conditions and trigger_semantics don’t exist on ResolvedSkill. They exist on BuiltinSkillDefinition.when and textTriggers. The plan’s formatActivationConditions(skill) and formatTriggerSemantics(skill) helpers cannot be implemented without either extending ResolvedSkill or narrowing to ResolvedBuiltinSkill inside the contract builder. The plan does not address this type system gap.
	•	Risk 2: Adding ACTIVE_SKILL_DIRECTIVES reintroduces per-skill mandate loading that was deliberately removed (see skills.contract.spec.ts:137–170 — multiple tests assert mandateFile does NOT inject ). The plan acknowledges this is a separate section, which is coherent. But the prior deliberate removal
decision should be explicitly re-examined.
	•	Better alternative: The catalog enrichment (name, description) is safe. activation_conditions/trigger_semantics require type system changes first — those should be scoped separately.

Task 7: Keep overlays conditional, delete unsupported-action pathway
	•	Supported: Yes
	•	Why: The pathway is already dead. The cleanup is safe.
	•	Risk: unsupported-action.mandate.md is an orphaned file with real content. It will remain as misleading dead content if not also deleted or documented. The plan should include deleting it.
	•	Better alternative: Add deletion of unsupported-action.mandate.md to this task.

Task 8: Update ownership tests and docs
	•	Supported: No, as specified
	•	Why: The ownership object with labels like agents: ‘operational_discipline’ doesn’t exist in the codebase. There is no construction path described. This test would assert a runtime object that must be invented.
	•	Better alternative: Replace the ownership object assertion with specific contract-content assertions (what each section MUST contain and MUST NOT contain). This is testable without creating a new abstraction.

⸻

6. What Should Be Done Next

Action 1: Enrich TOOLS registry with dataDomain, businessScope, hardLimits
	•	Location: src/agents/contracts/toolRegistry.ts:50–101, tools.contract.ts:19–33
	•	Reason: Gap is verified. Change is additive. No breaking test risk.
	•	Acceptance test: buildToolsContract({ tools: [{ name: ‘query_kyte_store’ }] }) contains data_domain=, hard_limits=read_only

Action 2: Remove the unsupported-action dead pathway from ContractCompiler and PortfolioAgent, and delete unsupported-action.mandate.md
	•	Location: ContractCompiler.ts:10,34,90–93,116–117, PortfolioAgent.ts:1200–1205,1236
	•	Reason: Already inert. Dead code and orphaned mandate file.
	•	Acceptance test: compileSections() output never contains UNSUPPORTED_ACTION. unsupported-action.mandate.md does not exist.

Action 3: Audit and list every test that will flip from toContain to not.toContain before touching the shell prompt
	•	Location: fallbackBody.xml.spec.ts:35–36 (asserting <memory_rules> and <heartbeat_rules>), PortfolioAgent.ts:184,188 (runtime Langfuse guards)
	•	Reason: Cannot implement Task 3 without resolving this conflict. Proceeding without this audit will produce contradictory passing and failing tests.
	•	Acceptance test: A written list of every test and code guard that must change, reviewed before Task 3 begins.

Action 4: Extend ResolvedSkill type (or add a narrowed path in buildSkillsContract) to surface when conditions and textTriggers for catalog metadata
	•	Location: src/agents/skills/types.ts:75–83, skills.contract.ts:54–67
	•	Reason: activation_conditions and trigger_semantics in the proposed SkillCatalogRow are not currently computable from ResolvedSkill. Task 6 cannot be implemented as described without this.
	•	Acceptance test: buildSkillsContract for a ResolvedBuiltinSkill with when.intentModes emits activation_conditions= containing those modes.

Action 5: Move the proposed AGENTS enrichment fields into agents.mandate.md, not into the builder
	•	Location: src/agents/contracts/content/agents.mandate.md, agents.contract.ts
	•	Reason: Current pattern stores prose in mandate files; builders only emit topology facts. Hardcoding reasoning_discipline= as a literal string in the builder diverges from the pattern and risks creating a duplicate with the shell prompt’s <global_operating_rules>.
	•	Acceptance test: buildAgentsContract(…) output contains reasoning_discipline= sourced from the mandate file, not from a hardcoded string in the builder.

Action 6: Remove or update Langfuse validation guards when <memory_rules> is removed from shell prompt
	•	Location: portfolio.ts:184–188
	•	Reason: If <memory_rules> moves to the MEMORY contract and is removed from the shell, the console.warn guard becomes a false alarm in every production run.
	•	Acceptance test: No warnings emitted when portfolioInstructions() is called with a valid prompt that doesn’t contain <memory_rules>.

⸻

7. Unverified or Unsafe-to-Act-On Statements
	1.	“PROFILE is a raw JSON blob” — False. buildProfileLiteral serializes 4 fields. The not.toContain(’”_id”:’) assertion already passes. Do not use this as
justification for Task 5.
	2.	ContextAssembler.ts requires modification in Task 5 — Unverified. Profile and memory literals are built in PortfolioContractLiterals.ts, not
ContextAssembler.ts. The modification target in Task 5 is likely incorrect.
	3.	resolvedSkills[0] is “the activated skill” — Partially verified. It is the highest-priority skill, but with up to 3 simultaneous skills the concept of “the one
activated skill” is a new policy constraint, not an existing fact. Implementing full directives for only [0] silently drops guidance for [1] and [2]. This needs
an explicit architectural decision.
	4.	The ownership test shape (expect(ownership).toEqual(expect.objectContaining({…}))) — The ownership object does not exist. This is not testable without
creating new infrastructure. Do not implement this test as written until the source of ownership is defined.
	5.	Moving behavioral policy from the shell prompt to AGENTS/SOUL will improve model behavior — No behavioral evidence is cited. This is a structural preference.
Do not treat it as a validated improvement.
	6.	Task 3’s SOUL enrichment (values=truthfulness,clarity,merchant_respect) as hardcoded builder strings — This will create a duplicate with soul.mandate.md:1
which already contains tone=warm, direct, practical. Do not implement until the mandate file is updated first to remove the overlap.