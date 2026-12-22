/**
 * Frontend mirror of backend/src/utils/labInterpretationDefaults.js.
 * Provides editable clinical interpretation sample templates and WHOLE_TEST vs
 * PER_PARAMETER classification. Never produces automatic diagnoses.
 */

export const CLINICAL_INTERPRETATION_DISCLAIMER =
  'Sample template for qualified laboratory review only — not an automatic diagnosis. Interpret in correlation with measured results, validated clinic reference ranges, and clinical presentation.';

const WHOLE_TEST_CATEGORY_CODES = new Set([
  'CBC',
  'CBE',
  'HEM',
  'BACT',
  'URINE',
  'MICROSCOPY',
  'STOOL_EXAM',
]);

const WHOLE_TEST_PATTERNS = [
  /\bcbc\b/i,
  /\bcbe\b/i,
  /complete\s+blood\s+(count|examination)/i,
  /peripheral\s+morphology/i,
  /blood\s+parasite|\bblood\s+film\b|\bbf\b/i,
  /bacteriolog/i,
  /microbiolog/i,
  /culture\s*(?:&|and)?\s*sensitivity/i,
  /gram\s*stain/i,
  /\bkoh\b/i,
  /wet\s*mount/i,
  /\bafb\b/i,
  /urine\s*analysis/i,
  /urinalysis/i,
  /\bua\b/i,
  /microscop/i,
  /parasitolog/i,
  /stool\s*(exam|analysis|routine|consistency|o\s*&\s*p)/i,
  /\bo\/p\b/i,
];

export const isWholeTestInterpretationCategory = ({ category = null, test = null } = {}) => {
  const catCode = String(category?.code || '').trim().toUpperCase();
  if (catCode && WHOLE_TEST_CATEGORY_CODES.has(catCode)) {
    return true;
  }
  const haystack = [category?.code, category?.nameEn, test?.code, test?.nameEn]
    .filter(Boolean)
    .join(' ');
  return WHOLE_TEST_PATTERNS.some((re) => re.test(haystack));
};

export const inferInterpretationMode = ({ category = null, test = null } = {}) => {
  if (test?.interpretationMode === 'WHOLE_TEST' || test?.interpretationMode === 'PER_PARAMETER') {
    return test.interpretationMode;
  }
  return isWholeTestInterpretationCategory({ category, test })
    ? 'WHOLE_TEST'
    : 'PER_PARAMETER';
};

export const emptyWholeTestTemplate = () => ({
  normal: '',
  commonAbnormal: '',
  clinicalSignificance: '',
  limitations: '',
  samplePatterns: [],
});

export const emptyParamInterpretationTemplate = () => ({
  normal: '',
  low: '',
  high: '',
  positive: '',
  negative: '',
  abnormal: '',
  clinicalSignificance: '',
  limitations: '',
});

