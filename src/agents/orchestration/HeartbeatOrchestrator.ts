import { heartbeatRuleService, HeartbeatRuleService } from '../../infrastructure/persistence/services/HeartbeatRuleService.js';
import type { HeartbeatRule } from '../../shared/types/HeartbeatRule.js';
import { getLocaleInfoByUserId } from '../../shared/utils/locale.js';
import {
  CRON_FIELDS_COUNT,
  isCronExpression,
  normalizeAbsoluteScheduleToIso,
  resolveNextAbsoluteSchedule,
} from '../../shared/utils/heartbeatSchedule.js';
import type { HeartbeatRuleActionType } from '../../shared/types/HeartbeatRule.js';

export interface HeartbeatExecution {
  action: string;
  actionType: HeartbeatRuleActionType;
  payload?: Record<string, unknown>;
}

type HeartbeatSendFn = (userId: string, execution: HeartbeatExecution, rule: HeartbeatRule) => Promise<void>;
const MAX_CRON_SCAN_MINUTES = 366 * 24 * 60;
const DEFAULT_HEARTBEAT_TIMEZONE = 'UTC';

interface CronFieldSpec {
  values: Set<number>;
  isAny: boolean;
}

interface TimeZoneDateParts {
  minute: number;
  hour: number;
  day: number;
  month: number;
  weekDay: number;
}

const weekDayMap: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const timeZoneFormatterCache = new Map<string, Intl.DateTimeFormat>();

function parseInteger(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) return null;
  return parsed;
}

function range(from: number, to: number): number[] {
  if (to < from) return [];
  const values: number[] = [];
  for (let current = from; current <= to; current += 1) {
    values.push(current);
  }
  return values;
}

function parseCronField(field: string, min: number, max: number): CronFieldSpec | null {
  const raw = field.trim();
  if (!raw) return null;
  if (raw === '*') {
    return { values: new Set(range(min, max)), isAny: true };
  }

  const values = new Set<number>();
  const tokens = raw.split(',').map((token) => token.trim()).filter(Boolean);
  if (tokens.length === 0) return null;

  for (const token of tokens) {
    const [base, stepRaw] = token.split('/');
    const step = stepRaw === undefined ? 1 : parseInteger(stepRaw);
    if (step === null || step <= 0) return null;

    if (base === '*') {
      for (let current = min; current <= max; current += step) {
        values.add(current);
      }
      continue;
    }

    if (base.includes('-')) {
      const [startRaw, endRaw] = base.split('-');
      const start = parseInteger(startRaw ?? '');
      const end = parseInteger(endRaw ?? '');
      if (start === null || end === null || start < min || end > max || start > end) {
        return null;
      }
      for (let current = start; current <= end; current += step) {
        values.add(current);
      }
      continue;
    }

    const explicit = parseInteger(base);
    if (explicit === null || explicit < min || explicit > max) {
      return null;
    }
    values.add(explicit);
  }

  return { values, isAny: false };
}

function isValidTimeZone(value: string | undefined): boolean {
  if (!value || value.trim().length === 0) return false;
  try {
    getTimeZoneFormatter(value);
    return true;
  } catch {
    return false;
  }
}

function resolveRuleTimeZone(rule: HeartbeatRule): string {
  if (isValidTimeZone(rule.timeZone)) {
    return rule.timeZone as string;
  }
  const inferred = getLocaleInfoByUserId(rule.userId)?.timezone;
  if (isValidTimeZone(inferred)) {
    return inferred as string;
  }
  return DEFAULT_HEARTBEAT_TIMEZONE;
}

function getTimeZoneFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = timeZoneFormatterCache.get(timeZone);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    weekday: 'short',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  timeZoneFormatterCache.set(timeZone, formatter);
  return formatter;
}

function getTimeZoneDateParts(date: Date, timeZone: string): TimeZoneDateParts | null {
  const parts = getTimeZoneFormatter(timeZone).formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }

  const minuteRaw = Number(map.minute);
  const hourRaw = Number(map.hour);
  const dayRaw = Number(map.day);
  const monthRaw = Number(map.month);
  const weekDayRaw = map.weekday;
  const weekDay = typeof weekDayRaw === 'string' ? weekDayMap[weekDayRaw] : undefined;

  if (
    !Number.isInteger(minuteRaw) ||
    !Number.isInteger(hourRaw) ||
    !Number.isInteger(dayRaw) ||
    !Number.isInteger(monthRaw) ||
    !Number.isInteger(weekDay)
  ) {
    return null;
  }

  const hour = hourRaw === 24 ? 0 : hourRaw;
  return {
    minute: minuteRaw,
    hour,
    day: dayRaw,
    month: monthRaw,
    weekDay: weekDay as number,
  };
}

function matchesDayOfMonthAndWeek(
  dayOfMonth: CronFieldSpec,
  dayOfWeek: CronFieldSpec,
  day: number,
  weekDay: number
): boolean {
  const domMatch = dayOfMonth.values.has(day);
  const dowMatch = dayOfWeek.values.has(weekDay);

  if (dayOfMonth.isAny && dayOfWeek.isAny) return true;
  if (dayOfMonth.isAny) return dowMatch;
  if (dayOfWeek.isAny) return domMatch;
  return domMatch || dowMatch;
}

