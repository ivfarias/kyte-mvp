import { describe, expect, it } from 'vitest';

import { testSkillDraftTool } from '../../../tools/skills/testSkillDraft.tool.js';

type TestSkillDraftInvoker = {
  invoke: (
    input: { context: Record<string, unknown> },
    rawParams: string
  ) => Promise<Record<string, unknown>>;
};

const invokableTestSkillDraftTool = testSkillDraftTool as unknown as TestSkillDraftInvoker;

describe('testSkillDraftTool', () => {
  it('builds a preview contract for a matching draft skill', async () => {
    const result = await invokableTestSkillDraftTool.invoke(
      {
        context: {
          userId: '5511999999999',
          flags: { canManageSkills: true },
        },
      },
      JSON.stringify({
        message: 'quero uma oferta bundle',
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
    expect((result.data as { preview: string }).preview).toContain('skill_id=bundle-offer');
  });

  it('includes operator authoring guidance in preview when operator access is enabled', async () => {
    const result = await invokableTestSkillDraftTool.invoke(
      {
        context: {
          userId: '5511999999999',
          flags: { canManageSkills: true },
        },
      },
      JSON.stringify({
        message: 'crie uma skill para lembrar meus clientes',
        skill: {
          id: 'followup-skill',
          name: 'Follow-up Skill',
          status: 'draft',
          allowedTools: ['schedule_reminder'],
          triggers: { keywords: ['clientes'] },
          behavior: {
            goal: 'Follow up with clients.',
            doRules: [],
            dontRules: [],
            allowedTools: null,
            rules: null,
          },
        },
      })
    );

    expect(result.success).toBe(true);
    expect((result.data as { preview: string }).preview).toContain('skill_id=operator_skill_authoring');
    // The preview includes the user skill policy mandate (sandbox, guardrails, etc.)
    // not the old skill_rule= format
    expect((result.data as { preview: string }).preview).toContain(
      'applies_when=user-authored skill is active'
    );
  });
});
