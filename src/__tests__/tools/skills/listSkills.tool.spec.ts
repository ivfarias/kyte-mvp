import { describe, expect, it } from 'vitest';

import { listSkillsTool } from '../../../tools/skills/listSkills.tool.js';

type ListSkillsInvoker = {
  isEnabled: (
    input: { context: Record<string, unknown> },
    params: Record<string, unknown>
  ) => Promise<boolean>;
  invoke: (
    input: { context: Record<string, unknown> },
    rawParams: string
  ) => Promise<Record<string, unknown>>;
};

const invokableListSkillsTool = listSkillsTool as unknown as ListSkillsInvoker;

describe('listSkillsTool', () => {
  it('is disabled for shopper contexts', async () => {
    const enabled = await invokableListSkillsTool.isEnabled(
      { context: { userId: '5511999999999' } },
      {}
    );

    expect(enabled).toBe(false);
  });

  it('loads profile skills for operator contexts', async () => {
    const result = await invokableListSkillsTool.invoke(
      {
        context: {
          userId: '5511999999999',
          flags: { canManageSkills: true },
          userProfile: {
            skills: [
              {
                id: 'bundle-offer',
                name: 'Bundle Offer',
                status: 'draft',
                allowedTools: ['get_user_profile'],
                triggers: { keywords: ['bundle'] },
                behavior: { goal: 'Lead with bundles.', doRules: [], dontRules: [] },
                priority: 50,
              },
            ],
          },
        },
      },
      JSON.stringify({})
    );

    expect(result.success).toBe(true);
    expect((result.data as { skills: Array<{ id: string }> }).skills[0]?.id).toBe('bundle-offer');
  });

  it('keeps schema-valid but validator-invalid stored skills visible to operators', async () => {
    const result = await invokableListSkillsTool.invoke(
      {
        context: {
          userId: '5511999999999',
          flags: { canManageSkills: true },
          userProfile: {
            skills: [
              {
                id: 'legacy-invalid-skill',
                name: 'Legacy Invalid Skill',
                status: 'published',
                allowedTools: ['list_skills'],
                triggers: { keywords: ['bundle'] },
                behavior: { goal: 'Legacy behavior.', doRules: [], dontRules: [] },
                priority: 50,
              },
            ],
          },
        },
      },
      JSON.stringify({})
    );

    expect(result.success).toBe(true);
    expect((result.data as { skills: Array<{ id: string; allowedTools: string[] }> }).skills).toEqual([
      expect.objectContaining({
        id: 'legacy-invalid-skill',
        allowedTools: ['list_skills'],
      }),
    ]);
  });
});
