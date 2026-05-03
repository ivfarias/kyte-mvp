import { describe, expect, it } from 'vitest';

import { asDate, mergeUserProfile, remoteToUserProfile } from '../../../shared/mappers/userProfile.js';
import type { UserProfile } from '../../../shared/types/UserProfile.js';

const buildProfile = (overrides: Partial<UserProfile> = {}): UserProfile => {
  const baseDate = new Date('2024-01-01T00:00:00.000Z');
  return {
    _id: '15551234567',
    aid: '15551234567',
    uid: '15551234567',
    wid: '15551234567',
    active: true,
    kyte_user: false,
    creationDate: baseDate,
    updatedAt: baseDate,
    progress: {},
    ...overrides,
  };
};

describe('normalizeEpochValue tier boundaries', () => {
  // Tier: nanoseconds (>= 1e18) — divide by 1_000_000
  it('converts nanosecond timestamps to milliseconds', () => {
    const nanos = 1_700_000_000_000_000_000;
    const result = asDate(nanos);
    expect(result?.getTime()).toBe(1_700_000_000_000);
  });

  it('converts nanosecond timestamps at the 1e18 boundary', () => {
    // 1e18 is in the nanosecond tier (>= 1e18) → divide by 1_000_000
    const nanos = 1e18;
    const result = asDate(nanos);
    expect(result?.getTime()).toBe(1e12);
  });

  // Tier: microseconds (>= 1e15 and < 1e18) — divide by 1_000
  it('converts microsecond timestamps to milliseconds', () => {
    // 1_700_000_000_000_000 is in [1e15, 1e18) → divide by 1_000 → 1_700_000_000_000
    const micros = 1_700_000_000_000_000;
    const result = asDate(micros);
    expect(result?.getTime()).toBe(1_700_000_000_000);
  });

  it('converts microseconds near the 1e15 lower bound', () => {
    // 1_100_000_000_000_000 is in [1e15, 1e18) → divide by 1_000 → 1_100_000_000_000
    const micros = 1_100_000_000_000_000;
    const result = asDate(micros);
    expect(result?.getTime()).toBe(1_100_000_000_000);
  });

  // Tier: milliseconds (>= 1e12 and < 1e15) — pass through
  it('passes millisecond timestamps through unchanged', () => {
    const millis = 1_700_000_000_000;
    const result = asDate(millis);
    expect(result?.getTime()).toBe(1_700_000_000_000);
  });

  it('converts millisecond timestamps at the 1e12 boundary', () => {
    const millis = 1e12;
    const result = asDate(millis);
    expect(result?.getTime()).toBe(1e12);
  });

  // Tier: seconds (>= 1e9) — multiply by 1_000
  it('converts second timestamps to milliseconds', () => {
    const secs = 1_700_000_000;
    const result = asDate(secs);
    expect(result?.getTime()).toBe(1_700_000_000_000);
  });

  it('converts second timestamps at the 1e9 boundary', () => {
    const secs = 1e9;
    const result = asDate(secs);
    expect(result?.getTime()).toBe(1_000_000_000_000);
  });

  it('treats values just below 1e9 as seconds below 1e9', () => {
    const secs = 9.999_999_99e8;
    const result = asDate(secs);
    expect(result?.getTime()).toBe(999_999_999_000);
  });

  // Tier: seconds < 1e9 (>= 1e5) — multiply by 1_000
  it('converts low-second timestamps to milliseconds via 1e5 tier', () => {
    // 86_400_000 seconds = ~1972-12-02; this exercises the 1e5 tier
    const secs = 86_400_000;
    const result = asDate(secs);
    expect(result?.getTime()).toBe(86_400_000_000);
  });

  it('converts at the 1e5 lower-second boundary', () => {
    const secs = 1e5;
    const result = asDate(secs);
    expect(result?.getTime()).toBe(100_000_000);
  });

  it('treats values just below 1e5 as already-millisecond', () => {
    const millis = 99_999;
    const result = asDate(millis);
    expect(result?.getTime()).toBe(99_999);
  });

  // Edge cases
  it('returns 0 for zero', () => {
    const result = asDate(0);
    expect(result?.getTime()).toBe(0);
  });

  it('returns undefined for non-finite values', () => {
    expect(asDate(Infinity)).toBeUndefined();
    expect(asDate(-Infinity)).toBeUndefined();
    expect(asDate(NaN)).toBeUndefined();
  });

  it('handles negative epoch values across all tiers', () => {
    expect(asDate(-1_700_000_000_000_000_000)?.getTime()).toBe(-1_700_000_000_000);
    expect(asDate(-1_700_000_000_000)?.getTime()).toBe(-1_700_000_000_000);
    expect(asDate(-1_700_000_000)?.getTime()).toBe(-1_700_000_000_000);
  });
});

