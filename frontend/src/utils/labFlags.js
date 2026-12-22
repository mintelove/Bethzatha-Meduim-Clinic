export const LAB_FLAG_OPTIONS = [
  { value: 'PENDING', label: 'PENDING' },
  { value: 'NORMAL', label: 'NORMAL' },
  { value: 'LOW', label: 'LOW' },
  { value: 'HIGH', label: 'HIGH' },
  { value: 'CRITICAL_HIGH', label: 'CRITICAL HIGH' },
  { value: 'CRITICAL_LOW', label: 'CRITICAL LOW' },
  { value: 'ABNORMAL', label: 'ABNORMAL' },
  { value: 'POSITIVE', label: 'POSITIVE' },
  { value: 'NEGATIVE', label: 'NEGATIVE' },
  { value: 'REACTIVE', label: 'REACTIVE' },
  { value: 'NON_REACTIVE', label: 'NON-REACTIVE' },
  { value: 'INDETERMINATE', label: 'INDETERMINATE' },
  { value: 'NOT_APPLICABLE', label: 'NOT APPLICABLE' },
  { value: 'REFERENCE_RANGE_MISSING', label: 'RANGE MISSING' },
];

export const LAB_FLAG_META = {
  HIGH: {
    key: 'HIGH',
    label: 'HIGH',
    isAlert: false,
    color: '#ef4444',
    bg: 'rgba(239, 68, 68, 0.16)',
    border: 'rgba(239, 68, 68, 0.58)',
  },
  LOW: {
    key: 'LOW',
    label: 'LOW',
    isAlert: false,
    color: '#eab308',
    bg: 'rgba(234, 179, 8, 0.18)',
    border: 'rgba(234, 179, 8, 0.6)',
  },
  NORMAL: {
    key: 'NORMAL',
    label: 'NORMAL',
    isAlert: false,
    color: '#22c55e',
    bg: 'rgba(34, 197, 94, 0.16)',
    border: 'rgba(34, 197, 94, 0.52)',
  },
  POSITIVE: {
    key: 'POSITIVE',
    label: 'POSITIVE',
    isAlert: true,
    color: '#ef4444',
    bg: 'rgba(239, 68, 68, 0.16)',
    border: 'rgba(239, 68, 68, 0.55)',
  },
  REACTIVE: {
    key: 'REACTIVE',
    label: 'REACTIVE',
    isAlert: true,
    color: '#ef4444',
    bg: 'rgba(239, 68, 68, 0.18)',
    border: 'rgba(239, 68, 68, 0.6)',
  },
  NEGATIVE: {
    key: 'NEGATIVE',
    label: 'NEGATIVE',
    isAlert: false,
    color: '#22c55e',
    bg: 'rgba(34, 197, 94, 0.14)',
    border: 'rgba(34, 197, 94, 0.45)',
  },
  NON_REACTIVE: {
    key: 'NON_REACTIVE',
    label: 'NON-REACTIVE',
    isAlert: false,
    color: '#22c55e',
    bg: 'rgba(34, 197, 94, 0.14)',
    border: 'rgba(34, 197, 94, 0.45)',
  },
  INDETERMINATE: {
    key: 'INDETERMINATE',
    label: 'INDETERMINATE',
    isAlert: true,
    color: '#f59e0b',
    bg: 'rgba(245, 158, 11, 0.18)',
    border: 'rgba(245, 158, 11, 0.55)',
  },
  NOT_APPLICABLE: {
    key: 'NOT_APPLICABLE',
    label: 'N/A',
    isAlert: false,
    color: '#94a3b8',
    bg: 'rgba(148, 163, 184, 0.12)',
    border: 'rgba(148, 163, 184, 0.3)',
  },
  REFERENCE_RANGE_MISSING: {
    key: 'REFERENCE_RANGE_MISSING',
    label: 'NO REF RANGE',
    isAlert: true,
    color: '#f59e0b',
    bg: 'rgba(245, 158, 11, 0.16)',
    border: 'rgba(245, 158, 11, 0.5)',
  },
  CRITICAL_HIGH: {
    key: 'CRITICAL_HIGH',
    label: 'CRITICAL HIGH',
    isAlert: true,
    color: '#f87171',
    bg: 'rgba(153, 27, 27, 0.34)',
    border: '#b91c1c',
  },
  CRITICAL_LOW: {
    key: 'CRITICAL_LOW',
    label: 'CRITICAL LOW',
    isAlert: true,
    color: '#fb923c',
    bg: 'rgba(234, 88, 12, 0.24)',
    border: '#ea580c',
  },
  CRITICAL: {
    key: 'CRITICAL',
    label: 'CRITICAL',
    isAlert: true,
    color: '#f87171',
    bg: 'rgba(153, 27, 27, 0.34)',
    border: '#b91c1c',
  },
  ABNORMAL: {
    key: 'ABNORMAL',
    label: 'ABNORMAL',
    isAlert: true,
    color: '#f97316',
    bg: 'rgba(249, 115, 22, 0.18)',
    border: 'rgba(249, 115, 22, 0.55)',
  },
  PENDING: {
    key: 'PENDING',
    label: 'PENDING',
    isAlert: false,
    color: '#94a3b8',
    bg: 'rgba(148, 163, 184, 0.14)',
    border: 'rgba(148, 163, 184, 0.35)',
  },
};

