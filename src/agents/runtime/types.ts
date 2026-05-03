import type { HeartbeatContractInput } from '../contracts/heartbeat.contract.js';
import type { ResolvedSkill } from '../skills/types.js';
import type { PortfolioToolBundle } from '../../tools/portfolio/constants.js';

export const TURN_PRIMARY_INTENTS = [
  'capability_listing',
  'operator_skill_management',
  'heartbeat_invocation',
  'heartbeat_management',
  'research',
  'specialist',
  'general',
] as const;
export type TurnPrimaryIntent = (typeof TURN_PRIMARY_INTENTS)[number];
export const DETERMINISTIC_RENDERERS = ['none'] as const;
export type DeterministicRendererKind = (typeof DETERMINISTIC_RENDERERS)[number];
export const PROMPT_SOURCES = ['local_shell', 'langfuse_prompt'] as const;
export type PromptSource = (typeof PROMPT_SOURCES)[number];

export interface TurnAnalysis {
  locale: string;
  latestUserMessage: string;
  normalizedMessage: string;
  primaryIntent: TurnPrimaryIntent;
  capabilityListRequest: boolean;
  operatorSkillManagementRequest: boolean;
  researchRequest: boolean;
  heartbeatInvocation: boolean;
  heartbeatReminderRequest: boolean;
  heartbeatContext: HeartbeatContractInput | null;
  builtinTextCandidateIds: string[];
  specialistSkillCandidateIds: string[];
  userSkillCandidateIds: string[];
  mixedIntent: {
    crossDomainSpecialist: boolean;
  };
  semanticArbitration: {
    relationship: 'single_topic' | 'mixed_goal' | 'unclear';
    specialistSkillId: string | null;
  } | null;
}

export interface RuntimeSelection {
  analysis: TurnAnalysis;
  activeBundles: PortfolioToolBundle[];
  exposedToolNames: string[];
  resolvedSkills: ResolvedSkill[];
  /** The id of resolvedSkills[0] — the highest-priority skill that receives the full ACTIVE_SKILL directive overlay. Null when no skills are resolved. */
  primarySkillId: string | null;
  deterministicRenderer: DeterministicRendererKind;
  promptSource: PromptSource;
  policyFlags: {
    requiresToolProof: boolean;
    requiresCapabilityEvidence: boolean;
    requiresMixedIntentClarification: boolean;
    requiresAuthContinuation: boolean;
  };
}
