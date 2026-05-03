import { describe, expect, it } from 'vitest';

import {
  buildOnboardingStatus,
  extractOnboardingAnswersFromProfile,
  mapClinicProfileToBusiness,
} from '../../../shared/utils/ClinicProfileMapper.js';
import type { UserProfile } from '../../../shared/types/UserProfile.js';

function buildProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  const now = new Date('2026-02-20T00:00:00.000Z');
  return {
    _id: 'user-1',
    aid: 'aid-1',
    uid: 'uid-1',
    wid: 'wid-1',
    active: true,
    kyte_user: false,
    creationDate: now,
    updatedAt: now,
    profiling: {
      answers: [
        {
          stepId: 'question-1',
          selectedOptions: [{ id: 'comidas', label: 'Comidas' }],
        },
        {
          stepId: 'question-2',
          selectedOptions: [
            { id: 'whatsapp', label: 'WhatsApp' },
            { id: 'website', label: 'Website' },
          ],
        },
        {
          stepId: 'question-3',
          selectedOptions: [{ id: 'cnpj', label: 'CNPJ' }],
        },
        {
          stepId: 'question-4',
          selectedOptions: [{ id: '7k-30k', label: '7k-30k' }],
        },
      ],
      isICP: true,
      tier: 'grow',
    },
    preferences: {
      businessName: 'Loja Exemplo',
      businessDescription: 'Venda de marmitas',
      userLocation: { city: 'São Paulo' } as UserProfile['preferences']['userLocation'],
    },
    ...(overrides ?? {}),
  };
}

describe('ClinicProfileMapper', () => {
  it('maps clinic profiling answers into bounded business profile fields', () => {
    const profile = buildProfile({
      diagnostics: {
        tiles: {
          tile1: {
            problems: [
              { problem: 'Baixa visibilidade online' },
              { problem: 'Baixa recorrência de clientes' },
            ],
            actions: [{ actionSlug: 'improve-whatsapp-catalog' }],
          },
          tile2: {
            problems: [{ problem: 'Atendimento demorado' }],
            actions: [{ actionSlug: 'set-service-scripts' }],
          },
          tile3: {
            problems: [{ problem: 'Conversão baixa' }],
            actions: [{ actionSlug: 'improve-upsell-offers' }],
          },
        },
      } as UserProfile['diagnostics'],
    });

    const business = mapClinicProfileToBusiness(profile);

    expect(business).toEqual({
      category: 'comidas',
      service_channels: ['whatsapp', 'website'],
      revenue_tier: '7k-30k',
      city: 'São Paulo',
      registration_status: 'cnpj',
      pain_points: [
        'Baixa visibilidade online',
        'Baixa recorrência de clientes',
        'Atendimento demorado',
      ],
      kyte_features_used: [
        'improve-whatsapp-catalog',
        'set-service-scripts',
        'improve-upsell-offers',
      ],
      business_name: 'Loja Exemplo',
      business_description: 'Venda de marmitas',
      seeded_from_clinic: true,
    });
  });

  it('returns undefined when profiling answers are missing', () => {
    const business = mapClinicProfileToBusiness(
      buildProfile({ profiling: undefined })
    );

    expect(business).toBeUndefined();
  });

  it('returns undefined when profiling answers have non-clinic step IDs', () => {
    const profile = buildProfile({
      profiling: {
        answers: [
          { stepId: 'custom-step-1', selectedOptions: [{ id: 'foo', label: 'Foo' }] },
          { stepId: 'custom-step-2', selectedOptions: [{ id: 'bar', label: 'Bar' }] },
        ],
      },
    });

    expect(mapClinicProfileToBusiness(profile)).toBeUndefined();
  });

  it('maps partial clinic answers (only category) with seeded_from_clinic true', () => {
    const profile = buildProfile({
      profiling: {
        answers: [
          { stepId: 'question-1', selectedOptions: [{ id: 'comidas', label: 'Comidas' }] },
        ],
      },
    });

    const business = mapClinicProfileToBusiness(profile);

    expect(business).toBeDefined();
    expect(business?.seeded_from_clinic).toBe(true);
    expect(business?.category).toBe('comidas');
    expect(business?.service_channels).toBeUndefined();
    expect(business?.registration_status).toBeUndefined();
    expect(business?.revenue_tier).toBeUndefined();
  });

  it('returns undefined when clinic step IDs have empty selectedOptions', () => {
    const profile = buildProfile({
      profiling: {
        answers: [
          { stepId: 'question-1', selectedOptions: [] },
          { stepId: 'question-2', selectedOptions: [] },
          { stepId: 'question-3', selectedOptions: [] },
          { stepId: 'question-4', selectedOptions: [] },
        ],
      },
    });

    expect(mapClinicProfileToBusiness(profile)).toBeUndefined();
  });

  it('extracts legacy onboarding answers from progress when available', () => {
    const profile = buildProfile({
      progress: {
        onboarding_answers: {
          business_type: 'Padaria artesanal',
          main_challenge: 'Controle de custos',
          six_month_goal: 'Dobrar faturamento',
        },
      },
    });

    const answers = extractOnboardingAnswersFromProfile(profile);

    expect(answers).toEqual({
      business_type: 'Padaria artesanal',
      revenue_tier: 'Dobrar faturamento',
      main_challenge: 'Controle de custos',
      six_month_goal: 'Dobrar faturamento',
      service_channels: 'WhatsApp, Website',
      registration_status: 'CNPJ',
    });
  });

  it('derives onboarding answers from clinic profiling and business data', () => {
    const profile = buildProfile({
      business: {
        pain_points: ['Baixa conversão'],
      },
      progress: {},
    });

    const answers = extractOnboardingAnswersFromProfile(profile);

    expect(answers).toEqual({
      business_type: 'Comidas',
      service_channels: 'WhatsApp, Website',
      registration_status: 'CNPJ',
      revenue_tier: '7k-30k',
      six_month_goal: '7k-30k',
      main_challenge: 'Baixa conversão',
    });
  });

  it('computes onboarding completion based on required answers', () => {
    const complete = buildOnboardingStatus(buildProfile());
    expect(complete.completed).toBe(true);
    expect(complete.missingRequired).toEqual([]);

    const incomplete = buildOnboardingStatus(
      buildProfile({
        profiling: {
          answers: [
            {
              stepId: 'question-1',
              selectedOptions: [{ id: 'comidas', label: 'Comidas' }],
            },
          ],
        },
      })
    );
    expect(incomplete.completed).toBe(false);
    expect(incomplete.missingRequired).toEqual([
      'service_channels',
      'registration_status',
      'revenue_tier',
    ]);
  });
});
