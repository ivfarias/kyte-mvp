import type { RuntimeSelection } from '../../agents/runtime/types.js';

const DEFAULT_EXPOSED_TOOLS = [
  'get_user_profile',
  'update_user_profile',
  'suggest_kyte',
  'ingest_user_file',
] as const;

export function makeRuntimeSelection(overrides: Partial<RuntimeSelection> = {}): RuntimeSelection {
  return {
    analysis: {
      locale: 'pt-BR',
      latestUserMessage: 'o que voce pode fazer?',
      normalizedMessage: 'o que voce pode fazer?',
      primaryIntent: 'capability_listing',
      capabilityListRequest: true,
      operatorSkillManagementRequest: false,
      researchRequest: false,
      heartbeatInvocation: false,
      heartbeatReminderRequest: false,
      heartbeatContext: null,
      kyteFeatureGate: null,
      hasPendingKyteFlow: false,
      kyteFlowContinuation: false,
      kyteAuthContinuation: false,
      builtinTextCandidateIds: ['kai_capability_listing'],
      specialistSkillCandidateIds: [],
      userSkillCandidateIds: [],
      mixedIntent: { specialistPlusKyte: false, crossDomainSpecialist: false },
    },
    activeBundles: ['core'],
    exposedToolNames: [...DEFAULT_EXPOSED_TOOLS],
    resolvedSkills: [],
    deterministicRenderer: 'capability_report',
    promptSource: 'local_shell',
    policyFlags: {
      requiresToolProof: true,
      requiresCapabilityEvidence: true,
      requiresMixedIntentClarification: false,
      requiresAuthContinuation: false,
    },
    primarySkillId: null,
    ...overrides,
  };
}
