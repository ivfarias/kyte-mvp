export const CRON_FIELDS_COUNT = 5;
const LOCAL_DATE_TIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;

type DateTimeParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function parseLocalDateTime(value: string): DateTimeParts | null {
  const match = LOCAL_DATE_TIME_PATTERN.exec(value.trim());
  if (!match) return null;

  const [, yearRaw, monthRaw, dayRaw, hourRaw, minuteRaw, secondRaw] = match;
  const parsed = {
    year: Number(yearRaw),
    month: Number(monthRaw),
    day: Number(dayRaw),
    hour: Number(hourRaw),
    minute: Number(minuteRaw),
    second: Number(secondRaw ?? '0'),
  };

  const utcProbe = new Date(
    Date.UTC(parsed.year, parsed.month - 1, parsed.day, parsed.hour, parsed.minute, parsed.second)
  );
  if (
    utcProbe.getUTCFullYear() !== parsed.year ||
    utcProbe.getUTCMonth() !== parsed.month - 1 ||
    utcProbe.getUTCDate() !== parsed.day ||
    utcProbe.getUTCHours() !== parsed.hour ||
    utcProbe.getUTCMinutes() !== parsed.minute ||
    utcProbe.getUTCSeconds() !== parsed.second
  ) {
    return null;
  }

  return parsed;
}

function readTimeZoneOffsetMinutes(date: Date, timeZone: string): number | null {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const zoneToken = formatter
      .formatToParts(date)
      .find((part) => part.type === 'timeZoneName')
      ?.value;

    if (!zoneToken) return null;
    if (zoneToken === 'UTC' || zoneToken === 'GMT') return 0;

    const match = /GMT([+-])(\d{1,2})(?::?(\d{2}))?/.exec(zoneToken);
    if (!match) return null;
    const [, sign, hourRaw, minuteRaw] = match;
    const hours = Number(hourRaw);
    const minutes = Number(minuteRaw ?? '0');
    if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return null;
    const offset = hours * 60 + minutes;
    return sign === '-' ? -offset : offset;
  } catch {
    return null;
  }
}

function localDateTimeToIso(value: string, timeZone: string): string | null {
  const local = parseLocalDateTime(value);
  if (!local) return null;

  const naiveUtc = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
    local.second
  );

  const firstOffset = readTimeZoneOffsetMinutes(new Date(naiveUtc), timeZone);
  if (!Number.isFinite(firstOffset)) return null;
  let correctedUtc = naiveUtc - Number(firstOffset) * 60_000;

  const secondOffset = readTimeZoneOffsetMinutes(new Date(correctedUtc), timeZone);
  if (Number.isFinite(secondOffset) && secondOffset !== firstOffset) {
    correctedUtc = naiveUtc - Number(secondOffset) * 60_000;
  }

  return new Date(correctedUtc).toISOString();
}

export function isCronExpression(value: string | undefined | null): boolean {
  if (typeof value !== 'string') return false;
  const tokens = value.trim().split(/\s+/).filter(Boolean);
  return tokens.length === CRON_FIELDS_COUNT;
}

export function normalizeAbsoluteScheduleToIso(
  rawSchedule: string,
  timeZone: string = 'UTC'
): string | null {
  const schedule = rawSchedule.trim();
  if (!schedule) return null;

  const localIso = localDateTimeToIso(schedule, timeZone);
  if (localIso) {
    return localIso;
  }

  const parsed = Date.parse(schedule);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString();
  }

  return null;
}

export function resolveNextAbsoluteSchedule(
  rawSchedule: string,
  now: Date,
  timeZone: string = 'UTC'
): string | undefined {
  const normalized = normalizeAbsoluteScheduleToIso(rawSchedule, timeZone);
  if (!normalized) return undefined;

  const fireAtMs = Date.parse(normalized);
  if (Number.isNaN(fireAtMs) || fireAtMs <= now.getTime()) {
    return undefined;
  }

  return normalized;
}
