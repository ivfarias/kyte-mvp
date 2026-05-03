import type { BusinessProfile, ProfilingAnswer, UserProfile } from '../types/UserProfile.js';
import { asString } from './stringHelpers.js';

const CLINIC_STEP_IDS = {
  category: 'question-1',
  serviceChannels: 'question-2',
  registrationStatus: 'question-3',
  revenueTier: 'question-4',
} as const;

const PAIN_POINTS_MAX = 3;
const FEATURES_MAX = 5;
const LEGACY_ONBOARDING_KEYS = [
  'business_type',
  'service_channels',
  'registration_status',
  'revenue_tier',
  'main_challenge',
  'six_month_goal',
] as const;
const REQUIRED_ONBOARDING_KEYS = ['business_type', 'service_channels', 'registration_status', 'revenue_tier'] as const;

function uniqueBounded(items: unknown[], max: number): string[] {
  const normalized = items
    .map((item) => asString(item))
    .filter((item): item is string => typeof item === 'string');
  return Array.from(new Set(normalized)).slice(0, max);
}

function findAnswerByStepId(answers: ProfilingAnswer[] | undefined, stepId: string): ProfilingAnswer | undefined {
  if (!Array.isArray(answers)) return undefined;
  return answers.find((answer) => asString(answer.stepId) === stepId);
}

function answerOptionIds(answer: ProfilingAnswer | undefined): string[] {
  if (!answer || !Array.isArray(answer.selectedOptions)) return [];
  return uniqueBounded(answer.selectedOptions.map((option) => option?.id), 30);
}

function answerOptionLabels(answer: ProfilingAnswer | undefined): string[] {
  if (!answer || !Array.isArray(answer.selectedOptions)) return [];
  return uniqueBounded(answer.selectedOptions.map((option) => option?.label), 30);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function extractLegacyOnboardingAnswers(profile: UserProfile): Record<string, string> {
  const progress = asRecord(profile.progress);
  const onboardingAnswers = asRecord(progress?.onboarding_answers);
  if (!onboardingAnswers) return {};

  const normalized: Record<string, string> = {};
  for (const key of LEGACY_ONBOARDING_KEYS) {
    const value = asString(onboardingAnswers[key]);
    if (value) {
      normalized[key] = value;
    }
  }
  return normalized;
}

function resolveBusinessName(profile: UserProfile): string | undefined {
  const preferences = profile.preferences ?? {};
  return (
    asString(profile.business?.business_name) ??
    asString(preferences.businessName) ??
    asString(preferences.displayName)
  );
}

function resolveBusinessDescription(profile: UserProfile): string | undefined {
  const preferences = profile.preferences ?? {};
  return (
    asString(profile.business?.business_description) ??
    asString(preferences.businessDescription) ??
    asString(preferences.businessInsight)
  );
}

function resolveCity(profile: UserProfile): string | undefined {
  const location = asRecord(asRecord(profile.preferences)?.userLocation);
  return asString(location?.city ?? profile.business?.city);
}

function extractDiagnosticTiles(profile: UserProfile): Record<string, unknown> | undefined {
  const raw = profile as unknown as Record<string, unknown>;

  const directTiles = raw.tiles;
  if (directTiles && typeof directTiles === 'object' && !Array.isArray(directTiles)) {
    return directTiles as Record<string, unknown>;
  }

  const candidates = [
    raw.accountDiagnostic,
    raw.account_diagnostic,
    raw.diagnostic,
    raw.diagnostics,
    (raw.preferences as Record<string, unknown> | undefined)?.accountDiagnostic,
    (raw.preferences as Record<string, unknown> | undefined)?.account_diagnostic,
    (raw.preferences as Record<string, unknown> | undefined)?.diagnostic,
    (raw.preferences as Record<string, unknown> | undefined)?.diagnostics,
  ];

  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue;
    const tiles = (candidate as Record<string, unknown>).tiles;
    if (tiles && typeof tiles === 'object' && !Array.isArray(tiles)) {
      return tiles as Record<string, unknown>;
    }
  }

  return undefined;
}

