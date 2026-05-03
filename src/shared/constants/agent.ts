import { config } from '../config/config.js';
import type { ModelSettings } from '@openai/agents-core';

export const DEFAULT_AGENT_TYPE = 'kai_whatsapp';
export const DEFAULT_OPENAI_TEXT_MODEL = config.openai.model;
export const DEFAULT_OPENAI_VISION_MODEL = config.openai.visionModel;
export const DEFAULT_OPENAI_VISION_DETAIL = config.openai.visionDetail;
export const DEFAULT_OPENAI_AUDIO_TRANSCRIPTION_MODEL = config.openai.audioTranscriptionModel;
export type OpenAIReasoningEffort = 'minimal' | 'low' | 'medium' | 'high';
export type OpenAIVerbosity = 'low' | 'medium' | 'high';

const VALID_REASONING_EFFORTS = new Set<string>(['minimal', 'low', 'medium', 'high']);
const VALID_VERBOSITIES = new Set<string>(['low', 'medium', 'high']);

export const DEFAULT_OPENAI_REASONING_EFFORT: OpenAIReasoningEffort =
  VALID_REASONING_EFFORTS.has(config.openai.reasoningEffort) ? (config.openai.reasoningEffort as OpenAIReasoningEffort) : 'low';
export const DEFAULT_OPENAI_VERBOSITY: OpenAIVerbosity =
  VALID_VERBOSITIES.has(config.openai.verbosity) ? (config.openai.verbosity as OpenAIVerbosity) : 'low';

export function usesGpt5ReasoningControls(model = DEFAULT_OPENAI_TEXT_MODEL): boolean {
  const normalized = model.trim().toLowerCase();
  return normalized.startsWith('gpt-5') && !normalized.startsWith('gpt-5-chat');
}

function resolveGpt5Knobs(model: string): { effort: OpenAIReasoningEffort; verbosity: OpenAIVerbosity } | null {
  if (!usesGpt5ReasoningControls(model)) return null;
  return { effort: DEFAULT_OPENAI_REASONING_EFFORT, verbosity: DEFAULT_OPENAI_VERBOSITY };
}

export function buildDefaultOpenAIAgentModelSettings(model = DEFAULT_OPENAI_TEXT_MODEL) {
  const settings: ModelSettings = { toolChoice: 'auto' };
  const knobs = resolveGpt5Knobs(model);
  if (knobs) {
    settings.reasoning = { effort: knobs.effort };
    settings.text = { verbosity: knobs.verbosity };
  }
  return settings;
}

export function buildDefaultOpenAIChatCompletionSettings(model = DEFAULT_OPENAI_TEXT_MODEL) {
  const knobs = resolveGpt5Knobs(model);
  if (!knobs) return {};
  return { reasoning_effort: knobs.effort, verbosity: knobs.verbosity };
}

export function buildDefaultOpenAIResponsesSettings(model = DEFAULT_OPENAI_TEXT_MODEL) {
  const knobs = resolveGpt5Knobs(model);
  if (!knobs) return {};
  return { reasoning: { effort: knobs.effort }, text: { verbosity: knobs.verbosity } };
}