function computeNextCronFireAt(schedule: string, now: Date, timeZone?: string): string | undefined {
  const parts = schedule.trim().split(/\s+/);
  if (parts.length !== CRON_FIELDS_COUNT) return undefined;

  const minute = parseCronField(parts[0] ?? '', 0, 59);
  const hour = parseCronField(parts[1] ?? '', 0, 23);
  const dayOfMonth = parseCronField(parts[2] ?? '', 1, 31);
  const month = parseCronField(parts[3] ?? '', 1, 12);
  const dayOfWeek = parseCronField(parts[4] ?? '', 0, 6);

  if (!minute || !hour || !dayOfMonth || !month || !dayOfWeek) {
    return undefined;
  }

  const useUtc = !timeZone || timeZone === DEFAULT_HEARTBEAT_TIMEZONE;
  const cursor = new Date(now);
  cursor.setUTCSeconds(0, 0);
  cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);

  for (let i = 0; i < MAX_CRON_SCAN_MINUTES; i += 1) {
    let currentMinute: number, currentHour: number, currentDay: number, currentMonth: number, currentWeekDay: number;

    if (useUtc) {
      currentMinute = cursor.getUTCMinutes();
      currentHour = cursor.getUTCHours();
      currentMonth = cursor.getUTCMonth() + 1;
      currentDay = cursor.getUTCDate();
      currentWeekDay = cursor.getUTCDay();
    } else {
      const local = getTimeZoneDateParts(cursor, timeZone);
      if (!local) return undefined;
      currentMinute = local.minute;
      currentHour = local.hour;
      currentDay = local.day;
      currentMonth = local.month;
      currentWeekDay = local.weekDay;
    }

    const dayMatch = matchesDayOfMonthAndWeek(dayOfMonth, dayOfWeek, currentDay, currentWeekDay);

    if (
      minute.values.has(currentMinute) &&
      hour.values.has(currentHour) &&
      month.values.has(currentMonth) &&
      dayMatch
    ) {
      return cursor.toISOString();
    }

    cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
  }

  return undefined;
}

export function computeNextFireAtForRule(rule: HeartbeatRule, now: Date = new Date()): string | undefined {
  if (rule.trigger === 'poll') {
    if (!Number.isFinite(rule.intervalMs) || (rule.intervalMs ?? 0) <= 0) {
      return undefined;
    }
    return new Date(now.getTime() + Number(rule.intervalMs)).toISOString();
  }

  if (rule.trigger === 'cron') {
    if (typeof rule.schedule !== 'string' || rule.schedule.trim().length === 0) {
      return undefined;
    }
    const timeZone = resolveRuleTimeZone(rule);
    if (isCronExpression(rule.schedule)) {
      return computeNextCronFireAt(rule.schedule, now, timeZone);
    }
    return resolveNextAbsoluteSchedule(rule.schedule, now, timeZone);
  }

  return undefined;
}

function resolveRuleActionType(rule: HeartbeatRule): HeartbeatRuleActionType {
  return rule.actionType ?? 'reminder';
}

function buildExecution(rule: HeartbeatRule): HeartbeatExecution {
  const actionType = resolveRuleActionType(rule);
  if (actionType !== 'report' || rule.payload === undefined) {
    return {
      action: rule.action,
      actionType,
      payload: rule.payload,
    };
  }

  return {
    action: `${rule.action}\n\nPayload context (structured data for this execution):\n${JSON.stringify(rule.payload, null, 2)}`,
    actionType,
    payload: rule.payload,
  };
}

export class HeartbeatOrchestrator {
  constructor(
    private readonly ruleService: HeartbeatRuleService = heartbeatRuleService,
    private readonly send: HeartbeatSendFn = async () => {}
  ) {}

  async tick(): Promise<number> {
    const now = new Date();
    const dueRules = await this.ruleService.getDueRules(now);
    if (dueRules.length === 0) {
      return 0;
    }

    const results = await Promise.allSettled(
      dueRules.map(async (rule) => {
        const execution = buildExecution(rule);
        const firedAt = new Date();
        const nextFireAt = this.computeNextFireAt(rule, firedAt);
        let completionStatus: 'completed' | undefined;

        try {
          await this.send(rule.userId, execution, rule);
          completionStatus =
            !nextFireAt &&
            rule.trigger === 'cron' &&
            this.isOneShotAbsoluteSchedule(rule)
              ? 'completed'
              : undefined;
          await this.ruleService.updateAfterFire(
            rule.userId,
            rule.id,
            firedAt.toISOString(),
            nextFireAt,
            completionStatus
          );
        } catch {
          await this.ruleService.updateAfterFire(
            rule.userId,
            rule.id,
            firedAt.toISOString(),
            nextFireAt,
            undefined
          );
        }
      })
    );

    return results.filter((r) => r.status === 'fulfilled').length;
  }

  computeNextFireAt(rule: HeartbeatRule, now: Date = new Date()): string | undefined {
    return computeNextFireAtForRule(rule, now);
  }

  private isOneShotAbsoluteSchedule(rule: HeartbeatRule): boolean {
    if (typeof rule.schedule !== 'string' || isCronExpression(rule.schedule)) {
      return false;
    }
    const timeZone = resolveRuleTimeZone(rule);
    return normalizeAbsoluteScheduleToIso(rule.schedule, timeZone) !== null;
  }
}