function extractStringArray(tile: unknown, key: string, extractors: ((item: Record<string, unknown>) => string | undefined)[]): string[] {
  if (!tile || typeof tile !== 'object') return [];
  const items = (tile as Record<string, unknown>)[key];
  if (!Array.isArray(items)) return [];

  return items
    .map((item) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object') {
        const record = item as Record<string, unknown>;
        for (const extract of extractors) {
          const value = extract(record);
          if (value) return value;
        }
      }
      return '';
    })
    .filter((value) => value.length > 0);
}

function extractProblemsFromTile(tile: unknown): string[] {
  return extractStringArray(tile, 'problems', [
    (r) => asString(r.problem),
    (r) => asString(r.text),
  ]);
}

function extractActionsFromTile(tile: unknown): string[] {
  return extractStringArray(tile, 'actions', [
    (r) => asString(r.actionSlug),
    (r) => asString(r.slug),
    (r) => asString(r.label),
  ]);
}

function extractDiagnosticPainPoints(tiles: Record<string, unknown>): string[] {
  const allProblems = [
    ...extractProblemsFromTile(tiles.tile1),
    ...extractProblemsFromTile(tiles.tile2),
    ...extractProblemsFromTile(tiles.tile3),
    ...extractProblemsFromTile(tiles.tile4),
  ];
  return uniqueBounded(allProblems, PAIN_POINTS_MAX);
}

function extractKyteFeaturesUsed(tiles: Record<string, unknown>): string[] {
  const allActions = [
    ...extractActionsFromTile(tiles.tile1),
    ...extractActionsFromTile(tiles.tile2),
    ...extractActionsFromTile(tiles.tile3),
    ...extractActionsFromTile(tiles.tile4),
  ];
  return uniqueBounded(allActions, FEATURES_MAX);
}

export function mapClinicProfileToBusiness(profile: UserProfile | null | undefined): BusinessProfile | undefined {
  if (!profile?.profiling?.answers?.length) return undefined;

  // Step IDs confirmed from kai-clinic-app/src/app/api/diagnose/route.ts
  const categoryAnswer = findAnswerByStepId(profile.profiling.answers, CLINIC_STEP_IDS.category);
  const serviceChannelsAnswer = findAnswerByStepId(profile.profiling.answers, CLINIC_STEP_IDS.serviceChannels);
  const registrationAnswer = findAnswerByStepId(profile.profiling.answers, CLINIC_STEP_IDS.registrationStatus);
  const revenueAnswer = findAnswerByStepId(profile.profiling.answers, CLINIC_STEP_IDS.revenueTier);

  const category = answerOptionIds(categoryAnswer)[0];
  const serviceChannels = answerOptionIds(serviceChannelsAnswer);
  const registrationStatus = answerOptionIds(registrationAnswer)[0];
  const revenueTier = answerOptionIds(revenueAnswer)[0];
  const city = resolveCity(profile);
  const diagnosticTiles = extractDiagnosticTiles(profile);
  const painPoints = diagnosticTiles ? extractDiagnosticPainPoints(diagnosticTiles) : [];
  const kyteFeaturesUsed = diagnosticTiles ? extractKyteFeaturesUsed(diagnosticTiles) : [];
  const businessName = resolveBusinessName(profile);
  const businessDescription = resolveBusinessDescription(profile);

  const hasClinicData = Boolean(category || serviceChannels.length > 0 || registrationStatus || revenueTier);
  const mapped: BusinessProfile = {};

  if (hasClinicData) mapped.seeded_from_clinic = true;

  if (category) mapped.category = category;
  if (serviceChannels.length > 0) mapped.service_channels = serviceChannels;
  if (revenueTier) mapped.revenue_tier = revenueTier;
  if (city) mapped.city = city;
  if (registrationStatus) mapped.registration_status = registrationStatus;
  if (painPoints.length > 0) mapped.pain_points = painPoints;
  if (kyteFeaturesUsed.length > 0) mapped.kyte_features_used = kyteFeaturesUsed;
  if (businessName) mapped.business_name = businessName;
  if (businessDescription) mapped.business_description = businessDescription;

  return hasClinicData
    ? mapped
    : undefined;
}

