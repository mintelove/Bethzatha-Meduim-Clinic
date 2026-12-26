import { describe, it, expect } from 'vitest';
import {
  normalizeOpdDoctors,
  formatOpdDoctorLabel,
  buildOpdDoctorSelectOptions,
} from '../hooks/useOpdDoctors';

describe('useOpdDoctors helpers', () => {
  it('deduplicates by _id, sorts OPD_DOCTOR before SYSTEM_ADMIN, and preserves role metadata', () => {
    const raw = [
      { _id: 'adm1', username: 'admin', displayName: 'Clinic Admin', role: 'SYSTEM_ADMIN' },
      { _id: 'doc2', username: 'opd2', displayName: 'OPD 2' },
      { _id: 'doc1', username: 'opd1', displayName: 'OPD 1', role: 'OPD_DOCTOR' },
      { _id: 'doc2', username: 'opd2', displayName: 'OPD 2', role: 'OPD_DOCTOR' },
      { _id: 'adm1', username: 'admin', displayName: 'Clinic Admin' },
      null,
    ];

    const normalized = normalizeOpdDoctors(raw);
    expect(normalized).toHaveLength(3);
    expect(normalized.map((d) => d._id)).toEqual(['doc1', 'doc2', 'adm1']);
    expect(formatOpdDoctorLabel(normalized[0])).toBe('OPD 1');
    expect(formatOpdDoctorLabel(normalized[2])).toBe('Clinic Admin (Admin / OPD)');
  });

  it('provides clear dynamic-loading, error fallback, and general queue options', () => {
    const loadingOpts = buildOpdDoctorSelectOptions([], {
      loading: true,
      includeGeneralQueue: true,
    });
    expect(loadingOpts[0].label).toMatch(/Loading OPD doctors/i);

    const placeholderErrOpts = buildOpdDoctorSelectOptions([], {
      error: 'Network error',
      includeGeneralQueue: false,
      placeholderLabel: '— Select OPD doctor —',
    });
    expect(placeholderErrOpts[0].label).toMatch(/Unable to load OPD options/i);

    const loadedOpts = buildOpdDoctorSelectOptions(
      [
        { _id: 'd1', username: 'opd1', displayName: 'Dr. Dawit', role: 'OPD_DOCTOR' },
        { _id: 'a1', username: 'admin', displayName: 'Admin', role: 'SYSTEM_ADMIN' },
      ],
      { includeGeneralQueue: true, generalQueueLabel: 'General OPD Queue' }
    );
    expect(loadedOpts.map((o) => o.label)).toEqual([
      'Dr. Dawit',
      'Admin (Admin / OPD)',
      'General OPD Queue',
    ]);
  });
});
