import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { transferService } from '../../services/transfer.service';

/**
 * Reusable dynamic, searchable, grouped Account Recipient Dropdown.
 * Loads real active user accounts from /api/v1/transfers/recipients and preserves:
 *  - Return to Original Sender (when visitId / requestId resolves an exact sender)
 *  - Department broadcasts (All OPD / All Lab / All Radiology / All Receptionist)
 *  - Individual active accounts (zero duplicates)
 *  - Default Admin (always kept separate from Developer Admin)
 */
export default function RecipientSelect({
  label = 'Recipient',
  workflow = 'GENERAL_FORWARD',
  visitId = '',
  requestId = '',
  entityType = '',
  value = '',
  onChange,
  required = false,
  disabled = false,
  searchable = true,
  defaultToOriginalSender = false,
  defaultMode = '',
  helperText = '',
  id,
  name = 'recipient',
}) {
  const generatedId = useId();
  const selectId = id || generatedId;

  const [directory, setDirectory] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const loadRecipients = useCallback(async () => {
    if (typeof transferService?.getRecipients !== 'function') return;
    setLoading(true);
    setError('');
    try {
      const data = await transferService.getRecipients({
        workflow,
        ...(visitId ? { visitId } : {}),
        ...(requestId ? { requestId } : {}),
        ...(entityType ? { entityType } : {}),
      });
      setDirectory(data || null);
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to load recipient accounts.');
    } finally {
      setLoading(false);
    }
  }, [workflow, visitId, requestId, entityType]);

  useEffect(() => {
    loadRecipients();
  }, [loadRecipients]);

  const allOptions = useMemo(() => directory?.options || [], [directory]);

  // Apply smart default selection when directory arrives and no value is selected yet
  useEffect(() => {
    if (!onChange || !allOptions.length || value) return;
    let pick = null;
    if (defaultToOriginalSender) {
      pick = allOptions.find((o) => o.isOriginalSender) || null;
    }
    if (!pick && defaultMode) {
      pick = allOptions.find((o) => o.mode === defaultMode) || null;
    }
    if (!pick) {
      pick = allOptions[0] || null;
    }
    if (pick) {
      onChange({
        value: pick.value,
        mode: pick.mode,
        userId: pick.userId || null,
        role: pick.role || '',
        department: pick.department || '',
        label: pick.label,
        isOriginalSender: Boolean(pick.isOriginalSender),
        isDefaultAdmin: Boolean(pick.isDefaultAdmin),
      });
    }
  }, [allOptions, defaultToOriginalSender, defaultMode, onChange, value]);

  const filteredOptions = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return allOptions;
    return allOptions.filter((opt) =>
      `${opt.label || ''} ${opt.subLabel || ''} ${opt.group || ''} ${opt.department || ''} ${opt.role || ''}`
        .toLowerCase()
        .includes(needle)
    );
  }, [allOptions, search]);

  const groupedOptions = useMemo(() => {
    const map = new Map();
    for (const opt of filteredOptions) {
      const grp = opt.group || 'Recipients';
      if (!map.has(grp)) map.set(grp, []);
      map.get(grp).push(opt);
    }
    return Array.from(map.entries());
  }, [filteredOptions]);

  const showSearch = searchable && allOptions.length >= 5;

  const handleSelectChange = (e) => {
    const nextVal = e.target.value;
    const matched = allOptions.find((o) => o.value === nextVal) || null;
    if (onChange) {
      onChange(
        matched
          ? {
              value: matched.value,
              mode: matched.mode,
              userId: matched.userId || null,
              role: matched.role || '',
              department: matched.department || '',
              label: matched.label,
              isOriginalSender: Boolean(matched.isOriginalSender),
              isDefaultAdmin: Boolean(matched.isDefaultAdmin),
            }
          : { value: '', mode: '', userId: null, role: '', department: '', label: '' }
      );
    }
  };

  return (
    <div className="glass-field">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
        <label htmlFor={selectId} className="glass-field__label">
          {label}
          {required ? ' *' : ''}
        </label>
        {error && (
          <button
            type="button"
            onClick={loadRecipients}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              border: 'none',
              background: 'transparent',
              color: 'var(--accent-primary)',
              fontSize: '0.72rem',
              fontWeight: 700,
              cursor: 'pointer',
              padding: 0,
            }}
          >
            <RefreshCw size={11} /> Retry
          </button>
        )}
      </div>

      {showSearch && (
        <div className="glass-field__control-wrap" style={{ marginBottom: '0.22rem' }}>
          <span className="glass-field__icon-left">
            <Search size={13} />
          </span>
          <input
            type="search"
            className="glass-input glass-input--with-left glass-input--search"
            style={{ minHeight: '30px', fontSize: '0.79rem', paddingTop: '0.2rem', paddingBottom: '0.2rem' }}
            placeholder="Search recipient account..."
            aria-label={`Search ${label}`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            disabled={disabled}
          />
        </div>
      )}

      <select
        id={selectId}
        name={name}
        className="glass-select"
        value={value}
        onChange={handleSelectChange}
        disabled={disabled || (loading && allOptions.length === 0)}
        required={required}
      >
        {loading && allOptions.length === 0 && (
          <option value="">Loading recipient accounts...</option>
        )}
        {!loading && error && allOptions.length === 0 && (
          <option value="">Unable to load recipients — click Retry</option>
        )}
        {!loading && !error && groupedOptions.length === 0 && (
          <option value="">No matching recipient account</option>
        )}
        {groupedOptions.map(([groupLabel, items]) => (
          <optgroup key={groupLabel} label={groupLabel}>
            {items.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
                {opt.subLabel && !opt.isOriginalSender && !opt.isDefaultAdmin
                  ? ` (${opt.subLabel})`
                  : ''}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      {(helperText || directory?.originalSender) && !error && (
        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.3 }}>
          {helperText ||
            (directory?.originalSender
              ? `Original sender: ${directory.originalSender.displayName} (${directory.originalSender.department})`
              : '')}
        </span>
      )}
    </div>
  );
}
