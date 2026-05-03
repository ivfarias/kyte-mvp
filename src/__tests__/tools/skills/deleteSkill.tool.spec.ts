import { describe, expect, it, vi } from 'vitest';

import { deleteSkillTool } from '../../../tools/skills/deleteSkill.tool.js';

type DeleteSkillInvoker = {
  invoke: (
    input: { context: Record<string, unknown> },
    rawParams: string
  ) => Promise<Record<string, unknown>>;
};

const invokableDeleteSkillTool = deleteSkillTool as unknown as DeleteSkillInvoker;

describe('deleteSkillTool', () => {
  it('removes an existing skill from the user profile', async () => {
    const userProfileService = {
      updateUserProfile: vi.fn().mockResolvedValue({
        skills: [],
      }),
    };

    const result = await invokableDeleteSkillTool.invoke(
      {
        context: {
          userId: '5511999999999',
          flags: { canManageSkills: true },
          userProfileService,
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
      JSON.stringify({ id: 'bundle-offer' })
    );

    expect(result.success).toBe(true);
    expect(userProfileService.updateUserProfile).toHaveBeenCalledWith(
      '5511999999999',
      expect.objectContaining({ skills: [] }),
      expect.objectContaining({
        existingProfile: expect.any(Object),
      })
    );
  });
});
