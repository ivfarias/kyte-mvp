import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PortfolioAgent } from '../agents/PortfolioAgent.js';
import type { UserProfile } from '../shared/types/UserProfile.js';

describe('PortfolioAgent.preparePortfolioSession', () => {
  let agent: PortfolioAgent;
  let userProfileService: {
    ensureSessionId: ReturnType<typeof vi.fn>;
    loadConversationThread: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    userProfileService = {
      ensureSessionId: vi.fn().mockResolvedValue('sid-1'),
      loadConversationThread: vi.fn().mockResolvedValue([]),
    };

    agent = new PortfolioAgent(userProfileService as any, {
      getByUserDetailed: vi.fn().mockResolvedValue([]),
    } as any);
  });

  it('uses the bootstrap-updated profile for same-turn agent context and memory assembly', async () => {
    const userId = '5511991604758';
    const baseProfile: UserProfile = {
      _id: 'profile-1',
      aid: 'acct12345',
      uid: 'user_12345',
      wid: userId,
      active: true,
      kyte_user: false,
      creationDate: new Date('2026-04-01T10:00:00.000Z'),
      updatedAt: new Date('2026-04-01T10:00:00.000Z'),
      preferences: {},
    };

    const bootstrappedProfile: UserProfile = {
      ...baseProfile,
      business: {
        category: 'comidas',
      },
    };

    (agent as any).fetchRecentProfileLtm = vi.fn().mockResolvedValue([]);
    (agent as any).onboardingBootstrapPolicy = {
      apply: vi.fn().mockResolvedValue({
        profile: bootstrappedProfile,
        systemInstruction: null,
      }),
    };

    let capturedContext: any;
    (agent as any).ensureRuntimeArtifacts = vi.fn().mockImplementation(async (ctx) => {
      capturedContext = ctx;
      return {
        turnAnalysis: {
          kyteFeatureGate: null,
        },
        runtimeSelection: {
          activeBundles: ['core'],
          exposedToolNames: ['update_user_profile'],
          resolvedSkills: [],
          policyFlags: {
            requiresToolProof: false,
            requiresCapabilityEvidence: false,
            requiresMixedIntentClarification: false,
            requiresAuthContinuation: false,
          },
          deterministicRenderer: 'none',
          promptSource: 'local_shell',
        },
      };
    });

    const prepared = await (agent as any).preparePortfolioSession({
      message: 'Oi, Kai!',
      userId,
      userProfile: baseProfile,
      languagePreference: 'pt-BR',
    });

    expect(capturedContext.userProfile.business?.category).toBe('comidas');
    expect(prepared.agentContext.userProfile.business?.category).toBe('comidas');
    expect(prepared.memoryLiteral).toContain('comidas');
  });
});
