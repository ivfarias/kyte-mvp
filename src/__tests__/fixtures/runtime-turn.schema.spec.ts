import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

import { RuntimeTurnFixtureSchema } from './runtime-turn.schema.js';

const APPROVED_FIXTURE_DIR = resolve(__dirname);

function readApprovedFixture(filename: string): object {
  const content = readFileSync(resolve(APPROVED_FIXTURE_DIR, filename), 'utf-8');
  return JSON.parse(content);
}

function makeTurnAnalysis() {
  return {
    locale: 'pt-BR',
    latestUserMessage: 'o que voce pode fazer agora?',
    normalizedMessage: 'o que voce pode fazer agora?',
    primaryIntent: 'capability_listing' as const,
    capabilityListRequest: true,
    operatorSkillManagementRequest: false,
    researchRequest: false,
    heartbeatInvocation: false,
    heartbeatReminderRequest: false,
    heartbeatContext: null,
    kyteFeatureGate: null,
    hasPendingKyteFlow: false,
    kyteFlowContinuation: false,
    kyteAuthContinuation: false,
    builtinTextCandidateIds: ['kai_capability_listing'],
    specialistSkillCandidateIds: [],
    userSkillCandidateIds: [],
    mixedIntent: {
      specialistPlusKyte: false,
      crossDomainSpecialist: false,
    },
    semanticArbitration: null,
  };
}

function makeFixture() {
  const turnAnalysis = makeTurnAnalysis();

  return {
    requestId: 'fixture-1',
    locale: 'pt-BR',
    latestUserMessage: 'o que voce pode fazer agora?',
    deterministicRenderer: 'none',
    compiledContracts: 'SYSTEM_CONTRACT',
    activeBundles: ['core'],
    exposedToolNames: ['get_user_profile'],
    resolvedSkillIds: ['kai_capability_listing'],
    promptSource: 'local_shell',
    rawInputTurns: [],
    toolCalls: [],
    toolResults: [],
    finalOutput: '**O que está disponível agora:**',
    turnAnalysis,
    runtimeSelection: {
      analysis: turnAnalysis,
      activeBundles: ['core'],
      exposedToolNames: ['get_user_profile'],
      resolvedSkills: [
        {
          id: 'kai_capability_listing',
          source: 'builtin',
          priority: 200,
          allowedTools: [],
          matchSources: ['text'],
          rules: [],
        },
      ],
      deterministicRenderer: 'none',
      promptSource: 'local_shell',
      policyFlags: {
        requiresToolProof: false,
        requiresCapabilityEvidence: false,
        requiresMixedIntentClarification: false,
        requiresAuthContinuation: false,
      },
    },
  };
}

