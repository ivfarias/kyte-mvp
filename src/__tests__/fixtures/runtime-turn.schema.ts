import { z } from 'zod';
import { PORTFOLIO_TOOL_BUNDLES } from '../../tools/portfolio/constants.js';
import {
  DETERMINISTIC_RENDERERS,
  PROMPT_SOURCES,
  TURN_PRIMARY_INTENTS,
} from '../../agents/runtime/types.js';

const DeterministicRendererSchema = z.enum(DETERMINISTIC_RENDERERS);
const PromptSourceSchema = z.enum(PROMPT_SOURCES);
const PortfolioBundleSchema = z.enum(PORTFOLIO_TOOL_BUNDLES);
const MatchSourceSchema = z.enum(['runtime', 'text']);

const TurnAnalysisSchema = z.object({
  locale: z.string(),
  latestUserMessage: z.string(),
  normalizedMessage: z.string(),
  primaryIntent: z.enum(TURN_PRIMARY_INTENTS),
  capabilityListRequest: z.boolean(),
  operatorSkillManagementRequest: z.boolean(),
  researchRequest: z.boolean(),
  heartbeatInvocation: z.boolean(),
  heartbeatReminderRequest: z.boolean(),
  heartbeatContext: z.object({}).passthrough().nullable(),
  kyteFeatureGate: z.object({}).passthrough().nullable(),
  hasPendingKyteFlow: z.boolean(),
  kyteFlowContinuation: z.boolean(),
  kyteAuthContinuation: z.boolean(),
  builtinTextCandidateIds: z.array(z.string()),
  specialistSkillCandidateIds: z.array(z.string()),
  userSkillCandidateIds: z.array(z.string()),
  mixedIntent: z.object({
    specialistPlusKyte: z.boolean(),
    crossDomainSpecialist: z.boolean(),
  }),
  semanticArbitration: z.object({
    relationship: z.enum(['single_topic', 'mixed_goal', 'unclear']),
    specialistSkillId: z.string().nullable(),
  }).nullable(),
});

const ResolvedSkillSchema = z.object({
  id: z.string(),
  source: z.enum(['builtin', 'user']),
  priority: z.number(),
  allowedTools: z.array(z.string()),
  matchSources: z.array(MatchSourceSchema),
  rules: z.array(z.string()),
}).passthrough();

const RuntimeSelectionSchema = z.object({
  analysis: TurnAnalysisSchema,
  activeBundles: z.array(PortfolioBundleSchema),
  exposedToolNames: z.array(z.string()),
  resolvedSkills: z.array(ResolvedSkillSchema),
  deterministicRenderer: DeterministicRendererSchema,
  promptSource: PromptSourceSchema,
  policyFlags: z.object({
    requiresToolProof: z.boolean(),
    requiresCapabilityEvidence: z.boolean(),
    requiresMixedIntentClarification: z.boolean(),
    requiresAuthContinuation: z.boolean(),
  }),
});

export const RuntimeTurnFixtureSchema = z.object({
  requestId: z.string(),
  locale: z.string(),
  latestUserMessage: z.string(),
  deterministicRenderer: DeterministicRendererSchema,
  activeBundles: z.array(PortfolioBundleSchema),
  exposedToolNames: z.array(z.string()),
  resolvedSkillIds: z.array(z.string()),
  promptSource: PromptSourceSchema,
  rawInputTurns: z.array(z.unknown()),
  compiledContracts: z.string().optional(),
  toolCalls: z.array(z.unknown()),
  toolResults: z.array(z.unknown()),
  finalOutput: z.string(),
  turnAnalysis: TurnAnalysisSchema,
  runtimeSelection: RuntimeSelectionSchema,
  at: z.string().optional(),
}).superRefine((fixture, ctx) => {
  if (fixture.deterministicRenderer === 'none' && !fixture.compiledContracts) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'compiledContracts is required when the runtime uses the model path',
      path: ['compiledContracts'],
    });
  }

  if (JSON.stringify(fixture.activeBundles) !== JSON.stringify(fixture.runtimeSelection.activeBundles)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'activeBundles must match runtimeSelection.activeBundles',
      path: ['activeBundles'],
    });
  }

  if (JSON.stringify(fixture.exposedToolNames) !== JSON.stringify(fixture.runtimeSelection.exposedToolNames)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'exposedToolNames must match runtimeSelection.exposedToolNames',
      path: ['exposedToolNames'],
    });
  }

  if (JSON.stringify(fixture.resolvedSkillIds) !== JSON.stringify(fixture.runtimeSelection.resolvedSkills.map((skill) => skill.id))) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'resolvedSkillIds must match runtimeSelection.resolvedSkills',
      path: ['resolvedSkillIds'],
    });
  }

  if (fixture.promptSource !== fixture.runtimeSelection.promptSource) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'promptSource must match runtimeSelection.promptSource',
      path: ['promptSource'],
    });
  }

  if (fixture.deterministicRenderer !== fixture.runtimeSelection.deterministicRenderer) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'deterministicRenderer must match runtimeSelection.deterministicRenderer',
      path: ['deterministicRenderer'],
    });
  }

  if (fixture.locale !== fixture.turnAnalysis.locale) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'locale must match turnAnalysis.locale',
      path: ['locale'],
    });
  }

  if (fixture.latestUserMessage !== fixture.turnAnalysis.latestUserMessage) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'latestUserMessage must match turnAnalysis.latestUserMessage',
      path: ['latestUserMessage'],
    });
  }
});

export type RuntimeTurnFixture = z.infer<typeof RuntimeTurnFixtureSchema>;
