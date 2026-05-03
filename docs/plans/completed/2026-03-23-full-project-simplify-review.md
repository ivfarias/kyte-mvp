# Full-Project Simplify & Code Review Plan

**Date:** 2026-03-23
**Branch:** stage
**Goal:** Production-ready, future-proofed codebase via a risk-first, per-tier simplify → code review pipeline.

---

## Strategy

- **Prioritization:** Risk-first — critical hot paths before stable foundations
- **Execution:** Sequential within each tier (one file at a time)
- **Pipeline per tier:** Simplify → Fix → Code Review → Fix → Tests

### Adapting Simplify to Full Files
The `simplify` skill normally targets `git diff`. For this plan, each agent receives the **full file content** with the instruction: *"Review this entire file as if it were newly written — treat it as the full scope of change."*

### Commit Strategy
Each tier produces exactly two commits:
1. `refactor: simplify tier-N <layer-name>` — all simplify fixes
2. `fix: tier-N code review feedback` — all code review fixes

Minor deferred issues get a final cleanup commit at the end: `chore: minor cleanup from full-project review`.

### Test Gate
After each tier's two commits, run the test suite. Never advance with a broken tier.

---

## Risk Tiers

### Tier 1 — Critical
> Hottest paths, highest blast radius

- `src/agents/core/BaseExpertiseAgent.ts`
- `src/agents/core/runWithPolicies.ts`
- `src/agents/core/openai.ts`
- `src/agents/contracts/ContractCompiler.ts`
- `src/agents/contracts/toolRegistry.ts`
- `src/agents/contracts/tools.contract.ts`
- `src/agents/contracts/agents.contract.ts`
- `src/agents/contracts/heartbeat.contract.ts`
- `src/agents/contracts/kyteGate.contract.ts`
- `src/agents/contracts/method.contract.ts`
- `src/agents/contracts/postConnect.contract.ts`
- `src/agents/contracts/skills.contract.ts`
- `src/agents/contracts/soul.contract.ts`
- `src/agents/contracts/sanitizePromptLiteral.ts`
- `src/agents/contracts/types.ts`
- `src/agents/orchestration/ContextAssembler.ts`
- `src/agents/orchestration/HeartbeatOrchestrator.ts`
- `src/agents/orchestration/OnboardingBootstrapPolicy.ts`
- `src/agents/orchestration/PortfolioContractLiterals.ts`

### Tier 2 — High
> Recent heavy changes, user-facing logic

- `src/agents/skills/BuiltinSkillRegistry.ts`
- `src/agents/skills/SkillResolver.ts`
- `src/agents/skills/SkillValidator.ts`
- `src/agents/skills/types.ts`
- `src/agents/skills/index.ts`
- `src/agents/kyte/KyteGateResolver.ts`
- `src/agents/kyte/KyteOfferPlanResolver.ts`
- `src/agents/kyte/KyteFeatureIntentResolver.ts`
- `src/agents/kyte/KyteAccountConnectionService.ts`
- `src/agents/kyte/featureTaxonomy.ts`
- `src/agents/kyte/index.ts`
- `src/tools/skills/saveSkillDraft.tool.ts`
- `src/tools/skills/publishSkill.tool.ts`
- `src/tools/skills/testSkillDraft.tool.ts`
- `src/tools/skills/listSkills.tool.ts`
- `src/tools/skills/deleteSkill.tool.ts`
- `src/tools/skills/shared.ts`
- `src/tools/skills/constants.ts`
- `src/tools/skills/index.ts`
- `src/tools/portfolio/index.ts`
- `src/tools/portfolio/exposurePolicy.ts`
- `src/tools/shared/connectKyteAccount.tool.ts`
- `src/tools/shared/suggestKyte.tool.ts`
- `src/tools/shared/searchKyteDocs.tool.ts`
- `src/tools/shared/getKytePrice.tool.ts`
- `src/tools/shared/getKyteUpgradeLink.tool.ts`
- `src/tools/profile/userProfile.tool.ts`
- `src/tools/profile/updateUserProfile.tool.ts`
- `src/tools/heartbeat/scheduleReminder.tool.ts`
- `src/tools/heartbeat/listReminders.tool.ts`
- `src/tools/heartbeat/deleteReminder.tool.ts`
- `src/tools/heartbeat/index.ts`
- `src/tools/files/ingestUserFile.tool.ts`
- `src/tools/expertise/index.ts`
- `src/tools/utilities/responseUtils.ts`
- `src/tools/utilities/serviceUtils.ts`
- `src/tools/utilities/types.ts`
- `src/tools/validation/schemaValidator.ts`
- `src/tools/schemas/baseSchemas.ts`
- `src/tools/index.ts`

