import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { memoryApiClient } from '../../../infrastructure/external/clients/memory/MemoryApiClient.js';
import { updateUserProfileTool } from '../../../tools/profile/updateUserProfile.tool.js';

type UpdateUserProfileInvokeResult = {
  success: boolean;
  error?: string;
};

type UpdateUserProfileToolInvoker = {
  invoke: (
    args: { context: Record<string, unknown> },
    rawParams: string
  ) => Promise<UpdateUserProfileInvokeResult>;
};

const invokableUpdateUserProfileTool = updateUserProfileTool as unknown as UpdateUserProfileToolInvoker;

describe('update_user_profile tool', () => {
  const userId = '5511999999999';

  const invoke = async (params: Record<string, unknown>, context: Record<string, unknown>) => {
    return invokableUpdateUserProfileTool.invoke({ context }, JSON.stringify(params));
  };

  beforeEach(() => {
    vi.useRealTimers();
    vi.spyOn(memoryApiClient, 'getSTM').mockResolvedValue({
      session_id: 'session-1',
      aid: userId,
      uid: userId,
      wid: userId,
      slots: {},
    });
    vi.spyOn(memoryApiClient, 'putSTM').mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('merges completed steps and updates VGF progress via updateUserProfile', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-02-26T12:00:00.000Z'));

    const userProfileService = {
      getUserProfile: vi.fn().mockResolvedValue({
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-1' },
        progress: {
          vgf: {
            level: 1,
            completed_steps: ['registrar_vendas_diarias'],
            last_updated: '2026-02-20T00:00:00.000Z',
          },
        },
      }),
      ensureSessionId: vi.fn().mockResolvedValue('session-1'),
      updateUserProfile: vi.fn().mockResolvedValue({
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-1' },
        meta: { last_memory_written_at: '2026-02-26T12:00:00.000Z' },
      }),
    };

    const result = await invoke(
      {
        vgf_level: null,
        completed_steps: ['manter_estoque_atualizado', 'registrar_vendas_diarias'],
        business_insight: null,
      },
      { userId, userProfileService }
    );

    expect(userProfileService.updateUserProfile).toHaveBeenCalledWith(
      userId,
      expect.objectContaining({
        progress: expect.objectContaining({
          vgf: {
            level: 1,
            completed_steps: ['registrar_vendas_diarias', 'manter_estoque_atualizado'],
            last_updated: '2026-02-26T12:00:00.000Z',
          },
        }),
        meta: expect.objectContaining({
          last_memory_written_at: '2026-02-26T12:00:00.000Z',
        }),
      }),
      expect.objectContaining({
        existingProfile: expect.anything(),
      })
    );

    expect(memoryApiClient.putSTM).toHaveBeenCalledWith(
      expect.objectContaining({
        session_id: 'session-1',
        slots: expect.objectContaining({ memory_written: true }),
      })
    );

    expect(result.success).toBe(true);
  });

  it('stores business insight and structured business fields', async () => {
    const userProfileService = {
      getUserProfile: vi.fn().mockResolvedValue({
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-1' },
        preferences: {
          language: 'pt-BR',
        },
      }),
      ensureSessionId: vi.fn().mockResolvedValue('session-1'),
      updateUserProfile: vi.fn().mockResolvedValue({
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-1' },
        meta: { last_memory_written_at: new Date().toISOString() },
      }),
    };

    const result = await invoke(
      {
        vgf_level: null,
        completed_steps: null,
        business_insight: 'Cliente vende mais no final de semana.',
        business: {
          city: 'São Paulo',
          pain_points: ['Falta de tempo', 'Baixa recorrência'],
        },
      },
      { userId, userProfileService }
    );

    expect(userProfileService.updateUserProfile).toHaveBeenCalledWith(
      userId,
      expect.objectContaining({
        preferences: {
          language: 'pt-BR',
          businessInsight: 'Cliente vende mais no final de semana.',
        },
        business: {
          city: 'São Paulo',
          pain_points: ['Falta de tempo', 'Baixa recorrência'],
        },
      }),
      expect.objectContaining({
        existingProfile: expect.anything(),
      })
    );

    expect(result.success).toBe(true);
  });

  it('returns service unavailable when UserProfileService is missing', async () => {
    const result = await invoke({ vgf_level: 1, completed_steps: null, business_insight: null }, { userId });

    expect(result.success).toBe(false);
    expect(result.error).toBe('SERVICE_UNAVAILABLE');
  });

  it('stores onboarding answers and clinic-compatible profiling entries', async () => {
    const userProfileService = {
      getUserProfile: vi.fn().mockResolvedValue({
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-1' },
        progress: {
          onboarding_answers: {
            business_type: 'comidas',
          },
        },
        profiling: {
          answers: [
            {
              stepId: 'question-1',
              selectedOptions: [{ id: 'comidas', label: 'Comidas' }],
            },
          ],
        },
      }),
      ensureSessionId: vi.fn().mockResolvedValue('session-1'),
      updateUserProfile: vi.fn().mockResolvedValue({
        aid: userId,
        uid: userId,
        wid: userId,
        session: { sessionId: 'session-1' },
        meta: { last_memory_written_at: new Date().toISOString() },
      }),
    };

    const result = await invoke(
      {
        vgf_level: null,
        completed_steps: null,
        business_insight: null,
        onboarding: {
          service_channels: ['whatsapp', 'website'],
          registration_status: 'cnpj',
          revenue_tier: '7k-30k',
          main_challenge: 'Baixa conversão',
        },
      },
      { userId, userProfileService }
    );

    expect(userProfileService.updateUserProfile).toHaveBeenCalledWith(
      userId,
      expect.objectContaining({
        progress: expect.objectContaining({
          onboarding_answers: expect.objectContaining({
            business_type: 'comidas',
            service_channels: 'whatsapp, website',
            registration_status: 'cnpj',
            revenue_tier: '7k-30k',
            main_challenge: 'Baixa conversão',
          }),
          onboarding_step: 'completed',
          onboarding_completed: true,
        }),
        business: expect.objectContaining({
          service_channels: ['whatsapp', 'website'],
          registration_status: 'cnpj',
          revenue_tier: '7k-30k',
          pain_points: ['Baixa conversão'],
        }),
        profiling: expect.objectContaining({
          answers: expect.arrayContaining([
            expect.objectContaining({ stepId: 'question-2' }),
            expect.objectContaining({ stepId: 'question-3' }),
            expect.objectContaining({ stepId: 'question-4' }),
          ]),
        }),
        meta: expect.objectContaining({
          last_memory_written_at: expect.any(String),
        }),
      }),
      expect.objectContaining({
        existingProfile: expect.anything(),
      })
    );

    expect(result.success).toBe(true);
  });

  it('does NOT update last_memory_written_at when only profiling changes (no onboarding answers, no business, no vgf, no insight)', async () => {
    // Profile already has all onboarding answers completed
    const existingProfile = {
      aid: userId,
      uid: userId,
      wid: userId,
      session: { sessionId: 'session-1' },
      progress: {
        vgf: { level: 1, completed_steps: [] },
        onboarding_answers: {
          business_type: 'comidas',
          service_channels: 'whatsapp',
          registration_status: 'cnpj',
          revenue_tier: '7k-30k',
          main_challenge: 'Falta de tempo',
        },
        onboarding_step: 'completed',
        onboarding_completed: true,
      },
      profiling: {
        answers: [
          { stepId: 'question-1', selectedOptions: [{ id: 'comidas', label: 'Comidas' }] },
          { stepId: 'question-2', selectedOptions: [{ id: 'whatsapp', label: 'WhatsApp' }] },
          { stepId: 'question-3', selectedOptions: [{ id: 'cnpj', label: 'CNPJ' }] },
          { stepId: 'question-4', selectedOptions: [{ id: '7k-30k', label: '7k-30k' }] },
        ],
        isICP: true,
        tier: 'premium',
      },
      meta: {
        last_memory_written_at: '2026-02-01T00:00:00.000Z',
      },
    };

    const userProfileService = {
      getUserProfile: vi.fn().mockResolvedValue(existingProfile),
      ensureSessionId: vi.fn().mockResolvedValue('session-1'),
      updateUserProfile: vi.fn().mockResolvedValue({
        ...existingProfile,
        profiling: { ...existingProfile.profiling, isICP: false },
      }),
    };

    const result = await invoke(
      {
        vgf_level: null,
        completed_steps: null,
        business_insight: null,
        onboarding: {
          // Submit the SAME values already in the profile — no actual answer content changes
          // normalizeOnboardingUpdate returns onboardingUpdate (passes L207 check)
          // but hasAnyAnswerChange would be false since values match existing
          business_type: 'comidas',
          service_channels: ['whatsapp'],
          registration_status: 'cnpj',
          revenue_tier: '7k-30k',
        },
      },
      { userId, userProfileService }
    );

    expect(result.success).toBe(true);

    // Key assertion: last_memory_written_at must NOT be in the updates
    // when only profiling changed (same answer values re-submitted) without any
    // meaningful onboarding answers, business, vgf, or insight change
    const updateCall = userProfileService.updateUserProfile.mock.calls[0];
    const updates = updateCall[1] as Record<string, unknown>;
    expect(updates).not.toHaveProperty('meta');
  });
});
