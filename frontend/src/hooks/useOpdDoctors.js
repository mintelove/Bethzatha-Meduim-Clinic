import { useCallback, useEffect, useMemo, useState } from 'react';
import { labService } from '../services/lab.service';

/**
 * Deduplicate and consistently sort active OPD doctor/physician options
 * returned from backend sources (OPD_DOCTOR first, SYSTEM_ADMIN acting as OPD next).
 */
export function normalizeOpdDoctors(list = []) {
  if (!Array.isArray(list)) return [];
  const byId = new Map();
  for (const item of list) {
    if (!item || !item._id) continue;
    const id = String(item._id);
    const existing = byId.get(id);
    if (!existing) {
      byId.set(id, {
        ...item,
        _id: id,
        displayName: item.displayName || item.username || 'OPD Doctor',
        username: item.username || '',
        role: item.role || 'OPD_DOCTOR',
      });
    } else if (!existing.role && item.role) {
      byId.set(id, { ...existing, role: item.role });
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    const roleRank = (r) => (r === 'OPD_DOCTOR' ? 0 : r === 'SYSTEM_ADMIN' ? 1 : 2);
    const diff = roleRank(a.role) - roleRank(b.role);
    if (diff !== 0) return diff;
    return String(a.displayName || a.username).localeCompare(String(b.displayName || b.username));
  });
}

export function formatOpdDoctorLabel(doc) {
  if (!doc) return 'General OPD Queue';
  const base = doc.displayName || doc.username || 'OPD Doctor';
  if (doc.role === 'SYSTEM_ADMIN') {
    return `${base} (Admin / OPD)`;
  }
  return base;
}

export function filterOpdDoctors(doctors = [], searchQuery = '') {
  const needle = String(searchQuery || '').trim().toLowerCase();
  if (!needle) return doctors;
  return doctors.filter((doc) =>
    `${doc.displayName || ''} ${doc.username || ''} ${doc.role || ''}`
      .toLowerCase()
      .includes(needle)
  );
}

/**
 * Builds deduplicated <GlassSelect> options with clear dynamic-loading / fallback labels.
 */
export function buildOpdDoctorSelectOptions(
  doctors = [],
  {
    search = '',
    loading = false,
    error = '',
    includeGeneralQueue = true,
    generalQueueLabel = 'General OPD Queue',
    placeholderLabel = '',
  } = {}
) {
  const filtered = filterOpdDoctors(doctors, search);
  const options = [];

  if (placeholderLabel) {
    options.push({
      value: '',
      label: loading
        ? 'Loading OPD options...'
        : error && doctors.length === 0
        ? 'Unable to load OPD options — retry or use General Queue'
        : placeholderLabel,
    });
  }

  for (const doc of filtered) {
    options.push({
      value: doc._id,
      label: formatOpdDoctorLabel(doc),
    });
  }

  if (includeGeneralQueue) {
    options.push({
      value: '',
      label:
        loading && filtered.length === 0
          ? 'Loading OPD doctors... (General OPD Queue)'
          : generalQueueLabel,
    });
  } else if (!placeholderLabel && filtered.length === 0) {
    options.push({
      value: '',
      label: loading
        ? 'Loading OPD options...'
        : error
        ? 'Failed to load OPD doctors'
        : 'No matching OPD doctor found',
    });
  }

  return options;
}

/**
 * Shared dynamic loader for all active OPD doctor/physician selections across the clinic.
 * Automatically deduplicates results and exposes loading/error/refresh states.
 */
export function useOpdDoctors({ enabled = true, fallbackDoctors = [] } = {}) {
  const [rawDoctors, setRawDoctors] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (!enabled || typeof labService?.getOpdDoctors !== 'function') {
      return [];
    }
    setLoading(true);
    setError('');
    try {
      const docs = await labService.getOpdDoctors();
      const normalized = normalizeOpdDoctors(docs);
      setRawDoctors(normalized);
      return normalized;
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to load OPD doctor list.');
      return [];
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    if (typeof labService?.getOpdDoctors !== 'function') return;
    setLoading(true);
    setError('');
    Promise.resolve(labService.getOpdDoctors())
      .then((docs) => {
        if (active) setRawDoctors(normalizeOpdDoctors(docs));
      })
      .catch((err) => {
        if (active) {
          setError(err?.response?.data?.message || 'Unable to load OPD doctor list.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [enabled]);

  const doctors = useMemo(
    () => normalizeOpdDoctors([...(rawDoctors || []), ...(fallbackDoctors || [])]),
    [rawDoctors, fallbackDoctors]
  );

  return { doctors, loading, error, refresh };
}

export default useOpdDoctors;
