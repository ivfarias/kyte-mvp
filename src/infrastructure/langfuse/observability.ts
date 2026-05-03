import { createRequire } from 'node:module';
import { config } from '../../shared/config/config.js';

export type LangfuseObservationAttributes = Record<string, unknown>;
export type LangfuseTraceAttributes = Record<string, unknown>;

export interface LangfuseObservation {
  end: () => void;
  updateOtelSpanAttributes: (attrs: LangfuseObservationAttributes) => void;
  updateTrace: (attrs: LangfuseTraceAttributes) => void;
  update?: (attrs: LangfuseObservationAttributes) => LangfuseObservation;
}

export type ObservationHandle = LangfuseObservation | null;

type ObservationType = 'event' | 'span' | 'tool';
type StartObservationFn = (
  name: string,
  attributes: LangfuseObservationAttributes,
  options: { asType: ObservationType }
) => LangfuseObservation;

const require = createRequire(import.meta.url);
let startObservationFn: StartObservationFn | null | undefined;

function getStartObservationFn(): StartObservationFn | null {
  if (startObservationFn !== undefined) return startObservationFn;

  try {
    const mod = require('@langfuse/tracing') as {
      startObservation?: StartObservationFn;
    };
    startObservationFn =
      typeof mod.startObservation === 'function' ? mod.startObservation : null;
  } catch {
    startObservationFn = null;
  }

  return startObservationFn;
}

function isUpdateable(observation: LangfuseObservation): observation is LangfuseObservation & Required<Pick<LangfuseObservation, 'update'>> {
  return typeof observation.update === 'function';
}

function createObservation(asType: ObservationType, name: string, attributes?: LangfuseObservationAttributes): ObservationHandle {
  if (!config.langfuse.enabled) return null;
  const startObservation = getStartObservationFn();
  if (!startObservation) return null;
  return startObservation(name, attributes ?? {}, { asType });
}

export function startEventObservation(name: string, attributes?: LangfuseObservationAttributes): ObservationHandle {
  return createObservation('event', name, attributes);
}

export function startSpanObservation(name: string, attributes?: LangfuseObservationAttributes): ObservationHandle {
  return createObservation('span', name, attributes);
}

export function startToolObservation(name: string, attributes?: LangfuseObservationAttributes): ObservationHandle {
  return createObservation('tool', name, attributes);
}

export function updateObservation(observation: ObservationHandle, attributes?: LangfuseObservationAttributes) {
  if (!observation || !attributes) return;
  if (isUpdateable(observation)) {
    observation.update(attributes);
  } else {
    observation.updateOtelSpanAttributes(attributes);
  }
}

export function endObservation(observation: ObservationHandle, attributes?: LangfuseObservationAttributes) {
  if (!observation) return;
  if (attributes) updateObservation(observation, attributes);
  observation.end();
}

export function updateObservationTrace(observation: ObservationHandle, attributes: LangfuseTraceAttributes) {
  if (!observation || !attributes || !config.langfuse.enabled) return;
  try {
    observation.updateTrace(attributes);
  } catch { /* noop */ }
}
