/**
 * Advanced Clinical Interpretation Engine (TEMPLATE_ENGINE_V2)
 * Strictly deterministic and data-grounded in Bethzatha Medium Clinic's authorized
 * test types, validated sex/age/pregnancy-specific reference ranges, actual measured
 * results, and optional prior finalized results for the same patient.
 *
 * No fictional tests, no unsupported diagnoses, no treatment prescriptions,
 * no fake AI claims. Every generated interpretation requires review and approval
 * by an authorized clinic laboratory professional or physician before finalization.
 */

import {
  CLINICAL_INTERPRETATION_DISCLAIMER,
  inferInterpretationMode,
  getDefaultWholeTestInterpretationTemplates,
  getDefaultParameterInterpretationTemplates,
  resolveEffectiveRangeEnhanced,
} from '../utils/labInterpretationDefaults.js';

export const RESULT_CLASSIFICATIONS = Object.freeze([
  'PENDING',
  'NORMAL',
  'LOW',
  'HIGH',
  'ABNORMAL',
  'CRITICAL_LOW',
  'CRITICAL_HIGH',
  'CRITICAL',
  'POSITIVE',
  'NEGATIVE',
  'REACTIVE',
  'NON_REACTIVE',
  'INDETERMINATE',
  'NOT_APPLICABLE',
  'REFERENCE_RANGE_MISSING',
]);

const normalizeUnit = (u) =>
  String(u || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/µ/g, 'u')
    .replace(/μ/g, 'u');

