import { ApiError } from './ApiError.js';

export const DEFAULT_CLINIC_TIMEZONE = 'Africa/Addis_Ababa';
export const MAX_DATE_INTERVALS = 10;
const YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const getTimezoneOffsetMs = (date, timeZone = DEFAULT_CLINIC_TIMEZONE) => {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    const hh = map.hour === '24' ? '00' : map.hour;
    const asUtc = Date.UTC(
      Number(map.year),
      Number(map.month) - 1,
      Number(map.day),
      Number(hh),
      Number(map.minute),
      Number(map.second)
    );
    return asUtc - date.getTime();
  } catch {
    return 3 * 3600 * 1000; // Africa/Addis_Ababa is permanently UTC+03:00
  }
};

export const getLocalYmd = (date = new Date(), timeZone = DEFAULT_CLINIC_TIMEZONE) => {
  const offsetMs = getTimezoneOffsetMs(date, timeZone);
  return new Date(date.getTime() + offsetMs).toISOString().slice(0, 10);
};

export const shiftYmd = (ymd, deltaDays) => {
  const d = new Date(`${ymd}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
};

export const dayBoundsUtc = (ymd, timeZone = DEFAULT_CLINIC_TIMEZONE) => {
  const ref = new Date(`${ymd}T12:00:00.000Z`);
  const offsetMs = getTimezoneOffsetMs(ref, timeZone);
  const y = Number(ymd.slice(0, 4));
  const m = Number(ymd.slice(5, 7)) - 1;
  const d = Number(ymd.slice(8, 10));
  const startUtc = new Date(Date.UTC(y, m, d, 0, 0, 0, 0) - offsetMs);
  const endUtc = new Date(Date.UTC(y, m, d, 23, 59, 59, 999) - offsetMs);
  return { startUtc, endUtc };
};

const isValidYmd = (val) => {
  if (typeof val !== 'string' || !YMD_REGEX.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const test = new Date(Date.UTC(y, m - 1, d));
  return (
    test.getUTCFullYear() === y &&
    test.getUTCMonth() === m - 1 &&
    test.getUTCDate() === d
  );
};

/**
 * Parses `dateRanges` from JSON array string, array of objects, or compact
 * comma-separated `YYYY-MM-DD..YYYY-MM-DD` pairs.
 */
export const parseDateRangesInput = (raw) => {
  if (!raw) return [];
  let parsed = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        throw new ApiError(400, 'INVALID_DATE_RANGE', 'Malformed dateRanges JSON parameter.');
      }
    } else {
      parsed = trimmed
        .split(',')
        .map((chunk) => chunk.trim())
        .filter(Boolean)
        .map((chunk) => {
          const [startDate, endDate] = chunk.split('..').map((s) => s.trim());
          return { startDate, endDate: endDate || startDate };
        });
    }
  }
  if (!Array.isArray(parsed)) {
    throw new ApiError(400, 'INVALID_DATE_RANGE', 'dateRanges must be an array of date intervals.');
  }
  if (parsed.length > MAX_DATE_INTERVALS) {
    throw new ApiError(
      400,
      'TOO_MANY_DATE_RANGES',
      `A maximum of ${MAX_DATE_INTERVALS} date intervals can be applied at once.`
    );
  }
  return parsed
    .filter((it) => it && (it.startDate || it.endDate))
    .map((it) => {
      const startDate = String(it.startDate || it.endDate).trim().slice(0, 10);
      const endDate = String(it.endDate || it.startDate).trim().slice(0, 10);
      if (!isValidYmd(startDate) || !isValidYmd(endDate)) {
        throw new ApiError(400, 'INVALID_DATE_RANGE', 'Dates must use valid YYYY-MM-DD format.');
      }
      if (startDate > endDate) {
        throw new ApiError(
          400,
          'INVALID_DATE_RANGE',
          `Interval start date (${startDate}) cannot be after end date (${endDate}).`
        );
      }
      return { startDate, endDate };
    });
};

/**
 * Merges overlapping or adjacent calendar-day intervals into minimal disjoint intervals.
 */
export const mergeCalendarIntervals = (intervals = []) => {
  if (intervals.length <= 1) return intervals;
  const sorted = [...intervals].sort((a, b) =>
    a.startDate === b.startDate
      ? a.endDate.localeCompare(b.endDate)
      : a.startDate.localeCompare(b.startDate)
  );
  const merged = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i += 1) {
    const curr = sorted[i];
    const last = merged[merged.length - 1];
    const dayAfterLast = shiftYmd(last.endDate, 1);
    if (curr.startDate <= dayAfterLast) {
      if (curr.endDate > last.endDate) last.endDate = curr.endDate;
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
};

/**
 * Resolves flexible date filter query params into normalized calendar intervals
 * and UTC Date bounds in the specified clinic timezone (defaults to Africa/Addis_Ababa).
 *
 * Returns null if no filter is active (or preset === 'ALL').
 */
export const resolveDateIntervals = (
  query = {},
  {
    defaultPreset = null,
    defaultTimezone = DEFAULT_CLINIC_TIMEZONE,
  } = {}
) => {
  const tz = query.timezone || defaultTimezone || DEFAULT_CLINIC_TIMEZONE;
  const todayYmd = getLocalYmd(new Date(), tz);
  const rawPreset = String(query.datePreset || query.preset || '').trim().toUpperCase();
  const rawSingle = query.singleDate || query.date || '';
  const rawStart = query.startDate || '';
  const rawEnd = query.endDate || '';
  const parsedRanges = parseDateRangesInput(query.dateRanges);

  // Explicit "ALL" clears date filtering
  if (rawPreset === 'ALL') {
    return null;
  }

  let intervals = [];

  if (parsedRanges.length > 0) {
    intervals = parsedRanges;
  } else if (rawPreset === 'MULTIPLE_RANGES') {
    return null;
  } else if (rawPreset === 'TODAY') {
    intervals = [{ startDate: todayYmd, endDate: todayYmd }];
  } else if (rawPreset === 'YESTERDAY') {
    const y = shiftYmd(todayYmd, -1);
    intervals = [{ startDate: y, endDate: y }];
  } else if (rawPreset === 'THIS_WEEK') {
    const dow = new Date(`${todayYmd}T12:00:00.000Z`).getUTCDay(); // 0=Sun..6=Sat
    const diffFromMonday = (dow + 6) % 7;
    intervals = [{ startDate: shiftYmd(todayYmd, -diffFromMonday), endDate: todayYmd }];
  } else if (rawPreset === 'LAST_WEEK') {
    const dow = new Date(`${todayYmd}T12:00:00.000Z`).getUTCDay();
    const diffFromMonday = (dow + 6) % 7;
    const thisMon = shiftYmd(todayYmd, -diffFromMonday);
    intervals = [{ startDate: shiftYmd(thisMon, -7), endDate: shiftYmd(thisMon, -1) }];
  } else if (rawPreset === 'THIS_MONTH') {
    intervals = [{ startDate: `${todayYmd.slice(0, 8)}01`, endDate: todayYmd }];
  } else if (rawPreset === 'LAST_MONTH') {
    const y = Number(todayYmd.slice(0, 4));
    const m = Number(todayYmd.slice(5, 7));
    const lastDayPrev = new Date(Date.UTC(y, m - 1, 0));
    const py = lastDayPrev.getUTCFullYear();
    const pm = String(lastDayPrev.getUTCMonth() + 1).padStart(2, '0');
    intervals = [{ startDate: `${py}-${pm}-01`, endDate: lastDayPrev.toISOString().slice(0, 10) }];
  } else if (rawPreset === 'SINGLE_DATE' || (!rawPreset && rawSingle)) {
    const target = String(rawSingle || todayYmd).trim().slice(0, 10);
    if (!isValidYmd(target)) {
      throw new ApiError(400, 'INVALID_DATE_RANGE', 'Invalid single date format. Use YYYY-MM-DD.');
    }
    intervals = [{ startDate: target, endDate: target }];
  } else if (rawPreset === 'CUSTOM_RANGE' || (!rawPreset && (rawStart || rawEnd))) {
    const s = String(rawStart || rawEnd || todayYmd).trim().slice(0, 10);
    const e = String(rawEnd || rawStart || todayYmd).trim().slice(0, 10);
    if (!isValidYmd(s) || !isValidYmd(e)) {
      throw new ApiError(400, 'INVALID_DATE_RANGE', 'Invalid date range format. Use YYYY-MM-DD.');
    }
    if (s > e) {
      throw new ApiError(400, 'INVALID_DATE_RANGE', 'Start date cannot be later than end date.');
    }
    intervals = [{ startDate: s, endDate: e }];
  } else if (defaultPreset && defaultPreset !== 'ALL') {
    return resolveDateIntervals({ preset: defaultPreset, timezone: tz }, { defaultPreset: null, defaultTimezone: tz });
  } else {
    return null;
  }

  const merged = mergeCalendarIntervals(intervals);
  const utcRanges = merged.map(({ startDate, endDate }) => ({
    startDate,
    endDate,
    startUtc: dayBoundsUtc(startDate, tz).startUtc,
    endUtc: dayBoundsUtc(endDate, tz).endUtc,
  }));

  return {
    timezone: tz,
    preset: rawPreset || (merged.length > 1 ? 'MULTIPLE_RANGES' : rawSingle ? 'SINGLE_DATE' : 'CUSTOM_RANGE'),
    intervals: merged,
    utcRanges,
  };
};

/**
 * Builds a MongoDB query clause matching ANY of the resolved UTC intervals
 * against one or more Date fields (e.g. ['createdAt'] or ['completedAt', 'createdAt']).
 */
export const buildDateIntervalsMongoClause = (resolved, fieldNames = ['createdAt']) => {
  if (!resolved || !resolved.utcRanges?.length) return null;
  const fields = Array.isArray(fieldNames) ? fieldNames : [fieldNames];
  const clauses = [];

  for (const r of resolved.utcRanges) {
    for (const f of fields) {
      clauses.push({ [f]: { $gte: r.startUtc, $lte: r.endUtc } });
    }
  }

  if (clauses.length === 1) return clauses[0];
  return { $or: clauses };
};

/**
 * Builds a MongoDB query clause for PatientVisit matching either `visitDateBucket`
 * OR timezone-accurate `createdAt` UTC bounds (handling legacy UTC buckets safely).
 */
export const buildVisitDateMongoClause = (resolved) => {
  if (!resolved || !resolved.utcRanges?.length) return null;
  const clauses = [];
  for (const r of resolved.utcRanges) {
    clauses.push({ createdAt: { $gte: r.startUtc, $lte: r.endUtc } });
    if (r.startDate === r.endDate) {
      clauses.push({ visitDateBucket: r.startDate });
    } else {
      clauses.push({ visitDateBucket: { $gte: r.startDate, $lte: r.endDate } });
    }
  }
  return clauses.length === 1 ? clauses[0] : { $or: clauses };
};