### Tier 3 — Medium
> Infrastructure & support layers

- `src/infrastructure/external/clients/auth/KyteAuthClient.ts`
- `src/infrastructure/external/clients/auth/subscriptionMapper.ts`
- `src/infrastructure/external/clients/conversation/ConversationHistoryApiClient.ts`
- `src/infrastructure/external/clients/http/HttpClient.ts`
- `src/infrastructure/external/clients/memory/MemoryApiClient.ts`
- `src/infrastructure/external/clients/profile/UserProfileApiClient.ts`
- `src/infrastructure/persistence/repositories/HeartbeatRuleRepository.ts`
- `src/infrastructure/persistence/services/CacheService.ts`
- `src/infrastructure/persistence/services/ConversationThreadManager.ts`
- `src/infrastructure/persistence/services/HeartbeatRuleService.ts`
- `src/infrastructure/persistence/services/KyteCapabilityService.ts`
- `src/infrastructure/persistence/services/LocaleManager.ts`
- `src/infrastructure/persistence/services/MediaProcessingService.ts`
- `src/infrastructure/persistence/services/ProfileCache.ts`
- `src/infrastructure/persistence/services/ProfileFeatureFlags.ts`
- `src/infrastructure/persistence/services/UserProfileRepository.ts`
- `src/infrastructure/persistence/services/UserProfileService.ts`
- `src/infrastructure/persistence/services/UserSessionService.ts`
- `src/infrastructure/persistence/services/WhatsAppService.ts`
- `src/infrastructure/transport/whatsapp/chunker.ts`
- `src/infrastructure/transport/whatsapp/fallbacks.ts`
- `src/infrastructure/transport/whatsapp/inbound/WhatsAppInboundPipeline.ts`
- `src/infrastructure/messaging/WhatsAppRouter.ts`
- `src/infrastructure/langfuse/cxTelemetry.ts`
- `src/infrastructure/langfuse/observability.ts`
- `src/infrastructure/langfuse/prompts.ts`
- `src/infrastructure/langfuse/telemetry.ts`
- `src/infrastructure/cron/PostInactivityMemoryCron.ts`
- `src/agents/prompts/portfolio.ts`
- `src/agents/prompts/digital.ts`
- `src/agents/prompts/finance.ts`
- `src/agents/prompts/operations.ts`
- `src/agents/prompts/retail.ts`
- `src/agents/prompts/utils.ts`
- `src/agents/utils/DevSessionCollector.ts`
- `src/agents/utils/ToolCallTracker.ts`
- `src/agents/utils/agentUtils.ts`
- `src/agents/utils/contextBuilder.ts`
- `src/agents/utils/devTerminal.ts`
- `src/agents/utils/lifecycleInstrumentation.ts`
- `src/agents/utils/tracing.ts`

### Tier 4 — Stable
> Foundational, low churn

