import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  SaveSkillDraftParamsSchema,
  saveSkillDraftTool,
} from '../../../tools/skills/saveSkillDraft.tool.js';
import { validateToolSchema } from '../../../tools/validation/schemaValidator.js';

type SaveSkillDraftInvoker = {
  invoke: (
    input: { context: Record<string, unknown> },
    rawParams: string
  ) => Promise<Record<string, unknown>>;
};

const invokableSaveSkillDraftTool = saveSkillDraftTool as unknown as SaveSkillDraftInvoker;

describe('saveSkillDraftTool', () => {
  it('saveSkillDraft has a strict-compatible schema with required draft surface fields', () => {
    const validation = validateToolSchema(SaveSkillDraftParamsSchema, 'save_skill_draft');
    expect(validation.valid).toBe(true);
    expect(validation.issues).toEqual([]);

    const schema = z.toJSONSchema(SaveSkillDraftParamsSchema) as {
      properties?: Record<string, {
        type?: string;
        properties?: Record<string, unknown>;
        required?: string[];
      }>;
    };
    const skillProp = schema.properties?.skill;
    expect(skillProp).toBeDefined();
    expect(skillProp?.type).toBe('object');
    expect(skillProp?.required).toEqual(
      expect.arrayContaining(['id', 'name', 'status', 'allowedTools', 'triggers', 'behavior'])
    );

    const behaviorProp = skillProp?.properties?.behavior as {
      type?: string;
      required?: string[];
    } | undefined;
    expect(behaviorProp?.type).toBe('object');
    expect(behaviorProp?.required).toEqual(
      expect.arrayContaining(['goal', 'allowedTools', 'rules'])
    );
  });

  it('persists a validated draft to the user profile', async () => {
    const userProfileService = {
      updateUserProfile: vi.fn().mockResolvedValue({
        skills: [{ id: 'bundle-offer', status: 'draft' }],
      }),
    };

    const result = await invokableSaveSkillDraftTool.invoke(
      {
        context: {
          userId: '5511999999999',
          flags: { canManageSkills: true },
          userProfileService,
          userProfile: { skills: [] },
        },
      },
      JSON.stringify({
        skill: {
          id: 'bundle-offer',
          name: 'Bundle Offer',
          status: 'draft',
          allowedTools: ['get_user_profile'],
          triggers: { keywords: ['bundle'] },
          behavior: {
            goal: 'Lead with bundles.',
            doRules: [],
            dontRules: [],
            allowedTools: null,
            rules: null,
          },
        },
      })
    );

    expect(result.success).toBe(true);
    expect(userProfileService.updateUserProfile).toHaveBeenCalledWith(
      '5511999999999',
      expect.objectContaining({
        skills: [
          expect.objectContaining({
            id: 'bundle-offer',
            status: 'draft',
          }),
        ],
      }),
      expect.objectContaining({
        existingProfile: expect.any(Object),
      })
    );
  });

  it('preserves existing schema-valid stored skills that fail the authored-skill validator', async () => {
    const userProfileService = {
      updateUserProfile: vi.fn().mockResolvedValue({
        skills: [
          { id: 'legacy-invalid-skill', allowedTools: ['list_skills'] },
          { id: 'bundle-offer', status: 'draft' },
        ],
      }),
    };

    await invokableSaveSkillDraftTool.invoke(
      {
        context: {
          userId: '5511999999999',
          flags: { canManageSkills: true },
          userProfileService,
          userProfile: {
            skills: [
              {
                id: 'legacy-invalid-skill',
                name: 'Legacy Invalid Skill',
                status: 'published',
                allowedTools: ['list_skills'],
                triggers: { keywords: ['bundle'] },
                behavior: {
                  goal: 'Legacy behavior.',
                  doRules: [],
                  dontRules: [],
                  allowedTools: null,
                  rules: null,
                },
                priority: 50,
              },
            ],
          },
        },
      },
      JSON.stringify({
        skill: {
          id: 'bundle-offer',
          name: 'Bundle Offer',
          status: 'draft',
          allowedTools: ['get_user_profile'],
          triggers: { keywords: ['bundle'] },
          behavior: {
            goal: 'Lead with bundles.',
            doRules: [],
            dontRules: [],
            allowedTools: null,
            rules: null,
          },
        },
      })
    );

    expect(userProfileService.updateUserProfile).toHaveBeenCalledWith(
      '5511999999999',
      expect.objectContaining({
        skills: expect.arrayContaining([
          expect.objectContaining({
            id: 'legacy-invalid-skill',
            allowedTools: ['list_skills'],
          }),
          expect.objectContaining({
            id: 'bundle-offer',
            allowedTools: ['get_user_profile'],
          }),
        ]),
      }),
      expect.objectContaining({
        existingProfile: expect.any(Object),
      })
    );
  });
});
