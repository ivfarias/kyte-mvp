import type { SkillDefinition } from '../../shared/types/Skill.js';
import type { HeartbeatContractInput } from '../contracts/heartbeat.contract.js';
import type { HeartbeatRuleActionType } from '../../shared/types/HeartbeatRule.js';

export type BuiltinSkillMatchSource = 'runtime' | 'text';
export type BuiltinSkillQuestionPolicy =
  | 'ask_at_most_one_missing_detail'
  | 'avoid_questions_when_possible';
export type BuiltinSkillToolPolicy = 'prefer_existing_context' | 'use_tools_only_when_needed';
export const BUILTIN_SKILL_ALLOWED_TOOLS = [
  'get_user_profile',
  'update_user_profile',
  'ingest_user_file',
  'schedule_reminder',
  'list_reminders',
  'delete_reminder',
  'list_skills',
  'save_skill_draft',
  'test_skill_draft',
  'publish_skill',
  'delete_skill',
  'web_search',
  'code_interpreter',
] as const;
export type BuiltinSkillAllowedTool = (typeof BUILTIN_SKILL_ALLOWED_TOOLS)[number];

export interface BuiltinSkillBehavior {
  goal?: string;
  responseStyle?: BuiltinSkillResponseStyle;
  questionPolicy?: BuiltinSkillQuestionPolicy;
  toolPolicy?: BuiltinSkillToolPolicy;
}

export interface BuiltinSkillConditions {
  requiresHeartbeatInvocation?: boolean;
  heartbeatActionTypes?: readonly HeartbeatRuleActionType[];
  requiresOperatorSkillManagement?: boolean;
}

export interface BuiltinSkillDefinition {
  id: string;
  name: string;
  source: 'builtin';
  priority: number;
  mandateFile?: string;
  allowedTools: readonly BuiltinSkillAllowedTool[];
  requiresToolProof?: boolean;
  textTriggers?: readonly string[];
  when?: BuiltinSkillConditions;
  behavior?: BuiltinSkillBehavior;
  rules: readonly string[];
  /** When false, this skill is internal orchestration only and must never be surfaced to users. Defaults to true. */
  userFacing?: boolean;
}

export interface ResolvedSkill {
  id: string;
  name: string;
  source: ResolvedSkillSource;
  priority: number;
  allowedTools: readonly string[];
  requiresToolProof?: boolean;
  rules: readonly string[];
  matchSources: BuiltinSkillMatchSource[];
  activationConditions?: string;
  triggerSemantics?: string;
}

export type ResolvedBuiltinSkill = BuiltinSkillDefinition &
  Omit<ResolvedSkill, 'source' | 'allowedTools'> & {
    source: 'builtin';
    allowedTools: readonly BuiltinSkillAllowedTool[];
  };

export interface ResolveBuiltinSkillsInput {
  message: string;
  heartbeatContext?: HeartbeatContractInput | null;
  heartbeatInvocation?: boolean;
  operatorSkillManagement?: boolean;
  skills?: readonly BuiltinSkillDefinition[];
  limit?: number;
}

export interface ResolveSkillsInput {
  message: string;
  heartbeatContext?: HeartbeatContractInput | null;
  heartbeatInvocation?: boolean;
  operatorSkillManagement?: boolean;
  userSkills?: readonly SkillDefinition[];
  enableUserSkills?: boolean;
  limit?: number;
}

export type ResolvedSkillSource = 'builtin' | 'user';
export type BuiltinSkillResponseStyle = 'short_practical' | 'diagnostic' | 'supportive';
