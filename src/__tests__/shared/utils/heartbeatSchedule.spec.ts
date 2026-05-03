import { describe, expect, it } from 'vitest';

import {
  isCronExpression,
  normalizeAbsoluteScheduleToIso,
  resolveNextAbsoluteSchedule,
} from '../../../shared/utils/heartbeatSchedule.js';

describe('heartbeatSchedule helpers', () => {
  it('detects 5-field cron expressions', () => {
    expect(isCronExpression('0 9 * * 1')).toBe(true);
    expect(isCronExpression('2026-03-12T12:30:00')).toBe(false);
  });

  it('normalizes local datetime using provided timezone', () => {
    expect(
      normalizeAbsoluteScheduleToIso('2026-03-12T12:30:00', 'America/Sao_Paulo')
    ).toBe('2026-03-12T15:30:00.000Z');
  });

  it('returns undefined for absolute schedule in the past', () => {
    const next = resolveNextAbsoluteSchedule(
      '2026-03-12T12:30:00',
      new Date('2026-03-12T15:31:00.000Z'),
      'America/Sao_Paulo'
    );
    expect(next).toBeUndefined();
  });
});