export const getDefaultWholeTestInterpretationTemplates = ({ category = null, test = null } = {}) => {
  const haystack = `${category?.code || ''} ${category?.nameEn || ''} ${test?.code || ''} ${test?.nameEn || ''}`.toLowerCase();

  if (/\bcbc\b|\bcbe\b|complete blood/.test(haystack)) {
    return {
      normal:
        'All measured hematologic indices (WBC, differential, RBC/Hemoglobin/Hematocrit, and platelets) are within the validated reference intervals. No overt cytopenia, leukocytosis, or thrombocytosis is identified on this specimen.',
      commonAbnormal:
        'Abnormal hematologic parameter(s) observed (e.g., altered WBC/differential, reduced hemoglobin/hematocrit, or abnormal platelet count). Consider repeat verification, peripheral blood smear evaluation, and correlation with clinical symptoms.',
      clinicalSignificance:
        'CBC evaluates oxygen-carrying capacity, immune cell distribution, and hemostatic platelet status. Isolated mild deviations may be physiologic or transient; patterns across multiple lineages carry greater diagnostic relevance.',
      limitations:
        'Automated counts should be correlated with clinical context, hydration status, medications, and peripheral smear review when flags or critical deviations occur. Requires physician interpretation.',
      samplePatterns: [
        {
          label: 'Normal CBC Pattern',
          patternKey: 'NORMAL',
          templateText:
            'WBC, differential, hemoglobin, hematocrit, and platelet counts fall within reference ranges. No acute hematologic abnormality demonstrated on automated analysis.',
        },
        {
          label: 'Reduced Hemoglobin / Anemia Pattern',
          patternKey: 'ANEMIA',
          templateText:
            'Reduced hemoglobin/hematocrit relative to age- and sex-specific reference intervals. Correlate clinically and consider red-cell indices, iron/nutritional studies, or peripheral smear as clinically indicated.',
        },
        {
          label: 'Elevated WBC / Leukocytosis Pattern',
          patternKey: 'LEUKOCYTOSIS',
          templateText:
            'Elevated total WBC count with/without differential shift. May occur in infectious, inflammatory, stress-related, or hematologic states; correlate with patient presentation and clinical history.',
        },
      ],
    };
  }

  if (/bacteriolog|microbiolog|culture|gram stain/.test(haystack)) {
    return {
      normal:
        'No clinically significant bacterial growth / no pathogenic organisms observed after standard incubation or staining.',
      commonAbnormal:
        'Microbial growth or stained organism(s) identified. Assess specimen quality, colony count, organism morphology, and antimicrobial susceptibility findings where performed.',
      clinicalSignificance:
        'Bacteriological findings assist in distinguishing colonization or contamination from true infection when interpreted alongside specimen source and clinical signs.',
      limitations:
        'Prior antimicrobial therapy, fastidious organisms, or improper specimen transport may yield false-negative results. Clinical correlation is required.',
      samplePatterns: [
        {
          label: 'No Growth / Negative',
          patternKey: 'NEGATIVE',
          templateText:
            'No bacterial growth detected after standard incubation period. Absence of growth does not exclude fastidious organisms or prior antibiotic use.',
        },
        {
          label: 'Significant Growth Identified',
          patternKey: 'POSITIVE',
          templateText:
            'Significant microbial isolate recovered. Refer to organism identification and antimicrobial susceptibility panel and correlate with clinical source.',
        },
      ],
    };
  }

  if (/urine|urinalysis|\bua\b/.test(haystack)) {
    return {
      normal:
        'Physical appearance, chemical dipstick parameters, and microscopic sediment findings are within expected reference limits.',
      commonAbnormal:
        'One or more chemical or microscopic urinary abnormalities noted (e.g., leukocyte esterase, nitrites, blood, protein, glucose, or cellular/cast elements). Correlate clinically.',
      clinicalSignificance:
        'Urinalysis screens for renal, metabolic, and urinary tract abnormalities.',
      limitations:
        'Transient changes may occur with hydration, exercise, diet, menstruation, or delayed transport. Clinical correlation is required.',
      samplePatterns: [
        {
          label: 'Normal Urinalysis',
          patternKey: 'NORMAL',
          templateText:
            'Macroscopic, chemical dipstick, and microscopic urine parameters are within normal reference limits.',
        },
        {
          label: 'Pyuria / Possible UTI Pattern',
          patternKey: 'PYURIA',
          templateText:
            'Elevated leukocytes and/or positive leukocyte esterase/nitrites observed. Correlate with urinary symptoms and consider urine culture if clinically indicated.',
        },
      ],
    };
  }

  if (/parasitolog|stool/.test(haystack)) {
    return {
      normal:
        'No ova, cysts, trophozoites, or larvae of intestinal/blood parasites identified on the examined specimen preparation.',
      commonAbnormal:
        'Parasitic element(s) observed on microscopic examination. Report exact morphological stage where applicable.',
      clinicalSignificance:
        'Direct parasitologic microscopy supports detection of active parasitic infection when positive.',
      limitations:
        'Intermittent shedding reduces single-specimen sensitivity; repeat serial specimens if clinical suspicion persists.',
      samplePatterns: [
        {
          label: 'No Parasites Seen',
          patternKey: 'NEGATIVE',
          templateText:
            'No ova, cysts, trophozoites, or parasites seen on direct and/or concentrated microscopy.',
        },
        {
          label: 'Parasite Identified',
          patternKey: 'POSITIVE',
          templateText:
            'Parasitic structure(s) identified as documented above. Correlate clinically with symptoms and exposure history.',
        },
      ],
    };
  }

  return {
    normal:
      'Microscopic evaluation shows no clinically significant abnormal cellular elements, crystals, or organisms.',
    commonAbnormal:
      'Abnormal microscopic element(s) noted. Correlate with macroscopic findings and clinical history.',
    clinicalSignificance:
      'Direct microscopy provides rapid morphological assessment supporting clinical evaluation.',
    limitations:
      'Sensitivity depends on specimen quality, staining, and sampling adequacy. Requires physician interpretation.',
    samplePatterns: [
      {
        label: 'Unremarkable Microscopy',
        patternKey: 'NORMAL',
        templateText:
          'No abnormal cells, casts, crystals, or organisms identified on routine microscopic examination.',
      },
      {
        label: 'Abnormal Microscopic Finding',
        patternKey: 'ABNORMAL',
        templateText:
          'Abnormal microscopic elements documented above. Recommend clinical correlation.',
      },
    ],
  };
};

export const getDefaultParameterInterpretationTemplates = ({
  param = null,
  category = null,
  test = null,
} = {}) => {
  const isRadiology =
    String(category?.departmentType || '').toUpperCase() === 'RADIOLOGY' ||
    test?.sampleType === 'IMAGING';
  const label = param?.labelEn || test?.nameEn || 'Parameter';

  if (isRadiology) {
    return {
      normal: `${label}: No acute radiographic or imaging abnormality identified within the visualized region.`,
      low: '',
      high: '',
      positive: '',
      negative: `${label}: Negative for focal acute abnormality within modality limitations.`,
      abnormal: `${label}: Abnormal imaging finding(s) documented above. Correlate clinically.`,
      clinicalSignificance:
        'Imaging findings reflect structural assessment at examination time and require clinical correlation.',
      limitations: 'Subtle/early lesions may fall below modality resolution.',
    };
  }

  if (param?.inputType === 'NUMBER') {
    return {
      normal: `${label} is within the validated reference interval.`,
      low: `${label} is below the validated reference interval. Verify pre-analytical factors and correlate clinically.`,
      high: `${label} is above the validated reference interval. Correlate clinically and consider repeat testing if indicated.`,
      positive: '',
      negative: '',
      abnormal: `${label} falls outside the expected reference interval. Correlate clinically.`,
      clinicalSignificance: `Quantitative ${label} supports clinical evaluation alongside related parameters and patient history.`,
      limitations: 'Reference intervals vary by method, age, sex, and pregnancy status. Not an automatic diagnosis.',
    };
  }

  return {
    normal: `${label} finding is within expected normal limits.`,
    low: '',
    high: '',
    positive: `${label} is POSITIVE/REACTIVE. Confirm per clinic algorithm and correlate clinically.`,
    negative: `${label} is NEGATIVE/NON-REACTIVE. Repeat if early-window suspicion persists.`,
    abnormal: `${label} finding is ABNORMAL. Recommend clinical correlation.`,
    clinicalSignificance: `Qualitative ${label} supports diagnosis when integrated with clinical examination.`,
    limitations: 'Analytical sensitivity and window periods vary by assay method.',
  };
};
