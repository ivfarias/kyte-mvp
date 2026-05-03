import type { RunContext } from '@openai/agents';
import { z } from 'zod';

import { resolveSkills } from '../../agents/skills/SkillResolver.js';
import { validateSkillDefinition } from '../../agents/skills/SkillValidator.js';
import { buildSkillsContract } from '../../agents/contracts/skills.contract.js';
import {
  getToolCtx,
  hasSkillManagementAccess,
  requireUserId,
  type AppRunContext,
  type UserProfileServiceContext,
} from '../../shared/types/AppRunContext.js';
import {
  cloneSkillDefinition,
  parseSkillDefinitions,
  type SkillDefinition,
} from '../../shared/types/Skill.js';
import type { UserProfile } from '../../shared/types/UserProfile.js';
import { toApiSkills } from '../../shared/mappers/userProfile.js';
import { createErrorResponse } from '../utilities/responseUtils.js';
import { validateService } from '../utilities/serviceUtils.js';
import {
  INVALID_SKILL_DRAFT,
  SERVICE_UNAVAILABLE,
  SKILL_MANAGEMENT_FORBIDDEN,
} from './errorCodes.js';

type SkillUpdateService = Pick<UserProfileServiceContext, 'updateUserProfile'>;

export type ValidationErrors = { ok: false; errors: string[] };

export function formatValidationErrors(validated: ValidationErrors): string {
  return validated.errors.join('; ');
}

export const DraftSkillInputSchema = z
  .object({
    id: z.string().trim().min(1),
    name: z.string().trim().min(1),
    status: z.enum(['draft', 'published']),
    allowedTools: z.array(z.string().trim().min(1)).nullable(),
    triggers: z.union([
      z.array(z.string().trim().min(1)),
      z.object({}).passthrough(),
    ]),
    behavior: z.object({
      goal: z.string().trim().min(1),
      allowedTools: z.array(z.string().trim().min(1)).nullable(),
      rules: z.array(z.string().trim().min(1)).nullable(),
    }).passthrough(),
  })
  .passthrough()
  .describe('Skill definition object');

function validateDraftDefinition(skill: unknown) {
  return validateSkillDefinition({
    ...(typeof skill === 'object' && skill !== null ? skill : {}),
    status: 'draft',
  });
}

export function getStoredSkillDefinitions(ctx: AppRunContext): SkillDefinition[] {
  return parseSkillDefinitions(ctx.userProfile?.skills);
}

export function getSkillToolContext(runContext: RunContext<AppRunContext> | undefined): {
  ctx: AppRunContext;
  userId: string;
} | {
  error: ReturnType<typeof createErrorResponse>;
} {
  const ctx = getToolCtx(runContext);
  if (!hasSkillManagementAccess(ctx)) {
    return {
      error: createErrorResponse(
        SKILL_MANAGEMENT_FORBIDDEN,
        'Skill management is not available in this context.'
      ),
    };
  }

  return {
    ctx,
    userId: requireUserId(ctx),
  };
}

export async function saveProfileSkills(
  ctx: AppRunContext,
  userId: string,
  skills: SkillDefinition[]
): Promise<UserProfile | ReturnType<typeof createErrorResponse>> {
  const userProfileService = validateService<SkillUpdateService>(ctx, 'userProfileService');
  if (!userProfileService?.updateUserProfile) {
    return createErrorResponse(SERVICE_UNAVAILABLE, 'UserProfileService not available.');
  }

  return await userProfileService.updateUserProfile(
    userId,
    { skills: toApiSkills(skills) ?? [] },
    {
      cache: ctx.cache,
      existingProfile: ctx.userProfile ?? undefined,
    }
  );
}

export function upsertSkill(skills: SkillDefinition[], nextSkill: SkillDefinition): SkillDefinition[] {
  const next = [...skills];
  const index = next.findIndex((skill) => skill.id === nextSkill.id);
  if (index >= 0) {
    next[index] = cloneSkillDefinition(nextSkill);
  } else {
    next.push(cloneSkillDefinition(nextSkill));
  }
  return next;
}

export function removeSkill(skills: SkillDefinition[], id: string): SkillDefinition[] {
  return skills.filter((skill) => skill.id !== id);
}

export function buildDraftPreview(
  message: string,
  skill: unknown,
  options?: { operatorSkillManagement?: boolean }
): ReturnType<typeof createErrorResponse> | string {
  const validated = validateDraftDefinition(skill);
  if (!validated.ok) {
    return createErrorResponse(INVALID_SKILL_DRAFT, formatValidationErrors(validated as ValidationErrors));
  }

  return buildSkillsContract({
    // Intentional standalone usage: this is the draft-preview path, which operates outside
    // the analyzeTurn → resolveRuntimeSelection pipeline (no full RunContext available).
    // resolveSkills is called directly here with a single synthetic user skill.
    // This is not a hybrid routing path — it exists only for skill draft validation/preview.
    skills: resolveSkills({
      message,
      operatorSkillManagement: options?.operatorSkillManagement,
      userSkills: [{ ...validated.value, status: 'published' }],
      enableUserSkills: true,
    }),
  });
}

export function validateDraftSkill(skill: unknown):
  | { ok: true; value: SkillDefinition }
  | { ok: false; error: ReturnType<typeof createErrorResponse> } {
  const validated = validateDraftDefinition(skill);
  if (!validated.ok) {
    return {
      ok: false,
      error: createErrorResponse(INVALID_SKILL_DRAFT, formatValidationErrors(validated as ValidationErrors)),
    };
  }

  return {
    ok: true,
    value: { ...validated.value, status: 'draft' },
  };
}
