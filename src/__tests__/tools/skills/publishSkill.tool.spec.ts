import { describe, expect, it, vi } from 'vitest';

import { publishSkillTool } from '../../../tools/skills/publishSkill.tool.js';

type PublishSkillInvoker = {
  invoke: (
    input: { context: Record<string, unknown> },
    rawParams: string
  ) => Promise<Record<string, unknown>>;
};

const invokablePublishSkillTool = publishSkillTool as unknown as PublishSkillInvoker;

describe('publishSkillTool', () => {
  it('publishes an existing draft skill through the user profile service', async () => {
    const userProfileService = {
      updateUserProfile: vi.fn().mockResolvedValue({
        skills: [{ id: 'bundle-offer', status: 'published' }],
      }),
    };

    const result = await invokablePublishSkillTool.invoke(
      {
        context: {
          userId: '5511999999999',
          metadata: { canManageSkills: true },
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
      expect.objectContaining({
        skills: [
          expect.objectContaining({
            id: 'bundle-offer',
            status: 'published',
          }),
        ],
      }),
      expect.objectContaining({
        existingProfile: expect.any(Object),
      })
    );
  });
});
