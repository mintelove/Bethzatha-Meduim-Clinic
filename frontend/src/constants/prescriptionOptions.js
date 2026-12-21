export const CUSTOM_OPTION = '__CUSTOM__';

export const DOSAGE_OPTIONS = [
  '1 tablet',
  '2 tablets',
  '½ tablet',
  '1 capsule',
  '2 capsules',
  '5 mL',
  '10 mL',
  '1 teaspoon',
  '1 tablespoon',
  '1 drop',
  '2 drops',
  '1 application',
  '1 injection',
];

export const FREQUENCY_OPTIONS = [
  'Once daily',
  'Twice daily',
  'Three times daily',
  'Four times daily',
  'Every 4 hours',
  'Every 6 hours',
  'Every 8 hours',
  'Every 12 hours',
  'Every morning',
  'Every evening',
  'At bedtime',
  'Before meals',
  'After meals',
  'As needed (PRN)',
  'Once only',
];

export const DURATION_OPTIONS = [1, 3, 5, 7, 10, 14, 21, 30];

export const ROUTE_OPTIONS = [
  'ORAL',
  'TOPICAL',
  'INJECTION',
  'IV',
  'IM',
  'SC',
  'OPHTHALMIC',
  'OTIC',
  'NASAL',
  'INHALATION',
  'RECTAL',
  'OTHER',
];

export const TIMING_OPTIONS = [
  'Before meals',
  'With meals',
  'After meals',
  'On an empty stomach',
  'Morning',
  'Evening',
  'At bedtime',
  'As needed (PRN)',
];

export const inferDefaultRoute = (dosageForm = '') => {
  const df = String(dosageForm || '').toUpperCase();
  if (df === 'INJECTION') return 'INJECTION';
  if (df === 'INHALER') return 'INHALATION';
  if (df === 'CREAM' || df === 'OINTMENT' || df === 'GEL') return 'TOPICAL';
  if (df === 'DROPS') return 'OPHTHALMIC';
  return 'ORAL';
};

export const createEmptyRxItem = () => ({
  medicineId: '',
  medicineName: '',
  strength: '',
  dosageForm: '',
  dosage: '',
  dosageCustomMode: false,
  frequency: '',
  frequencyCustomMode: false,
  durationDays: 5,
  durationCustomMode: false,
  quantity: 1,
  route: 'ORAL',
  timing: '',
  instructions: '',
  itemNotes: '',
});

export const normalizeMedLabel = (v = '') =>
  String(v).trim().toLowerCase().replace(/\s+/g, ' ');

export const findCatalogMedicine = (item, catalogList = []) => {
  if (!Array.isArray(catalogList) || catalogList.length === 0) return null;
  if (item?.medicineId) {
    const byId = catalogList.find((m) => String(m._id) === String(item.medicineId));
    if (byId) return byId;
  }
  const targetName = normalizeMedLabel(item?.medicineName || '');
  if (!targetName) return null;
  const targetStrength = normalizeMedLabel(item?.strength || '');
  return (
    catalogList.find((m) => {
      const mFull = normalizeMedLabel(m.medicineName || `${m.genericName || ''} ${m.strength || ''}`);
      const mGen = normalizeMedLabel(m.genericName || '');
      const mStrength = normalizeMedLabel(m.strength || '');
      if (targetName === mFull) return true;
      if (targetName === mGen && (!targetStrength || targetStrength === mStrength)) return true;
      return false;
    }) || null
  );
};

/**
 * Safely composes timing + instructions + per-item notes into the existing
 * backend `instructions` field (max 300 chars) with zero schema breaking changes.
 */
export const composePrescriptionInstructions = (item = {}) => {
  const parts = [];
  const timing = String(item.timing || '').trim();
  const base = String(item.instructions || '').trim();
  const notes = String(item.itemNotes || '').trim();
  if (timing && !base.toLowerCase().includes(timing.toLowerCase())) {
    parts.push(timing);
  }
  if (base) parts.push(base);
  if (notes && !base.toLowerCase().includes(notes.toLowerCase())) {
    parts.push(`Note: ${notes}`);
  }
  return parts.join(' · ').slice(0, 300);
};

/**
 * Reusable validation for medication entries before draft review / submission.
 */
export const validatePrescriptionItems = (rxItems = []) => {
  const nonBlankRows = rxItems.filter(
    (i) =>
      i.medicineId ||
      String(i.medicineName || '').trim() ||
      String(i.dosage || '').trim() ||
      String(i.frequency || '').trim() ||
      String(i.instructions || '').trim() ||
      String(i.timing || '').trim()
  );

  if (nonBlankRows.length === 0) {
    return {
      valid: false,
      message: 'Select or enter at least one medicine before reviewing.',
      errors: [],
      validRows: [],
    };
  }

  const errors = [];
  nonBlankRows.forEach((it, idx) => {
    const missing = [];
    if (!String(it.medicineName || '').trim()) missing.push('medicine name');
    if (!String(it.dosage || '').trim()) missing.push('dosage');
    if (!String(it.frequency || '').trim()) missing.push('frequency');
    const dur = Number(it.durationDays);
    if (!Number.isFinite(dur) || dur < 1 || dur > 365) missing.push('duration (1–365 days)');
    const qty = Number(it.quantity);
    if (!Number.isFinite(qty) || qty < 1 || qty > 1000) missing.push('quantity (1–1000)');
    if (missing.length > 0) {
      errors.push(
        `Line #${idx + 1} (${String(it.medicineName || '').trim() || 'Unnamed'}): missing ${missing.join(', ')}`
      );
    }
  });

  if (errors.length > 0) {
    return {
      valid: false,
      message: `Complete all selected medicine lines before continuing: ${errors.join(' · ')}`,
      errors,
      validRows: nonBlankRows,
    };
  }

  return { valid: true, message: '', errors: [], validRows: nonBlankRows };
};