describe('userProfile mapper date parsing', () => {
  it('parses millisecond timestamps represented as strings', () => {
    const iso = '2023-11-18T12:00:00.000Z';
    const timestamp = Date.parse(iso);
    const result = asDate(String(timestamp));

    expect(result).toBeInstanceOf(Date);
    expect(result?.toISOString()).toBe(iso);
  });

  it('parses second-based timestamps represented as strings', () => {
    const seconds = 1_700_000_000;
    const result = asDate(String(seconds));

    expect(result).toBeInstanceOf(Date);
    expect(result?.getTime()).toBe(seconds * 1000);
  });

  it('keeps parsed creationDate when building the user profile', () => {
    const creationSeconds = 1_700_000_000;
    const updatedMillis = 1_700_000_500_000;

    const profile = remoteToUserProfile(
      '+15551234567',
      { aid: 'aid', uid: 'uid', wid: 'wid' },
      {
        creationDate: String(creationSeconds),
        updatedAt: String(updatedMillis),
      }
    );

    expect(profile.creationDate.getTime()).toBe(creationSeconds * 1000);
    expect(profile.updatedAt.getTime()).toBe(updatedMillis);
  });

  it('maps profiling, business, and meta fields from remote payload', () => {
    const profile = remoteToUserProfile(
      '+15551234567',
      { aid: 'aid', uid: 'uid', wid: 'wid' },
      {
        profiling: {
          answers: [
            {
              stepId: 'question-1',
              selectedOptions: [{ id: 'comidas', label: 'Comidas' }],
            },
          ],
          isICP: true,
          tier: 'grow',
        },
        preferences: {
          userLocation: {
            city: 'Curitiba',
            country: 'BR',
          },
        },
        business: {
          category: 'comidas',
          service_channels: ['whatsapp', 'website'],
          pain_points: ['ponto-1', 'ponto-2', 'ponto-3', 'ponto-4'],
        },
        meta: {
          onboarding_acknowledged: true,
          onboarding_acknowledged_at: '2026-02-20T10:00:00.000Z',
          last_memory_written_at: '2026-02-25T10:00:00.000Z',
        },
        progress: {
          onboarding_answers: {
            business_type: 'Restaurante',
          },
          onboarding_step: 'question-2',
          onboarding_completed: true,
        },
      }
    );

    expect(profile.profiling?.answers).toHaveLength(1);
    expect(profile.profiling?.tier).toBe('grow');
    expect(profile.business?.category).toBe('comidas');
    expect(profile.business?.service_channels).toEqual(['whatsapp', 'website']);
    // pain_points has 4 items in payload; mergeBoundedStringArrays caps at 3
    expect(profile.business?.pain_points).toEqual(['ponto-1', 'ponto-2', 'ponto-3']);
    expect(profile.meta?.onboarding_acknowledged).toBe(true);
    expect(profile.meta?.last_memory_written_at).toBeInstanceOf(Date);
    expect((profile.preferences?.userLocation as Record<string, unknown> | undefined)?.city).toBe('Curitiba');
    expect(profile.progress?.onboarding_answers).toEqual({ business_type: 'Restaurante' });
    expect(profile.progress?.onboarding_step).toBe('question-2');
    expect(profile.progress?.onboarding_completed).toBe(true);
  });

  it('maps top-level skills from the remote payload', () => {
    const profile = remoteToUserProfile(
      '+15551234567',
      { aid: 'aid', uid: 'uid', wid: 'wid' },
      {
        skills: [
          {
            id: 'bundle-offer',
            name: 'Bundle Offer',
            status: 'draft',
            allowedTools: ['get_user_profile'],
            triggers: { keywords: ['bundle'] },
            behavior: {
              goal: 'Lead with bundles first.',
              doRules: ['Offer complementary bundles first.'],
              dontRules: ['Do not invent prices.'],
            },
            priority: 50,
          },
        ],
      }
    );

    expect(profile.skills).toEqual([
      expect.objectContaining({
        id: 'bundle-offer',
        status: 'draft',
      }),
    ]);
  });

  it('preserves an explicit empty skills array from the remote payload', () => {
    const profile = remoteToUserProfile(
      '+15551234567',
      { aid: 'aid', uid: 'uid', wid: 'wid' },
      {
        skills: [],
      }
    );

    expect(profile.skills).toEqual([]);
  });

  it('maps conversationState and lastResponseId from the remote session payload', () => {
    const profile = remoteToUserProfile(
      '+15551234567',
      { aid: 'aid', uid: 'uid', wid: 'wid' },
      {
        session: {
          sessionId: 'session-1',
          userId: 'wid-1',
          lastResponseId: 'resp_old_should_not_roundtrip',
          conversationState: {
            activeWorkflow: 'kyte_connect',
            pendingUserIntent: 'quero ativar pagamento online',
            awaitingField: 'email',
            postConnectFeature: 'online_payment',
            lastToolOutcome: {
              tool: 'connect_kyte_account',
              status: 'success',
              summary: 'login link sent',
              at: '2026-03-27T10:00:00.000Z',
            },
          },
        },
      }
    );

    expect(profile.session).toEqual({
      sessionId: 'session-1',
      userId: 'wid-1',
      lastResponseId: 'resp_old_should_not_roundtrip',
      conversationState: {
        activeWorkflow: 'kyte_connect',
        pendingUserIntent: 'quero ativar pagamento online',
        awaitingField: 'email',
        postConnectFeature: 'online_payment',
        lastToolOutcome: {
          tool: 'connect_kyte_account',
          status: 'success',
          summary: 'login link sent',
          at: '2026-03-27T10:00:00.000Z',
        },
      },
      lastTraceId: undefined,
      lastRunId: undefined,
      lastMessageAt: undefined,
    });
  });

  it('maps snake_case remote subscription payloads onto the profile subscription', () => {
    const profile = remoteToUserProfile(
      '+15551234567',
      { aid: 'aid', uid: 'uid', wid: 'wid' },
      {
        active: true,
        kyte_user: true,
        subscription: {
          plan: 'grow',
          status: 'trial',
          buy_date: '2026-03-30T17:45:10.283000',
          end_date: '2026-04-06T13:30:47.218000',
          tolerance_date: '2026-04-06T13:30:47.218000',
        },
      }
    );

    expect(profile.subscription).toEqual({
      plan: 'grow',
      status: 'trial',
      buyDate: '2026-03-30T17:45:10.283000',
      endDate: '2026-04-06T13:30:47.218000',
      toleranceDate: '2026-04-06T13:30:47.218000',
    });
  });

  it('normalizes aliased remote subscription values onto the canonical profile subscription', () => {
    const profile = remoteToUserProfile(
      '+15551234567',
      { aid: 'aid', uid: 'uid', wid: 'wid' },
      {
        active: true,
        kyte_user: true,
        subscription: {
          plan: 'complete',
          status: 'active',
        },
      }
    );

    expect(profile.subscription).toEqual({
      plan: 'prime',
      status: 'paid',
    });
  });
});