const parseNum = (v) => {
  const s = String(v ?? '').trim();
  if (s === '') return null;
  const cleaned = s.replace(/,/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
};

const isQualitativePositive = (s) =>
  /\b(positive|pos|present|seen|detected|found|\+{1,4}|trace|growth|trophozoite|ova|cyst|larva|hyphae|yeast)\b/i.test(s) &&
  !/\b(no|none|not|negative|neg|non-?reactive|absent)\b/i.test(s);

const isQualitativeReactive = (s) =>
  /\breactive\b/i.test(s) && !/\bnon-?reactive\b/i.test(s);

const isQualitativeNonReactive = (s) => /\bnon-?reactive\b/i.test(s);

const isQualitativeNegative = (s) =>
  /\b(negative|neg|none\s*seen|no\s+.*seen|no\s+.*detected|no\s+growth|absent|nil|not\s+detected|not\s+seen)\b/i.test(s);

const isIndeterminateText = (s) =>
  /\b(indeterminate|equivocal|borderline|inconclusive|weakly\s*reactive|faint|repeat)\b/i.test(s);

const isNormalText = (s) =>
  /\b(normal|unremarkable|clear|pale\s*yellow|straw|formed|soft|normocytic\s*normochromic)\b/i.test(s);

/**
 * Classifies a single parameter result safely against the configured reference range.
 * Never returns NORMAL when a numeric reference range is missing or units are incompatible.
 */
export const classifyParameterResult = ({
  param = {},
  template = null,
  patient = null,
} = {}) => {
  const rawVal = String(param.value ?? '').trim();
  if (rawVal === '') {
    return {
      flag: 'PENDING',
      effectiveRange: resolveEffectiveRangeEnhanced(template, patient),
      warning: null,
    };
  }

  // Unit compatibility check (only if both parameter and configured template declare a unit)
  const tplUnit = normalizeUnit(template?.unit);
  const resUnit = normalizeUnit(param.unit);
  if (tplUnit && resUnit && tplUnit !== resUnit) {
    return {
      flag: 'INDETERMINATE',
      effectiveRange: resolveEffectiveRangeEnhanced(template, patient),
      warning: `Unit mismatch for ${param.label || template?.labelEn || param.key}: recorded "${param.unit}" vs configured "${template.unit}". Automated range comparison skipped.`,
    };
  }

  const effective = resolveEffectiveRangeEnhanced(template, patient);
  const isNumericInput = template?.inputType === 'NUMBER';
  const numVal = parseNum(rawVal);

  // Numeric classification
  if (isNumericInput || numVal !== null) {
    const hasBounds = Boolean(
      effective &&
        (effective.minNormal != null ||
          effective.maxNormal != null ||
          effective.criticalMin != null ||
          effective.criticalMax != null)
    );
    if (!hasBounds) {
      // If a clinician manually set an explicit qualitative classification, preserve it; otherwise flag missing range!
      const manual = String(param.flag || '').toUpperCase();
      if (manual && !['PENDING', 'NORMAL'].includes(manual) && RESULT_CLASSIFICATIONS.includes(manual)) {
        return { flag: manual, effectiveRange: effective, warning: `No numeric reference range configured for ${param.label || param.key}.` };
      }
      return {
        flag: 'REFERENCE_RANGE_MISSING',
        effectiveRange: effective,
        warning: `No validated reference range configured for ${param.label || param.key}; cannot classify as Normal automatically.`,
      };
    }

    if (numVal === null) {
      if (isIndeterminateText(rawVal)) {
        return { flag: 'INDETERMINATE', effectiveRange: effective, warning: null };
      }
      return { flag: param.flag && param.flag !== 'PENDING' ? param.flag : 'ABNORMAL', effectiveRange: effective, warning: null };
    }

    if (effective.criticalMax != null && numVal >= effective.criticalMax) {
      return { flag: 'CRITICAL_HIGH', effectiveRange: effective, warning: `CRITICAL HIGH value for ${param.label || param.key} (${rawVal} ${param.unit || template?.unit || ''}). Follow clinic critical-result notification protocol.` };
    }
    if (effective.criticalMin != null && numVal <= effective.criticalMin) {
      return { flag: 'CRITICAL_LOW', effectiveRange: effective, warning: `CRITICAL LOW value for ${param.label || param.key} (${rawVal} ${param.unit || template?.unit || ''}). Follow clinic critical-result notification protocol.` };
    }
    if (effective.maxNormal != null && numVal > effective.maxNormal) {
      return { flag: 'HIGH', effectiveRange: effective, warning: null };
    }
    if (effective.minNormal != null && numVal < effective.minNormal) {
      return { flag: 'LOW', effectiveRange: effective, warning: null };
    }
    return { flag: 'NORMAL', effectiveRange: effective, warning: null };
  }

  // Qualitative / descriptive classification
  const refText = String(effective?.qualitativeReference || effective?.referenceRangeText || '').trim();
  if (isIndeterminateText(rawVal)) return { flag: 'INDETERMINATE', effectiveRange: effective, warning: null };
  if (isQualitativeNonReactive(rawVal)) return { flag: 'NON_REACTIVE', effectiveRange: effective, warning: null };
  if (isQualitativeReactive(rawVal)) return { flag: 'REACTIVE', effectiveRange: effective, warning: null };
  if (isQualitativeNegative(rawVal)) return { flag: 'NEGATIVE', effectiveRange: effective, warning: null };
  if (isQualitativePositive(rawVal)) return { flag: 'POSITIVE', effectiveRange: effective, warning: null };
  if (isNormalText(rawVal)) return { flag: 'NORMAL', effectiveRange: effective, warning: null };

  // Blood group is descriptive, not normal/abnormal
  if (/blood\s*group|abo\s*\/\s*rh/i.test(`${param.key || ''} ${param.label || ''}`)) {
    return { flag: 'NOT_APPLICABLE', effectiveRange: effective, warning: null };
  }

  if (!refText && (!param.flag || param.flag === 'PENDING')) {
    return {
      flag: 'REFERENCE_RANGE_MISSING',
      effectiveRange: effective,
      warning: `No reference standard configured for ${param.label || param.key}; qualified review required.`,
    };
  }

  return {
    flag: param.flag && RESULT_CLASSIFICATIONS.includes(String(param.flag).toUpperCase())
      ? String(param.flag).toUpperCase()
      : 'PENDING',
    effectiveRange: effective,
    warning: null,
  };
};

const isAbnormalFlag = (flag) =>
  ['LOW', 'HIGH', 'ABNORMAL', 'CRITICAL_LOW', 'CRITICAL_HIGH', 'CRITICAL', 'POSITIVE', 'REACTIVE', 'INDETERMINATE'].includes(
    String(flag || '').toUpperCase()
  );

const isCriticalFlag = (flag) =>
  ['CRITICAL_LOW', 'CRITICAL_HIGH', 'CRITICAL'].includes(String(flag || '').toUpperCase());

const formatPatientContext = (patient) => {
  if (!patient) return '';
  const parts = [];
  if (patient.sex) parts.push(String(patient.sex).toLowerCase());
  if (patient.ageYears != null) parts.push(`${patient.ageYears} yrs`);
  if (patient.isPregnant) parts.push('pregnant');
  return parts.join(', ');
};

const buildPreviousResultComparison = (currentParams = [], previousResult = null) => {
  if (!previousResult || !Array.isArray(previousResult.parameters) || previousResult.parameters.length === 0) {
    return '';
  }
  const prevMap = new Map(previousResult.parameters.map((p) => [p.key, p]));
  const changes = [];
  for (const cur of currentParams) {
    if (String(cur.value ?? '').trim() === '') continue;
    const prev = prevMap.get(cur.key);
    if (!prev || String(prev.value ?? '').trim() === '') continue;
    const curN = parseNum(cur.value);
    const prevN = parseNum(prev.value);
    if (curN !== null && prevN !== null && prevN !== 0) {
      const diff = Number((curN - prevN).toFixed(2));
      const pct = Number((((curN - prevN) / Math.abs(prevN)) * 100).toFixed(1));
      if (Math.abs(diff) > 0) {
        const dir = diff > 0 ? 'increased' : 'decreased';
        changes.push(`${cur.label}: ${dir} from ${prev.value} to ${cur.value} ${cur.unit || ''} (${diff > 0 ? '+' : ''}${pct}%)`);
      } else {
        changes.push(`${cur.label}: unchanged at ${cur.value} ${cur.unit || ''}`);
      }
    } else if (String(prev.value).trim() !== String(cur.value).trim()) {
      changes.push(`${cur.label}: changed from "${prev.value}" to "${cur.value}"`);
    }
  }
  if (changes.length === 0) return '';
  const prevDate = previousResult.finalizedAt
    ? new Date(previousResult.finalizedAt).toISOString().slice(0, 10)
    : 'prior visit';
  return `Compared with finalized result from ${prevDate}: ${changes.slice(0, 8).join('; ')}.`;
};

const buildStructuredText = (sections = {}) => {
  const ordered = [
    ['Result Summary', sections.resultSummary],
    ['Abnormal Findings', sections.abnormalFindings],
    ['Clinical Significance', sections.clinicalSignificance],
    ['Possible Clinical Associations', sections.possibleClinicalAssociations],
    ['Previous Result Comparison', sections.previousResultComparison],
    ['Correlation With Clinical Findings', sections.correlationWithClinicalFindings],
    ['Recommendations for Clinical Review', sections.recommendationsForReview],
    ['Limitations', sections.limitations],
  ];
  return ordered
    .filter(([, text]) => text && String(text).trim().length > 0)
    .map(([heading, text]) => `${heading}: ${String(text).trim()}`)
    .join('\n\n');
};

const buildCbcWholeTestInterpretation = ({ measured, abnormal, critical, warnings, tpl, patientCtx, previousComparison }) => {
  const byKey = new Map(measured.map((p) => [p.key, p]));
  const flagOf = (k) => String(byKey.get(k)?.flag || '');
  const valOf = (k) => byKey.get(k)?.value;
  const hgbFlag = flagOf('hgb') || flagOf('hemoglobin');
  const hctFlag = flagOf('hematocrit');
  const wbcFlag = flagOf('wbc') || flagOf('total_wbc');
  const pltFlag = flagOf('plt') || flagOf('platelets');
  const esrFlag = flagOf('esr');
  const eosFlag = flagOf('eosinophils');
  const lymFlag = flagOf('lymphocytes');
  const monoFlag = flagOf('monocytes');
  const mcvFlag = flagOf('mcv');
  const rdwFlag = flagOf('rdw');

  const patterns = [];
  const associations = [];
  const recs = [];

  if (hgbFlag === 'LOW' || hgbFlag === 'CRITICAL_LOW' || hctFlag === 'LOW' || hctFlag === 'CRITICAL_LOW') {
    patterns.push(
      `Reduced oxygen-carrying indices (Hgb: ${valOf('hgb') || valOf('hemoglobin') || '—'}, Hct: ${valOf('hematocrit') || '—'})`
    );
    associations.push(
      'Anemia pattern; consider nutritional deficiency, blood loss, chronic inflammation, hemolysis, or marrow factors depending on clinical context.'
    );
    if (mcvFlag === 'LOW') associations.push('Microcytic red-cell index (low MCV) may narrow evaluation toward iron deficiency or hemoglobinopathy.');
    if (mcvFlag === 'HIGH') associations.push('Macrocytic red-cell index (elevated MCV) may warrant evaluation of nutritional or metabolic factors.');
    if (rdwFlag === 'HIGH') associations.push('Elevated RDW indicates increased anisocytosis.');
    recs.push('Correlate with red-cell indices/peripheral morphology if indicated and review clinical anemia risk.');
  }

  if (wbcFlag === 'HIGH' || wbcFlag === 'CRITICAL_HIGH') {
    patterns.push(`Elevated total WBC count (${valOf('wbc') || valOf('total_wbc')})`);
    associations.push('Leukocytosis may occur in bacterial/acute infections, systemic inflammation, physiological stress, corticosteroid exposure, or hematologic processes.');
    recs.push('Interpret alongside differential count, fever/clinical signs, and inflammatory markers if clinically indicated.');
  } else if (wbcFlag === 'LOW' || wbcFlag === 'CRITICAL_LOW') {
    patterns.push(`Decreased total WBC count (${valOf('wbc') || valOf('total_wbc')})`);
    associations.push('Leukopenia may be associated with viral infections, medication effects, autoimmune conditions, nutritional deficits, or marrow suppression.');
    recs.push('Consider repeat CBC verification and peripheral smear review if persistent or clinically significant.');
  }

  if (pltFlag === 'LOW' || pltFlag === 'CRITICAL_LOW') {
    patterns.push(`Decreased platelet count (${valOf('plt') || valOf('platelets')})`);
    associations.push('Thrombocytopenia pattern; evaluate for pre-analytical clumping/pseudothrombocytopenia, viral/febrile illness, medications, or consumptive states.');
    recs.push('Verify with manual blood smear examination to rule out platelet clumping and assess bleeding history.');
  } else if (pltFlag === 'HIGH' || pltFlag === 'CRITICAL_HIGH') {
    patterns.push(`Elevated platelet count (${valOf('plt') || valOf('platelets')})`);
    associations.push('Thrombocytosis may be reactive (inflammation, infection, iron deficiency) or primary hematologic.');
  }

  if (esrFlag === 'HIGH' || esrFlag === 'CRITICAL_HIGH') {
    patterns.push(`Elevated ESR (${valOf('esr')} mm/hr)`);
    associations.push('Non-specific inflammatory signal; may reflect infection, autoimmune/inflammatory activity, anemia, or pregnancy.');
  }

  if (eosFlag === 'HIGH') patterns.push(`Elevated eosinophil percentage (${valOf('eosinophils')}%)`);
  if (lymFlag === 'HIGH') patterns.push(`Elevated lymphocyte percentage (${valOf('lymphocytes')}%)`);
  if (monoFlag === 'HIGH') patterns.push(`Elevated monocyte percentage (${valOf('monocytes')}%)`);

  const lineageCount = [
    hgbFlag === 'LOW' || hgbFlag === 'CRITICAL_LOW' || hctFlag === 'LOW' || hctFlag === 'CRITICAL_LOW',
    ['LOW', 'CRITICAL_LOW', 'HIGH', 'CRITICAL_HIGH'].includes(wbcFlag),
    ['LOW', 'CRITICAL_LOW', 'HIGH', 'CRITICAL_HIGH'].includes(pltFlag),
  ].filter(Boolean).length;

  if (lineageCount >= 2) {
    associations.unshift('Concurrent abnormalities across multiple blood cell lineages warrant closer hematologic review.');
  }

  if (critical.length > 0) {
    recs.unshift(`URGENT: Critical value(s) detected (${critical.map((c) => `${c.label}: ${c.value} ${c.unit || ''}`).join(', ')}). Execute clinic critical-result escalation protocol immediately.`);
  }

  const measuredList = measured.map((p) => `${p.label} ${p.value}${p.unit ? ` ${p.unit}` : ''}`).join(', ');
  const resultSummary =
    abnormal.length === 0 && warnings.length === 0
      ? `Complete hematologic panel (${measured.length} measured parameter${measured.length === 1 ? '' : 's'}${patientCtx ? `; ${patientCtx}` : ''}: ${measuredList}) demonstrates indices compatible with validated reference intervals without overt cytopenia, leukocytosis, or thrombocytosis.`
      : `${measured.length} measured CBC parameter(s)${patientCtx ? ` (${patientCtx})` : ''} reviewed; ${abnormal.length} parameter(s) fall outside validated reference intervals.`;

  return {
    resultSummary,
    abnormalFindings:
      patterns.length > 0
        ? patterns.join('. ') + '.'
        : abnormal.length > 0
          ? abnormal.map((a) => `${a.label}: ${a.value} ${a.unit || ''} [${a.flag}]`).join('; ')
          : '',
    clinicalSignificance: tpl.clinicalSignificance || '',
    possibleClinicalAssociations: associations.join(' '),
    previousResultComparison: previousComparison,
    correlationWithClinicalFindings:
      'Interpret combined cell-lineage findings alongside presenting symptoms, vital signs, medications, and hydration status. Single isolated automated deviations should not be over-interpreted.',
    recommendationsForReview: recs.join(' '),
    limitations: tpl.limitations || '',
  };
};

const buildBacteriologyWholeTestInterpretation = ({ measured, abnormal, warnings, tpl, previousComparison }) => {
  const positives = measured.filter((p) => ['POSITIVE', 'REACTIVE', 'ABNORMAL', 'HIGH', 'CRITICAL'].includes(p.flag));
  const negatives = measured.filter((p) => ['NEGATIVE', 'NON_REACTIVE', 'NORMAL'].includes(p.flag));

  const resultSummary =
    measured.length === 0
      ? 'No bacteriology observations have been entered yet.'
      : positives.length > 0
        ? `Direct bacteriological examination (${measured.length} recorded component(s)) demonstrates positive/abnormal finding(s) in ${positives.map((p) => p.label).join(', ')}.`
        : `No pathogenic bacterial, fungal, or acid-fast elements recorded across the ${measured.length} examined component(s) (${negatives.map((p) => p.label).join(', ')}).`;

  return {
    resultSummary,
    abnormalFindings:
      positives.length > 0
        ? positives.map((p) => `${p.label}: ${p.value} [${p.flag}]`).join('; ')
        : abnormal.length > 0
          ? abnormal.map((a) => `${a.label}: ${a.value} [${a.flag}]`).join('; ')
          : '',
    clinicalSignificance: tpl.clinicalSignificance || '',
    possibleClinicalAssociations:
      positives.length > 0
        ? 'Detected microbial elements may reflect active infection, colonization, or specimen contamination depending on specimen source and collection quality. No unrecorded organisms or antimicrobial susceptibilities are assumed.'
        : '',
    previousResultComparison: previousComparison,
    correlationWithClinicalFindings:
      'Correlate microscopy/stain findings with specimen source, patient symptoms, and any prior antimicrobial exposure. Do not rely solely on direct stain to exclude fastidious organisms.',
    recommendationsForReview:
      positives.length > 0
        ? 'Qualified review recommended to confirm morphology and correlate with clinical presentation or culture if clinically indicated.'
        : warnings.length > 0
          ? 'Review missing reference standards or indeterminate observations before final sign-off.'
          : '',
    limitations: tpl.limitations || '',
  };
};

const buildUrineWholeTestInterpretation = ({ measured, abnormal, tpl, previousComparison }) => {
  const byKey = new Map(measured.map((p) => [p.key, p]));
  const isPos = (k) => ['POSITIVE', 'REACTIVE', 'HIGH', 'LOW', 'ABNORMAL'].includes(String(byKey.get(k)?.flag || ''));
  const patterns = [];
  const associations = [];

  if (isPos('urine_leukocytes') || isPos('urine_nitrate')) {
    patterns.push(
      `Urinary leukocyte/nitrite abnormality (${[
        isPos('urine_leukocytes') ? `Leukocytes: ${byKey.get('urine_leukocytes')?.value}` : null,
        isPos('urine_nitrate') ? `Nitrite: ${byKey.get('urine_nitrate')?.value}` : null,
      ].filter(Boolean).join(', ')})`
    );
    associations.push('Combined leukocyte/nitrite reactivity can be associated with urinary tract inflammation; requires correlation with microscopy sediment and clinical symptoms.');
  }
  if (isPos('urine_protein') || isPos('urine_blood')) {
    patterns.push(
      `Protein/blood dipstick reactivity (${[
        isPos('urine_protein') ? `Protein: ${byKey.get('urine_protein')?.value}` : null,
        isPos('urine_blood') ? `Blood: ${byKey.get('urine_blood')?.value}` : null,
      ].filter(Boolean).join(', ')})`
    );
    associations.push('Proteinuria and/or hematuria may reflect transient physiologic stress, urinary tract irritation, menstrual contamination, or renal processes; confirm on clean-catch specimen.');
  }
  if (isPos('urine_glucose') || isPos('urine_ketone')) {
    patterns.push(
      `Metabolic dipstick finding (${[
        isPos('urine_glucose') ? `Glucose: ${byKey.get('urine_glucose')?.value}` : null,
        isPos('urine_ketone') ? `Ketone: ${byKey.get('urine_ketone')?.value}` : null,
      ].filter(Boolean).join(', ')})`
    );
    associations.push('Glycosuria/ketonuria warrants correlation with blood glucose measurement, fasting/hydration status, and clinical presentation.');
  }

  return {
    resultSummary:
      abnormal.length === 0
        ? `Physical and chemical dipstick urinalysis across ${measured.length} measured parameter(s) falls within expected reference limits.`
        : `Urinalysis across ${measured.length} measured parameter(s) shows ${abnormal.length} abnormal finding(s) warranting sediment and clinical correlation.`,
    abnormalFindings:
      patterns.length > 0
        ? patterns.join('; ')
        : abnormal.map((a) => `${a.label}: ${a.value} [${a.flag}]`).join('; '),
    clinicalSignificance: tpl.clinicalSignificance || '',
    possibleClinicalAssociations: associations.join(' '),
    previousResultComparison: previousComparison,
    correlationWithClinicalFindings:
      'Integrate dipstick findings with urine sediment microscopy, collection hygiene, hydration status, and patient symptoms rather than diagnosing from an isolated dipstick reaction.',
    recommendationsForReview:
      abnormal.length > 0 ? 'Consider repeat clean-catch examination or urine microscopy correlation where clinically indicated.' : '',
    limitations: tpl.limitations || '',
  };
};

const buildMicroscopyWholeTestInterpretation = ({ measured, abnormal, tpl, previousComparison }) => {
  const byKey = new Map(measured.map((p) => [p.key, p]));
  const isAbn = (k) => isAbnormalFlag(byKey.get(k)?.flag);
  const findings = [];
  const associations = [];

  if (isAbn('epithelial_cells')) {
    findings.push(`Elevated epithelial cells (${byKey.get('epithelial_cells')?.value})`);
    associations.push('Increased squamous epithelial cells may suggest superficial collection contamination; interpret concurrent WBC/RBC cautiously.');
  }
  if (isAbn('microscopy_wbc')) {
    findings.push(`Elevated WBC (${byKey.get('microscopy_wbc')?.value})`);
    associations.push('Pyuria on microscopy may reflect urinary tract inflammation when correlated with clinical symptoms and dipstick results.');
  }
  if (isAbn('microscopy_rbc')) {
    findings.push(`Elevated RBC (${byKey.get('microscopy_rbc')?.value})`);
    associations.push('Microscopic hematuria warrants repeat confirmation and clinical/renal correlation.');
  }
  if (isAbn('cast') || isAbn('crystal')) {
    findings.push('Casts and/or crystals observed');
    associations.push('Interpret sediment casts/crystals in context of urine pH, specific gravity, and hydration.');
  }

  return {
    resultSummary:
      abnormal.length === 0
        ? `Sediment microscopy (${measured.length} examined parameter(s)) shows cellular elements, casts, and crystals within expected limits.`
        : `Sediment microscopy (${measured.length} examined parameter(s)) reveals ${abnormal.length} notable finding(s).`,
    abnormalFindings: findings.length > 0 ? findings.join('; ') : abnormal.map((a) => `${a.label}: ${a.value}`).join('; '),
    clinicalSignificance: tpl.clinicalSignificance || '',
    possibleClinicalAssociations: associations.join(' '),
    previousResultComparison: previousComparison,
    correlationWithClinicalFindings:
      'Correlate urine sediment microscopy directly with chemical dipstick urinalysis and clean-catch specimen quality.',
    recommendationsForReview: abnormal.length > 0 ? 'Confirm unexpected findings on a freshly collected specimen if clinically indicated.' : '',
    limitations: tpl.limitations || '',
  };
};

const buildParasitologyWholeTestInterpretation = ({ measured, abnormal, tpl, previousComparison }) => {
  const byKey = new Map(measured.map((p) => [p.key, p]));
  const opFlag = String(byKey.get('ova_parasite')?.flag || '');
  const hasParasite = ['POSITIVE', 'ABNORMAL', 'REACTIVE'].includes(opFlag);

  return {
    resultSummary: hasParasite
      ? `Stool parasitology examination documents parasitic element(s) on O/P microscopy (${byKey.get('ova_parasite')?.value}).`
      : `Direct stool examination (${measured.length} recorded component(s)) shows no identifiable ova, cysts, trophozoites, or larvae on this specimen.`,
    abnormalFindings: abnormal.length > 0 ? abnormal.map((a) => `${a.label}: ${a.value} [${a.flag}]`).join('; ') : '',
    clinicalSignificance: tpl.clinicalSignificance || '',
    possibleClinicalAssociations: hasParasite
      ? 'Parasitic findings should be correlated with patient gastrointestinal symptoms, exposure history, and exact documented morphology.'
      : abnormal.length > 0
        ? 'Macroscopic stool changes without visible parasites may reflect dietary, inflammatory, viral, or intermittent-shedding factors.'
        : '',
    previousResultComparison: previousComparison,
    correlationWithClinicalFindings:
      'Correlate stool consistency and direct microscopy with clinical gastrointestinal presentation.',
    recommendationsForReview:
      !hasParasite && abnormal.length > 0
        ? 'If clinical suspicion for intestinal parasites persists, serial stool specimens may be considered.'
        : '',
    limitations: tpl.limitations || '',
  };
};

/**
 * Generates a structured clinical interpretation draft for a single laboratory/radiology item.
 * Does NOT save, approve, or finalize any report automatically.
 */
export const generateStructuredInterpretation = ({
  category = null,
  test = null,
  parameters = [],
  patient = null,
  previousResult = null,
  radiology = null,
} = {}) => {
  const mode = inferInterpretationMode({ category, test });
  const isRadiology =
    String(category?.departmentType || '').toUpperCase() === 'RADIOLOGY' ||
    test?.sampleType === 'IMAGING';

  const templateList = Array.isArray(test?.parameterTemplates) ? test.parameterTemplates : [];
  const templateByKey = new Map(templateList.map((t) => [t.key, t]));
  const patientCtx = formatPatientContext(patient);
  const warnings = [];
  const generatedAt = new Date().toISOString();

  // Structured Radiology workflow (never fabricates imaging findings!)
  if (isRadiology) {
    const sections = {
      resultSummary: radiology?.impression?.trim()
        ? `Imaging study (${radiology.examinationType || test?.nameEn || 'Radiology'}): Impression documented for clinician review.`
        : 'Imaging findings pending radiologist/physician impression.',
      abnormalFindings: '',
      clinicalSignificance: 'Real-time structural imaging interpreted in conjunction with clinical history and examination.',
      possibleClinicalAssociations: '',
      previousResultComparison: previousResult?.impression
        ? `Prior finalized study impression (${previousResult.finalizedAt ? new Date(previousResult.finalizedAt).toISOString().slice(0, 10) : 'prior'}): ${previousResult.impression}`
        : '',
      correlationWithClinicalFindings: 'Correlate sonographic appearance with physical examination and relevant laboratory results.',
      recommendationsForReview: radiology?.recommendations || '',
      limitations:
        radiology?.limitations ||
        'Acoustic visualization may be limited by body habitus, bowel gas, or early lesion size. Radiologist retains full control over final impression.',
    };
    return {
      engineType: 'TEMPLATE_ENGINE_V2',
      aiAssisted: false,
      requiresClinicianReview: true,
      mode: 'PER_PARAMETER',
      isRadiology: true,
      generatedAt,
      disclaimer: CLINICAL_INTERPRETATION_DISCLAIMER,
      warnings,
      sections,
      formattedText: buildStructuredText(sections),
      parameterInterpretations: [],
    };
  }

  // Classify every parameter against configured validated reference ranges
  const evaluated = (parameters || []).map((prm) => {
    const tpl = templateByKey.get(prm.key) || null;
    const { flag, effectiveRange, warning } = classifyParameterResult({
      param: prm,
      template: tpl,
      patient,
    });
    if (warning) warnings.push(warning);
    return {
      ...prm,
      flag,
      referenceRange:
        prm.referenceRange ||
        effectiveRange?.referenceRangeText ||
        tpl?.referenceRangeText ||
        '',
      template: tpl,
    };
  });

  const measured = evaluated.filter((p) => String(p.value ?? '').trim() !== '');
  const abnormal = measured.filter((p) => isAbnormalFlag(p.flag));
  const critical = measured.filter((p) => isCriticalFlag(p.flag));
  const previousComparison = buildPreviousResultComparison(measured, previousResult);

  // WHOLE_TEST interpretation mode: CBC, Bacteriology, Urine Analysis, Microscopy, Parasitology
  if (mode === 'WHOLE_TEST') {
    const catCode = String(category?.code || '').trim().toUpperCase();
    const rawWhole = test?.wholeTestInterpretationTemplates || {};
    const defaultWhole = getDefaultWholeTestInterpretationTemplates({ category, test });
    const tpl = {
      normal: rawWhole.normal || defaultWhole.normal,
      commonAbnormal: rawWhole.commonAbnormal || defaultWhole.commonAbnormal,
      clinicalSignificance: rawWhole.clinicalSignificance || defaultWhole.clinicalSignificance,
      limitations: rawWhole.limitations || defaultWhole.limitations,
      samplePatterns: rawWhole.samplePatterns?.length ? rawWhole.samplePatterns : defaultWhole.samplePatterns,
    };

    let sections;
    if (measured.length === 0) {
      warnings.push('No measured values entered yet; enter actual laboratory results before generating a clinical interpretation.');
      sections = {
        resultSummary: 'Awaiting laboratory result entry. No interpretation can be generated without measured values.',
        abnormalFindings: '',
        clinicalSignificance: tpl.clinicalSignificance,
        possibleClinicalAssociations: '',
        previousResultComparison: '',
        correlationWithClinicalFindings: '',
        recommendationsForReview: '',
        limitations: tpl.limitations,
      };
    } else if (catCode === 'CBC' || /\bcbc\b|\bcbe\b|complete blood|morphology|blood parasite/.test(`${catCode} ${test?.code || ''} ${test?.nameEn || ''}`.toLowerCase())) {
      sections = buildCbcWholeTestInterpretation({ measured, abnormal, critical, warnings, tpl, patientCtx, previousComparison });
    } else if (catCode === 'BACT' || /bacteriolog|gram stain|koh|wet mount|afb/.test(`${catCode} ${test?.code || ''} ${test?.nameEn || ''}`.toLowerCase())) {
      sections = buildBacteriologyWholeTestInterpretation({ measured, abnormal, warnings, tpl, previousComparison });
    } else if (catCode === 'URINE' || /urine|urinalysis/.test(`${catCode} ${test?.code || ''} ${test?.nameEn || ''}`.toLowerCase())) {
      sections = buildUrineWholeTestInterpretation({ measured, abnormal, tpl, previousComparison });
    } else if (catCode === 'MICROSCOPY' || /microscop/.test(`${catCode} ${test?.code || ''} ${test?.nameEn || ''}`.toLowerCase())) {
      sections = buildMicroscopyWholeTestInterpretation({ measured, abnormal, tpl, previousComparison });
    } else {
      sections = buildParasitologyWholeTestInterpretation({ measured, abnormal, tpl, previousComparison });
    }

    return {
      engineType: 'TEMPLATE_ENGINE_V2',
      aiAssisted: false,
      requiresClinicianReview: true,
      mode: 'WHOLE_TEST',
      isRadiology: false,
      generatedAt,
      disclaimer: CLINICAL_INTERPRETATION_DISCLAIMER,
      warnings,
      counts: {
        measured: measured.length,
        abnormal: abnormal.length,
        critical: critical.length,
        missingRange: evaluated.filter((p) => p.flag === 'REFERENCE_RANGE_MISSING').length,
      },
      sections,
      formattedText: buildStructuredText(sections),
      evaluatedParameters: evaluated.map(({ template: _t, ...rest }) => ({ ...rest, interpretation: '' })),
      parameterInterpretations: [],
    };
  }

  // PER_PARAMETER mode: SEROLOGY, CHEM, HORM, and all other non-whole-test items
  const parameterInterpretations = evaluated.map((prm) => {
    const rawVal = String(prm.value ?? '').trim();
    if (rawVal === '') {
      return { key: prm.key, label: prm.label, flag: 'PENDING', interpretation: '', sections: {} };
    }
    const storedTpl = prm.template?.interpretationTemplates || {};
    const hasStored = Object.values(storedTpl).some((v) => String(v || '').trim().length > 0);
    const tpls = hasStored
      ? storedTpl
      : getDefaultParameterInterpretationTemplates({ param: prm.template || { key: prm.key, labelEn: prm.label, inputType: prm.inputType }, category, test });

    let primaryText = '';
    if (prm.flag === 'REFERENCE_RANGE_MISSING') {
      primaryText = `Measured value ${prm.value}${prm.unit ? ` ${prm.unit}` : ''} recorded without a validated reference range. Qualified laboratory review is required before classification.`;
    } else if (prm.flag === 'CRITICAL_LOW') {
      primaryText = `CRITICAL LOW: ${tpls.low || tpls.abnormal || `${prm.label} is critically below the validated reference interval.`} Immediate critical-result review required.`;
    } else if (prm.flag === 'CRITICAL_HIGH') {
      primaryText = `CRITICAL HIGH: ${tpls.high || tpls.abnormal || `${prm.label} is critically above the validated reference interval.`} Immediate critical-result review required.`;
    } else if (prm.flag === 'LOW') {
      primaryText = tpls.low || tpls.abnormal || '';
    } else if (prm.flag === 'HIGH') {
      primaryText = tpls.high || tpls.abnormal || '';
    } else if (prm.flag === 'POSITIVE' || prm.flag === 'REACTIVE') {
      primaryText = tpls.positive || tpls.abnormal || '';
    } else if (prm.flag === 'NEGATIVE' || prm.flag === 'NON_REACTIVE') {
      primaryText = tpls.negative || tpls.normal || '';
    } else if (prm.flag === 'INDETERMINATE') {
      primaryText = `${prm.label} is indeterminate/inconclusive or has incompatible units. Verify specimen/assay and consider repeat testing if clinically indicated.`;
    } else if (prm.flag === 'NOT_APPLICABLE') {
      primaryText = tpls.normal || `${prm.label}: ${prm.value} documented.`;
    } else if (prm.flag === 'ABNORMAL') {
      primaryText = tpls.abnormal || tpls.high || tpls.low || '';
    } else {
      primaryText = tpls.normal || '';
    }

    const pSections = {
      resultSummary: primaryText,
      clinicalSignificance: tpls.clinicalSignificance || '',
      limitations: tpls.limitations || '',
    };

    const parts = [primaryText];
    if (tpls.clinicalSignificance) parts.push(`Significance: ${tpls.clinicalSignificance}`);
    if (tpls.limitations) parts.push(`Limitation: ${tpls.limitations}`);

    return {
      key: prm.key,
      label: prm.label,
      flag: prm.flag,
      interpretation: parts.filter(Boolean).join(' '),
      sections: pSections,
    };
  });

  const combinedSections = {
    resultSummary:
      measured.length === 0
        ? 'Awaiting laboratory result entry.'
        : `${measured.length} parameter(s) evaluated${patientCtx ? ` (${patientCtx})` : ''}: ${abnormal.length} flagged outside reference expectations${critical.length > 0 ? `, including ${critical.length} critical finding(s)` : ''}.`,
    abnormalFindings:
      abnormal.length > 0 ? abnormal.map((a) => `${a.label}: ${a.value}${a.unit ? ` ${a.unit}` : ''} [${a.flag}]`).join('; ') : '',
    clinicalSignificance: '',
    possibleClinicalAssociations: '',
    previousResultComparison: previousComparison,
    correlationWithClinicalFindings:
      abnormal.length > 0 ? 'Interpret abnormal parameter(s) alongside patient history, physical examination, and related investigations.' : '',
    recommendationsForReview:
      critical.length > 0
        ? `URGENT: Critical value(s) detected (${critical.map((c) => c.label).join(', ')}). Follow clinic critical-result escalation protocol.`
        : '',
    limitations: '',
  };

  return {
    engineType: 'TEMPLATE_ENGINE_V2',
    aiAssisted: false,
    requiresClinicianReview: true,
    mode: 'PER_PARAMETER',
    isRadiology: false,
    generatedAt,
    disclaimer: CLINICAL_INTERPRETATION_DISCLAIMER,
    warnings,
    counts: {
      measured: measured.length,
      abnormal: abnormal.length,
      critical: critical.length,
      missingRange: evaluated.filter((p) => p.flag === 'REFERENCE_RANGE_MISSING').length,
    },
    sections: combinedSections,
    formattedText: buildStructuredText(combinedSections),
    evaluatedParameters: evaluated.map(({ template: _t, ...rest }, idx) => ({
      ...rest,
      interpretation: parameterInterpretations[idx]?.interpretation || '',
    })),
    parameterInterpretations,
  };
};
