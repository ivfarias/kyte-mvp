import { describe, expect, it, vi } from 'vitest';

import { getUserProfileTool } from '../../../tools/profile/userProfile.tool.js';

type GetUserProfileToolInvoker = {
  isEnabled: (
    runContext: { context: Record<string, unknown> },
    params: Record<string, unknown>
  ) => Promise<boolean>;
  invoke: (
    runContext: { context: Record<string, unknown> },
    rawParams: string
  ) => Promise<{ success: boolean }>;
};

const invokableGetUserProfileTool = getUserProfileTool as unknown as GetUserProfileToolInvoker;

describe('get_user_profile tool', () => {
  it('is disabled when the run context already has a userProfile', async () => {
    const enabled = await invokableGetUserProfileTool.isEnabled(
      { context: { userId: '5511999999999', userProfile: { aid: 'aid-1' } } },
      {}
    );

    expect(enabled).toBe(false);
  });

  it('is enabled when the run context does not have a userProfile', async () => {
    const enabled = await invokableGetUserProfileTool.isEnabled(
      { context: { userId: '5511999999999' } },
      {}
    );

    expect(enabled).toBe(true);
  });

  it('fetches the profile when executed without a hydrated userProfile in context', async () => {
    const userProfileService = {
      getUserProfile: vi.fn().mockResolvedValue({ aid: 'aid-1' }),
    };

    const result = await invokableGetUserProfileTool.invoke(
      {
        context: {
          userId: '5511999999999',
          userProfileService,
        },
      },
      JSON.stringify({})
    );

    expect(userProfileService.getUserProfile).toHaveBeenCalledWith('5511999999999', undefined);
    expect(result.success).toBe(true);
  });
});