- `src/shared/types/AppRunContext.ts`
- `src/shared/types/HeartbeatRule.ts`
- `src/shared/types/Skill.ts`
- `src/shared/types/TenantScope.ts`
- `src/shared/types/UserProfile.ts`
- `src/shared/types/WhatsAppTypes.ts`
- `src/shared/types/agent/AgentContext.ts`
- `src/shared/types/conversation/Message.ts`
- `src/shared/types/conversation/Session.ts`
- `src/shared/types/fastify.d.ts`
- `src/shared/types/identity/Identity.ts`
- `src/shared/types/identity/schemas.ts`
- `src/shared/types/index.ts`
- `src/shared/config/config.ts`
- `src/shared/config/cronSecret.ts`
- `src/shared/config/validation.ts`
- `src/shared/constants/agent.ts`
- `src/shared/constants/cache.ts`
- `src/shared/constants/engagement.ts`
- `src/shared/constants/kyte-features.ts`
- `src/shared/constants/langfuse.ts`
- `src/shared/conversation/assistantOutput.ts`
- `src/shared/errors/errorSanitizer.ts`
- `src/shared/errors/errors.ts`
- `src/shared/mappers/conversation.ts`
- `src/shared/mappers/userProfile.ts`
- `src/shared/utils/ClinicProfileMapper.ts`
- `src/shared/utils/apiPayloads.ts`
- `src/shared/utils/contextCleaner.ts`
- `src/shared/utils/email.ts`
- `src/shared/utils/errors.ts`
- `src/shared/utils/formatting.ts`
- `src/shared/utils/heartbeatSchedule.ts`
- `src/shared/utils/history.ts`
- `src/shared/utils/id.ts`
- `src/shared/utils/identity.ts`
- `src/shared/utils/language.ts`
- `src/shared/utils/locale.ts`
- `src/shared/utils/logging.ts`
- `src/shared/utils/safeJson.ts`
- `src/shared/utils/sanitize.ts`
- `src/shared/utils/stringHelpers.ts`
- `src/shared/utils/text.ts`
- `src/shared/utils/validation/contextValidator.ts`
- `src/shared/utils/validation/identityValidator.ts`
- `src/shared/utils/whatsapp.ts`
- `src/shared/utils/whatsappRateLimit.ts`
- `src/agents/PortfolioAgent.ts`
- `src/presentation/api/heartbeat/tick.ts`
- `src/presentation/cli/LocalMediaHarness.ts`
- `src/presentation/cli/dev-terminal.ts`
- `src/presentation/cli/dev-terminalGuards.ts`
- `src/presentation/cli/scenarios.ts`
- `src/presentation/web/controllers/KaiController.ts`
- `src/presentation/web/controllers/WhatsAppController.ts`
- `src/presentation/web/controllers/schemas/kaiSchemas.ts`
- `src/presentation/web/controllers/schemas/whatsappWebhook.ts`
- `src/presentation/web/routes/KaiRoutes.ts`
- `src/presentation/web/routes/WhatsAppRoutes.ts`
- `src/server.ts`

---

## Execution Checklist

### Tier 1 — Critical
- [ ] Simplify pass (all files sequentially)
- [ ] Fix simplify issues → commit `refactor: simplify tier-1 agents/core-contracts-orchestration`
- [ ] Code review (`BASE_SHA` = pre-tier, `HEAD_SHA` = post-simplify-fix)
- [ ] Fix critical/important feedback → commit `fix: tier-1 code review feedback`
- [ ] Run test suite — confirm passing

### Tier 2 — High
- [ ] Simplify pass (all files sequentially)
- [ ] Fix simplify issues → commit `refactor: simplify tier-2 agents/skills-kyte-tools`
- [ ] Code review (`BASE_SHA` = pre-tier, `HEAD_SHA` = post-simplify-fix)
- [ ] Fix critical/important feedback → commit `fix: tier-2 code review feedback`
- [ ] Run test suite — confirm passing

### Tier 3 — Medium
- [ ] Simplify pass (all files sequentially)
- [ ] Fix simplify issues → commit `refactor: simplify tier-3 infrastructure-prompts-utils`
- [ ] Code review (`BASE_SHA` = pre-tier, `HEAD_SHA` = post-simplify-fix)
- [ ] Fix critical/important feedback → commit `fix: tier-3 code review feedback`
- [ ] Run test suite — confirm passing

### Tier 4 — Stable
- [ ] Simplify pass (all files sequentially)
- [ ] Fix simplify issues → commit `refactor: simplify tier-4 shared-presentation`
- [ ] Code review (`BASE_SHA` = pre-tier, `HEAD_SHA` = post-simplify-fix)
- [ ] Fix critical/important feedback → commit `fix: tier-4 code review feedback`
- [ ] Run test suite — confirm passing

### Final Cleanup
- [ ] Address all logged minor issues → commit `chore: minor cleanup from full-project review`
- [ ] Final test suite run — all green

---

## Deferred Minor Issues Log

> Populate during execution — issues noted but not immediately blocking tier advancement.

| Tier | File | Issue | Status |
|------|------|-------|--------|
| | | | |
