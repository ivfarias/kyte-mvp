import { normalizeMatchingText } from './text.js';

export const REMINDER_TRIGGERS = [
  'me lembra',
  'me lembre',
  'lembra de',
  'lembrar de',
  'lembrete',
  'avisa',
  'avisar',
  'follow up',
  'follow-up',
  'remind me',
  'reminder',
] as const;

const NORMALIZED_TRIGGERS = REMINDER_TRIGGERS
  .map((trigger) => normalizeMatchingText(trigger))
  .filter((trigger): trigger is string => Boolean(trigger));

export function hasHeartbeatReminderIntent(message: string): boolean {
  const normalizedMessage = normalizeMatchingText(message);
  return NORMALIZED_TRIGGERS.some((trigger) =>
    normalizedMessage.includes(trigger)
  );
}