describe('mergeUserProfile identity handling', () => {
  it('persists Kyte identifiers when provided by updates', () => {
    const base = buildProfile();
    const merged = mergeUserProfile(base, {
      aid: 'aid-real',
      uid: 'uid-real',
      kyte_user: true,
    });

    expect(merged.aid).toBe('aid-real');
    expect(merged.uid).toBe('uid-real');
    expect(merged.wid).toBe(base.wid);
  });

  it('prevents reverting persisted Kyte identifiers back to wid', () => {
    const base = buildProfile({
      aid: 'aid-real',
      uid: 'uid-real',
      kyte_user: true,
    });

    const merged = mergeUserProfile(base, {
      aid: base.wid,
      uid: base.wid,
    });

    expect(merged.aid).toBe('aid-real');
    expect(merged.uid).toBe('uid-real');
    expect(merged.wid).toBe(base.wid);
  });

  it('preserves skills across profile merges', () => {
    const base = buildProfile({
      skills: [
        {
          id: 'bundle-offer',
          name: 'Bundle Offer',
          status: 'published',
          allowedTools: ['get_user_profile'],
          triggers: { keywords: ['bundle'] },
          behavior: {
            goal: 'Lead with bundles first.',
            doRules: ['Offer complementary bundles first.'],
            dontRules: ['Do not invent prices.'],
          },
          priority: 80,
        },
      ],
    });

    const merged = mergeUserProfile(base, {
      kyte_user: true,
    });

    expect(merged.skills).toEqual(base.skills);
  });

  it('merges conversationState into the session while preserving lastResponseId', () => {
    const base = buildProfile({
      session: {
        sessionId: 'session-1',
        userId: 'wid-1',
        lastResponseId: 'resp_preserved',
      },
    });

    const merged = mergeUserProfile(base, {
      session: {
        conversationState: {
          activeWorkflow: 'kyte_connect',
          pendingUserIntent: 'quero ativar pagamento online',
          awaitingField: 'email',
          postConnectFeature: null,
          lastToolOutcome: null,
        },
      },
    });

    expect(merged.session).toEqual({
      sessionId: 'session-1',
      userId: 'wid-1',
      lastResponseId: 'resp_preserved',
      conversationState: {
        activeWorkflow: 'kyte_connect',
        pendingUserIntent: 'quero ativar pagamento online',
        awaitingField: 'email',
        postConnectFeature: null,
        lastToolOutcome: null,
      },
    });
  });
});
