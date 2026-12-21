export const CLINIC_TIMEZONE = 'Africa/Addis_Ababa';

/**
 * Returns the current YYYY-MM-DD calendar date in Ethiopia local time (Africa/Addis_Ababa),
 * avoiding UTC midnight boundary bugs.
 */
export const getClinicTodayYmd = (date = new Date(), timeZone = CLINIC_TIMEZONE) => {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    if (map.year && map.month && map.day) {
      return `${map.year}-${map.month}-${map.day}`;
    }
  } catch {
    // Fallback below: UTC+3 fixed offset for Africa/Addis_Ababa
  }
  return new Date(date.getTime() + 3 * 3600 * 1000).toISOString().slice(0, 10);
};

export const createEmptyInterval = (today = getClinicTodayYmd()) => ({
  startDate: today,
  endDate: today,
});

export const createDefaultDateFilter = (defaultPreset = 'ALL') => {
  const today = getClinicTodayYmd();
  return {
    preset: defaultPreset,
    singleDate: today,
    startDate: today,
    endDate: today,
    dateRanges: [{ startDate: today, endDate: today }],
    timezone: CLINIC_TIMEZONE,
  };
};

export const serializeDateRanges = (ranges = []) =>
  (Array.isArray(ranges) ? ranges : [])
    .filter((r) => r && (r.startDate || r.endDate))
    .map((r) => {
      const s = String(r.startDate || r.endDate).trim().slice(0, 10);
      const e = String(r.endDate || r.startDate).trim().slice(0, 10);
      return `${s}..${e}`;
    })
    .filter(Boolean)
    .join(',');

export const parseDateRangesParam = (raw = '') => {
  if (!raw || typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed);
      if (Array.isArray(arr)) {
        return arr
          .filter((it) => it && (it.startDate || it.endDate))
          .map((it) => ({
            startDate: String(it.startDate || it.endDate).slice(0, 10),
            endDate: String(it.endDate || it.startDate).slice(0, 10),
          }));
      }
    } catch {
      return [];
    }
  }
  return trimmed
    .split(',')
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const [startDate, endDate] = chunk.split('..').map((s) => s.trim());
      return { startDate, endDate: endDate || startDate };
    });
};

/**
 * Converts a GlassDateFilterBar state object into clean backend query params.
 */
export const buildDateFilterQueryParams = (filter) => {
  if (!filter || !filter.preset) return {};
  const tz = filter.timezone || CLINIC_TIMEZONE;
  const preset = String(filter.preset).toUpperCase();

  if (preset === 'ALL') {
    return { preset: 'ALL', timezone: tz };
  }
  if (preset === 'SINGLE_DATE') {
    return filter.singleDate
      ? { preset: 'SINGLE_DATE', singleDate: filter.singleDate, date: filter.singleDate, timezone: tz }
      : { preset: 'ALL', timezone: tz };
  }
  if (preset === 'CUSTOM_RANGE') {
    const startDate = filter.startDate || filter.endDate;
    const endDate = filter.endDate || filter.startDate;
    return startDate && endDate
      ? { preset: 'CUSTOM_RANGE', startDate, endDate, timezone: tz }
      : { preset: 'ALL', timezone: tz };
  }
  if (preset === 'MULTIPLE_RANGES') {
    const serialized = serializeDateRanges(filter.dateRanges);
    return serialized
      ? { preset: 'MULTIPLE_RANGES', dateRanges: serialized, timezone: tz }
      : { preset: 'ALL', timezone: tz };
  }
  return { preset, timezone: tz };
};

export const parseDateFilterFromSearchParams = (searchParams, defaultPreset = 'ALL') => {
  const today = getClinicTodayYmd();
  const presetParam = (searchParams.get('datePreset') || searchParams.get('preset') || '').toUpperCase();
  const singleParam = searchParams.get('singleDate') || searchParams.get('date') || '';
  const startParam = searchParams.get('startDate') || '';
  const endParam = searchParams.get('endDate') || '';
  const rangesParam = searchParams.get('dateRanges') || '';

  const parsedRanges = parseDateRangesParam(rangesParam);

  let preset = defaultPreset;
  if (presetParam) {
    preset = presetParam;
  } else if (parsedRanges.length > 0) {
    preset = 'MULTIPLE_RANGES';
  } else if (startParam || endParam) {
    preset = 'CUSTOM_RANGE';
  } else if (singleParam) {
    preset = 'SINGLE_DATE';
  }

  return {
    preset,
    singleDate: singleParam || today,
    startDate: startParam || today,
    endDate: endParam || today,
    dateRanges: parsedRanges.length > 0 ? parsedRanges : [{ startDate: today, endDate: today }],
    timezone: CLINIC_TIMEZONE,
  };
};

export const applyDateFilterToSearchParams = (params, filter, defaultPreset = 'ALL') => {
  if (!filter) return;
  const preset = String(filter.preset || defaultPreset).toUpperCase();
  if (preset && preset !== defaultPreset) {
    params.set('datePreset', preset);
  }
  if (preset === 'SINGLE_DATE' && filter.singleDate) {
    params.set('singleDate', filter.singleDate);
  } else if (preset === 'CUSTOM_RANGE') {
    if (filter.startDate) params.set('startDate', filter.startDate);
    if (filter.endDate) params.set('endDate', filter.endDate);
  } else if (preset === 'MULTIPLE_RANGES') {
    const serialized = serializeDateRanges(filter.dateRanges);
    if (serialized) params.set('dateRanges', serialized);
  }
};