export const getLabFlagMeta = (flag) =>
  LAB_FLAG_META[String(flag || 'PENDING').toUpperCase()] || LAB_FLAG_META.PENDING;

export const resolvePatientReferenceRange = (template, patient = null) => {
  if (!template) return null;
  const patientSex = patient?.sex ? String(patient.sex).toUpperCase() : null;
  const patientAge = patient?.ageYears != null ? Number(patient.ageYears) : null;
  const patientPregnant = Boolean(patient?.isPregnant);

  if (Array.isArray(template.sexRanges) && template.sexRanges.length > 0) {
    const matchesRule = (r) => {
      const ruleSex = String(r.sex || 'ANY').toUpperCase();
      const sexOk = ruleSex === 'ANY' || ruleSex === 'BOTH' || (patientSex && ruleSex === patientSex);
      if (!sexOk) return false;
      if (r.isPregnant && !patientPregnant) return false;
      const ageGroup = String(r.ageGroup || 'ALL').toUpperCase();
      if (ageGroup === 'CHILD' && (patientAge == null || patientAge >= 18)) return false;
      if (ageGroup === 'ADULT' && (patientAge == null || patientAge < 18)) return false;
      if (r.minAge != null && (patientAge == null || patientAge < Number(r.minAge))) return false;
      if (r.maxAge != null && (patientAge == null || patientAge > Number(r.maxAge))) return false;
      return true;
    };

    const matching = template.sexRanges.filter(matchesRule);
    matching.sort((a, b) => {
      const score = (r) =>
        (r.isPregnant && patientPregnant ? 8 : 0) +
        (r.sex === patientSex ? 4 : 0) +
        (r.ageGroup === 'CUSTOM' || r.minAge != null || r.maxAge != null ? 2 : 0) +
        (r.ageGroup === 'ADULT' || r.ageGroup === 'CHILD' ? 1 : 0);
      return score(b) - score(a);
    });

    const matched = matching[0];
    if (matched) {
      return {
        minNormal: matched.minNormal ?? template.minNormal ?? null,
        maxNormal: matched.maxNormal ?? template.maxNormal ?? null,
        criticalMin: matched.criticalMin ?? template.criticalMin ?? null,
        criticalMax: matched.criticalMax ?? template.criticalMax ?? null,
        qualitativeReference: matched.qualitativeReference || template.qualitativeReference || '',
        referenceRangeText:
          matched.referenceRangeText ||
          matched.qualitativeReference ||
          template.referenceRangeText ||
          template.qualitativeReference ||
          '',
      };
    }
  }

  return {
    minNormal: template.minNormal ?? null,
    maxNormal: template.maxNormal ?? null,
    criticalMin: template.criticalMin ?? null,
    criticalMax: template.criticalMax ?? null,
    qualitativeReference: template.qualitativeReference || '',
    referenceRangeText: template.referenceRangeText || template.qualitativeReference || '',
  };
};

export const computeClientFlag = (valueStr, template, currentFlag = 'PENDING', patient = null) => {
  const trimmed = String(valueStr ?? '').trim();
  if (trimmed === '') {
    return 'PENDING';
  }
  const effective = resolvePatientReferenceRange(template, patient);
  if (effective && template?.inputType === 'NUMBER') {
    const num = Number(trimmed);
    const hasValidBounds =
      effective.minNormal != null ||
      effective.maxNormal != null ||
      effective.criticalMin != null ||
      effective.criticalMax != null;
    if (!Number.isNaN(num)) {
      if (!hasValidBounds) return 'REFERENCE_RANGE_MISSING';
      if (effective.criticalMax != null && num >= effective.criticalMax) return 'CRITICAL_HIGH';
      if (effective.criticalMin != null && num <= effective.criticalMin) return 'CRITICAL_LOW';
      if (effective.maxNormal != null && num > effective.maxNormal) return 'HIGH';
      if (effective.minNormal != null && num < effective.minNormal) return 'LOW';
      return 'NORMAL';
    }
  }
  return currentFlag && currentFlag !== 'PENDING' ? currentFlag : 'PENDING';
};