export function extractOnboardingAnswersFromProfile(
  profile: UserProfile | null | undefined
): Record<string, string> | null {
  if (!profile) return null;

  const mapped: Record<string, string> = extractLegacyOnboardingAnswers(profile);
  const legacyRevenue = asString(mapped.revenue_tier ?? mapped.six_month_goal);
  if (legacyRevenue) {
    mapped.revenue_tier = legacyRevenue;
    if (!mapped.six_month_goal) {
      mapped.six_month_goal = legacyRevenue;
    }
  }
  const profilingAnswers = profile.profiling?.answers;

  const categoryAnswer = findAnswerByStepId(profilingAnswers, CLINIC_STEP_IDS.category);
  const serviceChannelsAnswer = findAnswerByStepId(profilingAnswers, CLINIC_STEP_IDS.serviceChannels);
  const registrationAnswer = findAnswerByStepId(profilingAnswers, CLINIC_STEP_IDS.registrationStatus);
  const revenueAnswer = findAnswerByStepId(profilingAnswers, CLINIC_STEP_IDS.revenueTier);

  const category = answerOptionLabels(categoryAnswer)[0]
    ?? answerOptionIds(categoryAnswer)[0]
    ?? asString(profile.business?.category);
  if (category && !mapped.business_type) {
    mapped.business_type = category;
  }

  const serviceChannelLabels = answerOptionLabels(serviceChannelsAnswer);
  const serviceChannels = serviceChannelLabels.length > 0
    ? serviceChannelLabels
    : answerOptionIds(serviceChannelsAnswer);
  if (serviceChannels.length > 0 && !mapped.service_channels) {
    mapped.service_channels = serviceChannels.join(', ');
  }

  const registrationStatus = answerOptionLabels(registrationAnswer)[0]
    ?? answerOptionIds(registrationAnswer)[0]
    ?? asString(profile.business?.registration_status);
  if (registrationStatus && !mapped.registration_status) {
    mapped.registration_status = registrationStatus;
  }

  const revenueTier = answerOptionLabels(revenueAnswer)[0]
    ?? answerOptionIds(revenueAnswer)[0]
    ?? asString(profile.business?.revenue_tier);
  if (revenueTier) {
    if (!mapped.revenue_tier) {
      mapped.revenue_tier = revenueTier;
    }
    if (!mapped.six_month_goal) {
      mapped.six_month_goal = revenueTier;
    }
  }

  const diagnosticTiles = extractDiagnosticTiles(profile);
  const diagnosticPainPoints = diagnosticTiles ? extractDiagnosticPainPoints(diagnosticTiles) : [];
  const painPoints = uniqueBounded(
    [
      ...(Array.isArray(profile.business?.pain_points) ? profile.business.pain_points : []),
      ...diagnosticPainPoints,
    ],
    PAIN_POINTS_MAX
  );
  if (painPoints.length > 0 && !mapped.main_challenge) {
    mapped.main_challenge = painPoints.join('; ');
  }

  return Object.keys(mapped).length > 0 ? mapped : null;
}

export function buildOnboardingStatus(profile: UserProfile | null | undefined): {
  answers: Record<string, string>;
  missingRequired: string[];
  completed: boolean;
} {
  const answers = extractOnboardingAnswersFromProfile(profile) ?? {};
  const missingRequired = REQUIRED_ONBOARDING_KEYS.filter((key) => !asString(answers[key]));
  return { answers, missingRequired, completed: missingRequired.length === 0 };
}
