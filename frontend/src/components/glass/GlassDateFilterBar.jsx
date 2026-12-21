import { useEffect, useMemo, useState } from 'react';
import { Filter, RotateCcw, Lock, Plus, Trash2, CalendarRange } from 'lucide-react';
import { GlassPanel, GlassSelect, GlassInput, GlassButton } from './index';
import { CLINIC_TIMEZONE, getClinicTodayYmd } from '../../utils/dateFilter';

const PRESET_OPTIONS = [
  { value: 'ALL', label: 'All Dates' },
  { value: 'TODAY', label: 'Today' },
  { value: 'YESTERDAY', label: 'Yesterday' },
  { value: 'THIS_WEEK', label: 'This Week' },
  { value: 'LAST_WEEK', label: 'Last Week' },
  { value: 'THIS_MONTH', label: 'This Month' },
  { value: 'LAST_MONTH', label: 'Last Month' },
  { value: 'SINGLE_DATE', label: 'Single Date' },
  { value: 'CUSTOM_RANGE', label: 'Custom Date Range' },
  { value: 'MULTIPLE_RANGES', label: 'Multiple Date Intervals' },
];

export default function GlassDateFilterBar({
  value,
  onChange,
  rightActions = null,
  storageKey = null,
  defaultPreset = 'THIS_MONTH',
  clearPreset = null,
  reportingLimit = null,
  compact = false,
  allowMultipleRanges = true,
  label = 'Date Period',
  clearLabel = 'Clear Filter',
}) {
  const todayStr = getClinicTodayYmd();

  const normalizeState = (src = {}) => ({
    preset: src.preset || defaultPreset,
    singleDate: src.singleDate || todayStr,
    startDate: src.startDate || todayStr,
    endDate: src.endDate || todayStr,
    dateRanges:
      Array.isArray(src.dateRanges) && src.dateRanges.length > 0
        ? src.dateRanges.map((r) => ({
            startDate: r.startDate || todayStr,
            endDate: r.endDate || r.startDate || todayStr,
          }))
        : [{ startDate: todayStr, endDate: todayStr }],
    timezone: src.timezone || CLINIC_TIMEZONE,
  });

  const [draft, setDraft] = useState(() => normalizeState(value));
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    if (value) {
      setDraft(normalizeState(value));
      setValidationError('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    value?.preset,
    value?.singleDate,
    value?.startDate,
    value?.endDate,
    JSON.stringify(value?.dateRanges || []),
  ]);

  const isRestricted = Boolean(reportingLimit?.isRestricted);
  const maxDays = Number(reportingLimit?.maxDays || 0);
  const minDate = isRestricted ? reportingLimit?.minAllowedDate : undefined;
  const maxDate = isRestricted ? reportingLimit?.maxAllowedDate || todayStr : undefined;

  const allowedPresetOptions = useMemo(() => {
    const base = allowMultipleRanges
      ? PRESET_OPTIONS
      : PRESET_OPTIONS.filter((opt) => opt.value !== 'MULTIPLE_RANGES');
    if (!isRestricted || !maxDays) return base;
    return base.filter((opt) => {
      if (['TODAY', 'SINGLE_DATE', 'CUSTOM_RANGE', 'MULTIPLE_RANGES'].includes(opt.value)) return true;
      if (opt.value === 'YESTERDAY') return maxDays >= 2;
      if (opt.value === 'THIS_WEEK') return maxDays >= 7;
      if (opt.value === 'LAST_WEEK') return maxDays >= 14;
      if (opt.value === 'THIS_MONTH') return maxDays >= 31;
      if (opt.value === 'LAST_MONTH' || opt.value === 'ALL') return false;
      return false;
    });
  }, [isRestricted, maxDays, allowMultipleRanges]);

  const validateDraft = (next) => {
    if (next.preset === 'CUSTOM_RANGE') {
      if (next.startDate && next.endDate && next.startDate > next.endDate) {
        return 'Start date cannot be later than end date.';
      }
      if (minDate && next.startDate && next.startDate < minDate) {
        return `Selected date cannot be earlier than ${minDate}.`;
      }
    }
    if (next.preset === 'MULTIPLE_RANGES') {
      if (!Array.isArray(next.dateRanges) || next.dateRanges.length === 0) {
        return 'Add at least one date interval.';
      }
      for (let i = 0; i < next.dateRanges.length; i += 1) {
        const r = next.dateRanges[i];
        if (!r.startDate || !r.endDate) {
          return `Interval ${i + 1} requires both start and end dates.`;
        }
        if (r.startDate > r.endDate) {
          return `Interval ${i + 1}: start date (${r.startDate}) cannot be after end date (${r.endDate}).`;
        }
        if (minDate && r.startDate < minDate) {
          return `Interval ${i + 1}: date cannot be earlier than ${minDate}.`;
        }
      }
    }
    return '';
  };

  const applyFilter = (next = draft) => {
    const err = validateDraft(next);
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError('');
    if (storageKey) {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Ignore storage error
      }
    }
    onChange(next);
  };

  const handleReset = () => {
    const targetPreset = clearPreset || defaultPreset;
    const resetVal = {
      preset: targetPreset,
      singleDate: todayStr,
      startDate: minDate && minDate > todayStr ? minDate : todayStr,
      endDate: todayStr,
      dateRanges: [{ startDate: todayStr, endDate: todayStr }],
      timezone: CLINIC_TIMEZONE,
    };
    setDraft(resetVal);
    setValidationError('');
    applyFilter(resetVal);
  };

  const updateInterval = (idx, key, val) => {
    setValidationError('');
    setDraft((prev) => {
      const nextRanges = prev.dateRanges.map((r, i) =>
        i === idx ? { ...r, [key]: val } : r
      );
      return { ...prev, dateRanges: nextRanges };
    });
  };

  const addInterval = () => {
    setValidationError('');
    setDraft((prev) => {
      if (prev.dateRanges.length >= 10) return prev;
      return {
        ...prev,
        dateRanges: [...prev.dateRanges, { startDate: todayStr, endDate: todayStr }],
      };
    });
  };

  const removeInterval = (idx) => {
    setValidationError('');
    setDraft((prev) => ({
      ...prev,
      dateRanges:
        prev.dateRanges.length > 1
          ? prev.dateRanges.filter((_, i) => i !== idx)
          : [{ startDate: todayStr, endDate: todayStr }],
    }));
  };

  const activeSummaryText = useMemo(() => {
    const active = value || draft;
    if (active.preset === 'ALL') return 'All Dates';
    if (active.preset === 'SINGLE_DATE' && active.singleDate) return active.singleDate;
    if (active.preset === 'CUSTOM_RANGE' && active.startDate && active.endDate) {
      return `${active.startDate} → ${active.endDate}`;
    }
    if (active.preset === 'MULTIPLE_RANGES' && active.dateRanges?.length) {
      return active.dateRanges.map((r) => `${r.startDate} → ${r.endDate}`).join('  |  ');
    }
    const found = PRESET_OPTIONS.find((p) => p.value === active.preset);
    return found ? found.label : active.preset;
  }, [value, draft]);

  const content = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.7rem',
          alignItems: 'end',
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))',
            gap: '0.65rem',
            flex: 1,
            minWidth: 'min(240px, 100%)',
          }}
        >
          <GlassSelect
            label={label}
            value={draft.preset}
            onChange={(e) => {
              const nextPreset = e.target.value;
              const updated = { ...draft, preset: nextPreset };
              setDraft(updated);
              setValidationError('');
              if (nextPreset !== 'MULTIPLE_RANGES') {
                applyFilter(updated);
              }
            }}
            options={allowedPresetOptions}
          />

          {draft.preset === 'SINGLE_DATE' && (
            <GlassInput
              type="date"
              label="Select Date"
              min={minDate}
              max={maxDate}
              value={draft.singleDate}
              onChange={(e) => {
                const updated = { ...draft, singleDate: e.target.value };
                setDraft(updated);
                setValidationError('');
                if (e.target.value) applyFilter(updated);
              }}
            />
          )}

          {draft.preset === 'CUSTOM_RANGE' && (
            <>
              <GlassInput
                type="date"
                label="Start Date"
                min={minDate}
                max={maxDate}
                value={draft.startDate}
                onChange={(e) => {
                  const updated = { ...draft, startDate: e.target.value };
                  setDraft(updated);
                  setValidationError('');
                  if (updated.startDate && updated.endDate && updated.startDate <= updated.endDate) {
                    applyFilter(updated);
                  }
                }}
              />
              <GlassInput
                type="date"
                label="End Date"
                min={minDate}
                max={maxDate}
                value={draft.endDate}
                onChange={(e) => {
                  const updated = { ...draft, endDate: e.target.value };
                  setDraft(updated);
                  setValidationError('');
                  if (updated.startDate && updated.endDate && updated.startDate <= updated.endDate) {
                    applyFilter(updated);
                  }
                }}
              />
            </>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {isRestricted && (
            <span
              className="glass-sidebar__badge"
              title={`Your access is limited to the last ${maxDays} days`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.74rem' }}
            >
              <Lock size={11} />
              <span>Max {maxDays}d window</span>
            </span>
          )}
          <GlassButton size="sm" leftIcon={<Filter size={14} />} onClick={() => applyFilter(draft)}>
            Apply Filter
          </GlassButton>
          <GlassButton size="sm" variant="ghost" leftIcon={<RotateCcw size={14} />} onClick={handleReset}>
            {clearLabel}
          </GlassButton>
          {rightActions}
        </div>
      </div>

      {draft.preset === 'MULTIPLE_RANGES' && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
            padding: '0.65rem 0.75rem',
            borderRadius: '0.75rem',
            border: '1px solid var(--glass-border)',
            background: 'rgba(255, 255, 255, 0.03)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-secondary)' }}>
              <CalendarRange size={14} />
              Date Intervals (records matching ANY interval — Africa/Addis_Ababa)
            </span>
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<Plus size={13} />}
              onClick={addInterval}
              disabled={draft.dateRanges.length >= 10}
            >
              Add Interval
            </GlassButton>
          </div>
          {draft.dateRanges.map((interval, idx) => (
            <div
              key={idx}
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(130px, 1fr) minmax(130px, 1fr) auto',
                gap: '0.55rem',
                alignItems: 'end',
              }}
            >
              <GlassInput
                type="date"
                label={`Interval ${idx + 1} Start`}
                min={minDate}
                max={maxDate}
                value={interval.startDate}
                onChange={(e) => updateInterval(idx, 'startDate', e.target.value)}
              />
              <GlassInput
                type="date"
                label={`Interval ${idx + 1} End`}
                min={minDate}
                max={maxDate}
                value={interval.endDate}
                onChange={(e) => updateInterval(idx, 'endDate', e.target.value)}
              />
              <GlassButton
                size="sm"
                variant="ghost"
                aria-label={`Remove interval ${idx + 1}`}
                onClick={() => removeInterval(idx)}
                leftIcon={<Trash2 size={14} />}
              />
            </div>
          ))}
        </div>
      )}

      {validationError && (
        <div role="alert" style={{ fontSize: '0.78rem', color: 'var(--status-danger, #f87171)', fontWeight: 600 }}>
          {validationError}
        </div>
      )}

      {activeSummaryText && draft.preset !== 'TODAY' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', fontSize: '0.74rem', color: 'var(--text-muted)' }}>
          <span className="glass-sidebar__badge" style={{ fontSize: '0.71rem' }}>
            {activeSummaryText}
          </span>
          <span>Timezone: {CLINIC_TIMEZONE}</span>
        </div>
      )}
    </div>
  );

  if (compact) return content;
  return <GlassPanel>{content}</GlassPanel>;
}