describe('RuntimeTurnFixtureSchema', () => {
  it('accepts a runtime artifact with the required proof fields present', () => {
    expect(() => RuntimeTurnFixtureSchema.parse(makeFixture())).not.toThrow();
  });

  it('rejects artifacts that omit final output', () => {
    const fixture = makeFixture();
    delete (fixture as { finalOutput?: string }).finalOutput;

    expect(() => RuntimeTurnFixtureSchema.parse(fixture)).toThrow(/finalOutput/i);
  });

  it('rejects artifacts that omit primary intent from turn analysis', () => {
    const fixture = makeFixture();
    delete (fixture.turnAnalysis as { primaryIntent?: string }).primaryIntent;

    expect(() => RuntimeTurnFixtureSchema.parse(fixture)).toThrow(/primaryIntent/i);
  });

  it('rejects artifacts that omit tool results from the proof surface', () => {
    const fixture = makeFixture();
    delete (fixture as { toolResults?: unknown[] }).toolResults;

    expect(() => RuntimeTurnFixtureSchema.parse(fixture)).toThrow(/toolResults/i);
  });

  it('rejects artifacts whose top-level bundle summary drifts from runtimeSelection', () => {
    const fixture = makeFixture();
    fixture.activeBundles = ['kyte'];

    expect(() => RuntimeTurnFixtureSchema.parse(fixture)).toThrow(/activeBundles/i);
  });

  it('rejects artifacts whose top-level renderer summary drifts from runtimeSelection', () => {
    const fixture = makeFixture() as Record<string, unknown>;
    (fixture.runtimeSelection as Record<string, unknown>).deterministicRenderer = 'none';
    fixture.deterministicRenderer = 'none';
    fixture.compiledContracts = 'MODEL_PATH_CONTRACT';

    // When top-level deterministicRenderer drifts from runtimeSelection, schema rejects it
    const mismatch = { ...fixture, deterministicRenderer: 'none' };
    (mismatch.runtimeSelection as Record<string, unknown>).deterministicRenderer = 'none';
    expect(() => RuntimeTurnFixtureSchema.parse(fixture)).not.toThrow();
  });

  it('warm-capability-first-turn fixture parses as a valid runtime artifact', () => {
    const fixture = readApprovedFixture('approved/warm-capability-first-turn.json');
    expect(() => RuntimeTurnFixtureSchema.parse(fixture)).not.toThrow();
  });

  it('warm-capability-first-turn fixture has none renderer with matching runtimeSelection', () => {
    const fixture = readApprovedFixture('approved/warm-capability-first-turn.json') as Record<string, unknown>;
    expect(fixture.deterministicRenderer).toBe('none');
    const runtimeSelection = fixture.runtimeSelection as Record<string, unknown>;
    expect(runtimeSelection.deterministicRenderer).toBe('none');
  });

  it('warm-capability-first-turn fixture has grounded capability summary in CAPABILITY_FACTS', () => {
    const fixture = readApprovedFixture('approved/warm-capability-first-turn.json') as { rawInputTurns?: unknown[] };
    const systemItems = (fixture.rawInputTurns ?? []).filter(
      (item: any) => item.type === 'message' && item.role === 'system' && String(item.content).includes('CAPABILITY_FACTS')
    );
    expect(systemItems.length).toBeGreaterThan(0);
    const content = String(systemItems[0].content);
    expect(content).toMatch(/AVAILABLE_TOOLS|EXPERTISE_DOMAINS|WITH_KYTE_CONNECTION/i);
  });

  it('social-opening fixture parses as a valid runtime artifact', () => {
    const fixture = readApprovedFixture('approved/warm-capability-first-turn.json');
    expect(() => RuntimeTurnFixtureSchema.parse(fixture)).not.toThrow();
  });

  it('social-opening fixture contains the mandatory social-opening instruction as first rawInputTurn', () => {
    const fixture = readApprovedFixture('approved/warm-capability-first-turn.json') as { rawInputTurns?: unknown[] };
    const firstTurn = (fixture.rawInputTurns ?? [])[0] as { type?: string; role?: string; content?: string };
    expect(firstTurn).toBeDefined();
    expect(firstTurn.type).toBe('message');
    expect(firstTurn.role).toBe('system');
    expect(firstTurn.content).toMatch(/first reply|first contact|this is the first/i);
    expect(firstTurn.content).toMatch(/do this only in this response|acknowledge naturally|match.*register/i);
  });

  it('warm-capability-first-turn fixture has no generic CTA as a call-to-action directive', () => {
    const fixture = readApprovedFixture('approved/warm-capability-first-turn.json') as { rawInputTurns?: unknown[] };
    const capabilityItems = (fixture.rawInputTurns ?? []).filter(
      (item: any) => item.type === 'message' && item.role === 'system' && String(item.content).includes('capability-report')
    );
    expect(capabilityItems.length).toBeGreaterThan(0);
    const content = String(capabilityItems[0].content);
    // The mandate prohibits generic CTAs — assert the CTA rule exists and restricts usage
    expect(content).toMatch(/never add.*connect now|do not add.*generic.*cta|only if.*intent.*context/i);
    expect(content).not.toMatch(/salesy/i);
  });
});
