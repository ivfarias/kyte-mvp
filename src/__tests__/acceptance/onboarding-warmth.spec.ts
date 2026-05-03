import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { extractSection } from '../helpers/promptTestUtils.js';

const INSTRUCTIONS_PATH = resolve(
  __dirname,
  '../../agents/prompts/content/whatsapp.portfolio.instructions.md'
);
const SOUL_PATH = resolve(
  __dirname,
  '../../agents/contracts/content/soul.mandate.md'
);

function readInstructions(): string {
  return readFileSync(INSTRUCTIONS_PATH, 'utf-8');
}

function readSoul(): string {
  return readFileSync(SOUL_PATH, 'utf-8');
}

describe('Onboarding warmth acceptance', () => {
  const instructions = readInstructions();
  const soul = readSoul();

  it('tone and personality are defined in SOUL while shell delegates to SOUL', () => {
    const channel = extractSection(instructions, 'channel_and_output_discipline');
    expect(channel).not.toBeNull();
    expect(channel!).toMatch(/SOUL is the only authority for tone, personality, and response manner/i);
    expect(soul).toMatch(/tone=warm, practical, and direct/i);
  });

  it('SOUL tone is not scoped to first contact only', () => {
    const toneLine = soul.match(/^tone=.*$/im);
    expect(toneLine).not.toBeNull();
    expect(toneLine![0]).not.toMatch(/first contact|first turn|only on/i);
  });

  it('capability framing links capabilities to user benefit, not system categories', () => {
    const behavior = extractSection(instructions, 'general_turn_behavior');
    expect(behavior).not.toBeNull();
    expect(behavior!).toMatch(/capabilit.{0,40}benefit|benefit.*user.*not.*system categor/i);
  });

  it('onboarding rule ties questions to service improvement', () => {
    const match = extractSection(instructions, 'onboarding');
    expect(match).not.toBeNull();
    expect(match!).toMatch(/improve.*personalize|personalize.*response|better.*recommend/i);
  });

  it('onboarding rule prohibits scripted multi-step flow', () => {
    const match = extractSection(instructions, 'onboarding');
    expect(match).not.toBeNull();
    expect(match!).toMatch(/never.*scripted|not.*scripted|do not.*multi.*step/i);
  });

  it('onboarding rule references missing_required from MEMORY', () => {
    const match = extractSection(instructions, 'onboarding');
    expect(match).not.toBeNull();
    expect(match!).toMatch(/missing_required|onboarding_status/i);
  });

  it('onboarding write continues naturally after answer', () => {
    const match = extractSection(instructions, 'onboarding_write');
    expect(match).not.toBeNull();
    expect(match!).toMatch(/continue naturally|respond naturally/i);
  });

  it('Kyte restraint allows proactive mention for system/tool needs', () => {
    const rules = extractSection(instructions, 'global_operating_rules');
    expect(rules).not.toBeNull();
    expect(rules!).toMatch(/do not suggest.*kyte|do not.*email.*unless/i);
    expect(rules!).toMatch(/catalog|point of sale|payment.*acceptance|inventory.*control|online selling|business tracking/i);
  });

  it('Kyte restraint excludes general business advice and capability inquiries', () => {
    const rules = extractSection(instructions, 'global_operating_rules');
    expect(rules).not.toBeNull();
    expect(rules!).toMatch(/general business advice.*do not justify|capability inquir.*do not justify|questions without.*system.*tool.*signal/i);
  });

  it('global operating rule threshold matches onboarding flexibility', () => {
    const rules = extractSection(instructions, 'global_operating_rules');
    expect(rules).not.toBeNull();
    const askRule = rules!.match(/ask at most one question.*$/im);
    expect(askRule).not.toBeNull();
    expect(askRule![0]).toMatch(/improve your response|improve.*recommendation/i);
  });

  it('anti-generic-opener provides concrete banned examples', () => {
    expect(soul).toMatch(/how can i help you/i);
    expect(soul).toMatch(/what can i do for you/i);
  });

  it('returning-user warmth requires referencing business or recent topic', () => {
    expect(soul).toMatch(/returning users? after a gap/i);
    expect(soul).toMatch(/business|recent topic/i);
  });

  it('returning-user warmth does not reintroduce Kai', () => {
    expect(soul).toMatch(/do not reintroduce yourself/i);
  });

  it('no separate first_contact_rules section exists', () => {
    expect(instructions).not.toMatch(/<first_contact_rules>/);
  });

  it('no greeting regex or keyword detection exists in the prompt shell', () => {
    expect(instructions).not.toMatch(/greeting detected|user opened with|greeting lead|hasGreetingLead|startsWithGreeting/i);
  });

  it('SOUL uses imperative social register matching language', () => {
    expect(soul).toMatch(/match social register naturally/i);
    expect(soul).toMatch(/if the user greets, greet back/i);
  });

  it('no keyword or regex detection for social behavior in any instruction source', () => {
    const allSocialSources = [
      instructions,
    ];
    const prohibitedPatterns = [
      /greeting detected/i,
      /user opened with/i,
      /greeting lead/i,
      /hasGreeting/i,
      /startsWithGreeting/i,
    ];

    for (const source of allSocialSources) {
      for (const pattern of prohibitedPatterns) {
        expect(source).not.toMatch(pattern);
      }
    }
  });
});
