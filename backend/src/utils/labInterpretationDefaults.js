/**
 * Canonical whole-test vs individual-parameter interpretation mode rules,
 * enhanced reference-range resolution (sex, age group, custom age, pregnancy, qualitative),
 * and clinically professional, test-specific editable interpretation sample templates
 * strictly for Bethzatha Medium Clinic's authorized test catalog.
 *
 * CLINICAL NOTE: Sample templates are educational/draft reporting aids only and are
 * NOT automatic diagnoses or treatment recommendations. All interpretations and
 * reference ranges must be reviewed and validated by qualified clinic laboratory
 * professionals before patient reporting.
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
  const haystack = [
    category?.code,
    category?.nameEn,
    test?.code,
    test?.nameEn,
  ]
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

export const getDefaultWholeTestInterpretationTemplates = ({ category = null, test = null } = {}) => {
  const catCode = String(category?.code || '').trim().toUpperCase();
  const haystack = `${catCode} ${category?.nameEn || ''} ${test?.code || ''} ${test?.nameEn || ''}`.toLowerCase();

  if (catCode === 'CBC' || /\bcbc\b|\bcbe\b|complete blood|morphology|blood parasite|\bbf\b/.test(haystack)) {
    return {
      normal:
        'All measured hematologic indices (total WBC, differential count, hemoglobin, hematocrit, ESR, and platelet count) fall within validated reference intervals. No overt leukocytosis, leukopenia, anemia, or thrombocytopenia is identified on this specimen.',
      commonAbnormal:
        'Abnormal hematologic parameter(s) detected relative to validated reference intervals. Recommend verification for pre-analytical/sample flags, correlation with clinical presentation, and peripheral blood smear review when clinically indicated.',
      clinicalSignificance:
        'CBC evaluates oxygen-carrying capacity, leukocyte distribution, inflammatory response (ESR), and platelet status. Patterns across cell lineages carry greater interpretive value than isolated mild deviations.',
      limitations:
        'Automated analyzer counts should be correlated with hydration status, medications, physiological variation, and manual smear review when flags or critical values occur. Requires physician correlation.',
      samplePatterns: [
        {
          label: 'Normal CBC Pattern',
          patternKey: 'NORMAL',
          templateText:
            'Total WBC, differential (L, E, M, B), hemoglobin, hematocrit, ESR, and platelet count are within validated reference intervals. No acute hematologic abnormality identified.',
        },
        {
          label: 'Reduced Hemoglobin / Anemia Pattern',
          patternKey: 'ANEMIA',
          templateText:
            'Decreased hemoglobin and/or hematocrit below age- and sex-specific reference intervals. Correlate clinically and consider peripheral morphology or further anemia evaluation as indicated.',
        },
        {
          label: 'Elevated WBC / Leukocytosis Pattern',
          patternKey: 'LEUKOCYTOSIS',
          templateText:
            'Elevated total WBC count with or without differential shift. May be seen in infectious, inflammatory, physiologic stress, or hematologic states; correlate with clinical findings.',
        },
        {
          label: 'Thrombocytopenia Pattern',
          patternKey: 'LOW_PLT',
          templateText:
            'Platelet count below the validated reference interval. Rule out platelet clumping or pseudothrombocytopenia by smear review and correlate clinically.',
        },
        {
          label: 'Elevated ESR Pattern',
          patternKey: 'HIGH_ESR',
          templateText:
            'Elevated erythrocyte sedimentation rate (ESR). A non-specific marker that may reflect inflammatory, infectious, or physiologic conditions; interpret alongside clinical history and other findings.',
        },
      ],
    };
  }

  if (catCode === 'BACT' || /bacteriolog|microbiolog|culture|gram stain|\bkoh\b|wet mount|\bafb\b/.test(haystack)) {
    return {
      normal:
        'No pathogenic bacteria, fungal elements, or acid-fast bacilli (AFB) detected on the examined direct microscopy/staining preparations.',
      commonAbnormal:
        'Microbial element(s) or stained organism(s) observed on direct examination. Correlate morphology, specimen source, and clinical findings for further diagnostic evaluation.',
      clinicalSignificance:
        'Bacteriological microscopy (KOH, Gram stain, wet mount, and AFB smears) provides rapid preliminary detection of fungal, bacterial, parasitic, or acid-fast organisms.',
      limitations:
        'Prior antimicrobial use, low organism burden, or specimen transport delays can yield false-negative findings. Clinical correlation and confirmatory testing may be required.',
      samplePatterns: [
        {
          label: 'No Organisms / Negative',
          patternKey: 'NEGATIVE',
          templateText:
            'No fungal elements (KOH), significant bacteria (Gram stain), abnormal wet mount findings, or acid-fast bacilli (AFB) observed on the examined specimen.',
        },
        {
          label: 'Organism(s) Seen',
          patternKey: 'POSITIVE',
          templateText:
            'Microbial organism(s) identified on stained/direct preparation as documented above. Interpret alongside specimen source and clinical presentation.',
        },
        {
          label: 'Fungal Elements Present (KOH)',
          patternKey: 'FUNGAL',
          templateText:
            'Fungal hyphae and/or yeast-like elements observed on KOH preparation. Correlate with clinical site and symptoms.',
        },
        {
          label: 'Mixed Flora / Repeat Suggested',
          patternKey: 'MIXED',
          templateText:
            'Mixed cellular/microbial flora observed, which may reflect colonization or specimen contamination. Consider properly collected repeat specimen if clinically warranted.',
        },
      ],
    };
  }

  if (catCode === 'URINE' || /urine\s*analysis|urinalysis|\bua\b/.test(haystack)) {
    return {
      normal:
        'Physical appearance and chemical dipstick urinalysis parameters (pH, SG, leukocytes, protein, glucose, ketone, bilirubin, nitrite, and blood) are within expected reference limits.',
      commonAbnormal:
        'One or more physical or dipstick chemical abnormalities noted. Correlate with urine microscopy findings, collection method, and clinical presentation.',
      clinicalSignificance:
        'Urinalysis screens for urinary tract, renal, metabolic, and hepatobiliary abnormalities. Combined findings carry greater interpretive relevance than isolated trace reactions.',
      limitations:
        'Dipstick results may be affected by hydration status, diet, medications, vitamin C, menstruation, or delayed specimen testing. Clinical correlation is required.',
      samplePatterns: [
        {
          label: 'Normal Urinalysis',
          patternKey: 'NORMAL',
          templateText:
            'Color, pH, specific gravity, and chemical dipstick parameters (leukocytes, protein, glucose, ketone, bilirubin, nitrite, blood) are within expected normal limits.',
        },
        {
          label: 'Leukocytes / Nitrite Positive Pattern',
          patternKey: 'PYURIA',
          templateText:
            'Positive leukocyte esterase and/or nitrite noted on dipstick analysis. Correlate with urine microscopy, urinary symptoms, and clinical evaluation.',
        },
        {
          label: 'Proteinuria / Hematuria Pattern',
          patternKey: 'PROTEIN_BLOOD',
          templateText:
            'Protein and/or blood detected on urine dipstick. Confirm with repeat clean-catch specimen, microscopy, and clinical assessment.',
        },
        {
          label: 'Glycosuria / Ketonuria Pattern',
          patternKey: 'GLUCOSE_KETONE',
          templateText:
            'Glucose and/or ketone detected on urine dipstick. Correlate promptly with blood glucose level, hydration status, and clinical presentation.',
        },
      ],
    };
  }

  if (catCode === 'STOOL_EXAM' || /parasitolog|stool|\bo\/p\b/.test(haystack)) {
    return {
      normal:
        'Stool consistency is within normal appearance. No ova, cysts, trophozoites, or larvae of intestinal parasites identified on direct microscopic examination.',
      commonAbnormal:
        'Parasitic element(s) or abnormal stool finding(s) documented on macroscopic/microscopic examination. Correlate exact morphologic stage with clinical presentation.',
      clinicalSignificance:
        'Direct stool parasitology detects intestinal protozoa, helminth ova/larvae, and gross macroscopic indicators of gastrointestinal pathology.',
      limitations:
        'Intermittent shedding of ova or cysts lowers single-specimen sensitivity. Repeat examination of serial specimens is suggested when clinical suspicion persists.',
      samplePatterns: [
        {
          label: 'No Parasites Seen',
          patternKey: 'NEGATIVE',
          templateText:
            'No ova, cysts, trophozoites, or larvae observed on direct stool examination. If clinical suspicion remains high, serial specimen testing may be considered.',
        },
        {
          label: 'Parasite(s) Identified',
          patternKey: 'POSITIVE',
          templateText:
            'Intestinal parasitic structure(s) identified as documented above. Interpret in correlation with patient symptoms and exposure history.',
        },
        {
          label: 'Abnormal Consistency Only',
          patternKey: 'CONSISTENCY',
          templateText:
            'Loose/watery or mucoid stool consistency noted without identifiable ova or parasites on this preparation. Correlate with clinical history.',
        },
      ],
    };
  }

  // MICROSCOPY (urine sediment: Epithelial Cells, WBC, RBC, Cast, Crystal)
  return {
    normal:
      'Microscopic sediment evaluation shows epithelial cells, WBC, RBC, casts, and crystals within expected normal limits per high/low-power field.',
    commonAbnormal:
      'Increased cellular elements (WBC/RBC/epithelial cells), casts, or crystals observed on microscopic examination. Correlate with dipstick urinalysis and clinical presentation.',
    clinicalSignificance:
      'Urine sediment microscopy complements chemical dipstick findings in evaluating urinary tract inflammation, hematuria, tubular casts, and crystalluria.',
    limitations:
      'Sensitivity depends on fresh, properly centrifuged specimen and clean-catch collection. Delayed examination may alter cellular morphology and crystals.',
    samplePatterns: [
      {
        label: 'Unremarkable Microscopy',
        patternKey: 'NORMAL',
        templateText:
          'Epithelial cells, WBC, and RBC are within expected limits; no significant casts or crystals identified on microscopic examination.',
      },
      {
        label: 'Pyuria / Elevated WBC',
        patternKey: 'WBC_HIGH',
        templateText:
          'Elevated WBC count per HPF observed on sediment microscopy. Correlate with urinary symptoms, dipstick findings, and further clinical evaluation.',
      },
      {
        label: 'Microscopic Hematuria',
        patternKey: 'RBC_HIGH',
        templateText:
          'Increased RBC count per HPF noted. Confirm on repeat properly collected specimen and correlate clinically.',
      },
      {
        label: 'Casts / Crystals Observed',
        patternKey: 'CAST_CRYSTAL',
        templateText:
          'Casts and/or crystals documented above on sediment microscopy. Interpret alongside urine pH, specific gravity, hydration, and clinical history.',
      },
    ],
  };
};

// Test-specific clinical interpretation samples strictly for Bethzatha's PER_PARAMETER tests
const SPECIFIC_PARAM_TEMPLATES = {
  // === SEROLOGY ===
  vdrl: {
    normal: 'Non-reactive result: no detectable nontreponemal antibodies on screening assay.',
    positive: 'Reactive VDRL/RPR result detected. Requires correlation with clinical history and confirmatory treponemal testing per clinic protocol.',
    negative: 'Non-reactive VDRL/RPR result. Early-window infection is not fully excluded; repeat testing if clinically indicated.',
    abnormal: 'Reactive/weakly reactive screening result observed. Confirmatory testing and clinical correlation are advised.',
    clinicalSignificance: 'VDRL/RPR is a nontreponemal screening assay sensitive to titer variation and potential biological false positives.',
    limitations: 'Non-specific reactions may occur in autoimmune, febrile, or pregnancy states. Confirm reactive results with a specific treponemal assay.',
  },
  hiv: {
    normal: 'Non-reactive rapid HIV screening result on current specimen.',
    positive: 'Reactive rapid HIV screening result. Follow national serial/confirmatory HIV testing algorithm before establishing status.',
    negative: 'Non-reactive rapid HIV screening result. Does not exclude very recent exposure within the window period; repeat testing if indicated.',
    abnormal: 'Reactive or indeterminate rapid assay band observed. Confirmatory algorithm testing is required.',
    clinicalSignificance: 'Rapid HIV antibody/antigen screening detects immune response to HIV per approved clinic testing algorithm.',
    limitations: 'Window-period infections may test non-reactive. A single reactive screening test requires algorithm confirmation.',
  },
  blood_group: {
    normal: 'ABO blood group and Rh(D) factor determined from agglutination reactions as documented above.',
    clinicalSignificance: 'ABO and Rh(D) typing supports transfusion compatibility assessment and obstetric/prenatal evaluation.',
    limitations: 'Weak D or discrepant typing requires repeat testing with standardized confirmatory reagents.',
  },
  h_pylori: {
    normal: 'Negative result: no detectable H. pylori marker on the tested specimen.',
    positive: 'Positive H. pylori result detected. Interpret alongside gastrointestinal symptoms and clinical history.',
    negative: 'Negative H. pylori result. Prior antibiotic or PPI therapy may reduce sensitivity depending on assay type.',
    abnormal: 'Positive or weakly reactive H. pylori finding noted; correlate clinically.',
    clinicalSignificance: 'Supports assessment of Helicobacter pylori exposure/infection in patients presenting with dyspeptic symptoms.',
    limitations: 'Serology does not reliably distinguish active from past infection; correlate with clinical context.',
  },
  hcv: {
    normal: 'Non-reactive HCV antibody screening result.',
    positive: 'Reactive HCV antibody screening result. Indicates possible past or current exposure; confirmatory testing is required to assess active viremia.',
    negative: 'Non-reactive HCV antibody screening result. Early acute infection within the window period cannot be excluded.',
    abnormal: 'Reactive/indeterminate HCV screening result; confirmatory evaluation advised.',
    clinicalSignificance: 'Anti-HCV screening detects antibodies developed following Hepatitis C virus exposure.',
    limitations: 'Antibody positivity alone does not confirm active viral replication.',
  },
  hbsag: {
    normal: 'Non-reactive Hepatitis B surface antigen (HBsAg) screening result.',
    positive: 'Reactive HBsAg screening result detected. Consistent with presence of Hepatitis B surface antigen; correlate clinically and consider confirmatory serology.',
    negative: 'Non-reactive HBsAg result. Does not completely exclude occult or very early-window HBV infection.',
    abnormal: 'Reactive/indeterminate HBsAg result observed; follow-up confirmatory evaluation advised.',
    clinicalSignificance: 'HBsAg is a primary serologic marker for acute or chronic Hepatitis B virus infection.',
    limitations: 'Single rapid screening assays should be confirmed clinically and with appropriate follow-up panels.',
  },
  aso: {
    normal: 'ASO titer within expected non-elevated reference limit (< 200 IU/mL).',
    high: 'Elevated ASO titer above reference interval, suggestive of recent streptococcal exposure. Correlate with clinical history and serial titers if needed.',
    positive: 'Positive/elevated ASO titer detected. Interpret in correlation with recent pharyngitis or inflammatory symptoms.',
    negative: 'Negative ASO titer (< 200 IU/mL). Does not exclude very early or non-streptococcal causes.',
    clinicalSignificance: 'Anti-streptolysin O (ASO) antibodies rise following group A streptococcal infection.',
    limitations: 'Single elevated values may persist for months after prior exposure; clinical correlation is essential.',
  },
  rf: {
    normal: 'Negative rheumatoid factor (RF) screening result.',
    positive: 'Positive rheumatoid factor detected. Non-specific marker that must be correlated with joint examination, clinical history, and additional testing.',
    negative: 'Negative RF result. Does not exclude seronegative inflammatory joint disease.',
    abnormal: 'Positive/elevated RF result noted; correlate clinically.',
    clinicalSignificance: 'RF assists in evaluating suspected autoimmune/rheumatologic disorders alongside clinical criteria.',
    limitations: 'May be positive in healthy older adults or chronic infections.',
  },
  widal: {
    normal: 'Non-reactive Widal titer (< 1:80). No significant baseline O or H agglutination observed.',
    positive: 'Reactive Widal agglutination titer observed. Must be interpreted cautiously with clinical presentation, endemic baseline titers, and paired acute/convalescent sera.',
    negative: 'Non-reactive Widal result (< 1:80). Early enteric fever cannot be excluded by a single negative test.',
    abnormal: 'Elevated agglutination titer noted; correlate clinically and avoid diagnosing solely on a single titer.',
    clinicalSignificance: 'Widal detects agglutinating antibodies to Salmonella O and H antigens.',
    limitations: 'High false-positive/cross-reactivity rate in endemic areas; prior vaccination or febrile illness may affect results.',
  },
  weil_felix: {
    normal: 'Non-reactive Weil-Felix titer (< 1:80).',
    positive: 'Reactive Weil-Felix titer observed. Non-specific cross-reactive assay; correlate with clinical febrile syndrome and epidemiologic exposure.',
    negative: 'Non-reactive Weil-Felix result (< 1:80). Does not rule out early rickettsial illness.',
    abnormal: 'Elevated agglutination titer noted; clinical correlation required.',
    clinicalSignificance: 'Screening agglutination test historically used as a supportive indicator for rickettsial exposure.',
    limitations: 'Limited sensitivity and specificity; interpret strictly in clinical context.',
  },
  hcg: {
    normal: 'Negative HCG result on current specimen.',
    positive: 'Positive HCG result detected. Consistent with detectable human chorionic gonadotropin; correlate with last menstrual period and clinical/ultrasound assessment.',
    negative: 'Negative HCG result. Very early gestation may fall below assay threshold; repeat in 48–72 hours if clinically suspected.',
    abnormal: 'Faint/indeterminate HCG line; repeat with fresh morning specimen if clinically indicated.',
    clinicalSignificance: 'Qualitative urine HCG screening detects elevated hormone levels commonly associated with pregnancy.',
    limitations: 'Dilute urine, early gestation, or rare non-pregnancy causes may affect assay accuracy.',
  },

  // === BLOOD CHEMISTRY ===
  glucose: {
    normal: 'Fasting blood glucose (FBS) is within the validated reference interval (70–110 mg/dL).',
    low: 'Fasting blood glucose below reference interval (hypoglycemic range). Verify specimen integrity/timing and correlate urgently with clinical symptoms.',
    high: 'Elevated fasting blood glucose above reference interval. Confirm fasting status and correlate clinically with repeat testing or HbA1c if indicated.',
    clinicalSignificance: 'FBS assesses baseline glycemic regulation and metabolic status after an overnight fast.',
    limitations: 'Non-fasting intake, stress, medications, or delayed separation of serum/cells can alter glucose values.',
  },
  rbs: {
    normal: 'Random blood glucose (RBS) is within the reference interval (70–140 mg/dL).',
    low: 'Low random blood glucose below reference interval. Verify immediately and correlate with clinical symptoms.',
    high: 'Elevated random blood glucose above reference interval. Correlate with recent meal timing, symptoms, and consider fasting glucose or HbA1c confirmation.',
    clinicalSignificance: 'RBS offers rapid point-in-time glycemic screening independent of fasting status.',
    limitations: 'Heavily influenced by recent carbohydrate intake and acute physiologic stress.',
  },
  sgot: {
    normal: 'SGOT (AST) is within the validated reference interval (10–40 U/L).',
    low: 'SGOT (AST) is below the lower reference limit; generally not clinically significant unless accompanied by other abnormalities.',
    high: 'Elevated SGOT (AST) above reference interval. May arise from hepatocellular injury, skeletal/cardiac muscle stress, or hemolysis; correlate with SGPT and clinical history.',
    clinicalSignificance: 'AST is an intracellular enzyme found in liver, heart, skeletal muscle, and red blood cells.',
    limitations: 'Specimen hemolysis can spuriously elevate AST; interpret alongside SGPT, ALP, and bilirubin.',
  },
  sgpt: {
    normal: 'SGPT (ALT) is within the validated reference interval (7–56 U/L).',
    low: 'SGPT (ALT) is below the lower reference limit; typically of low clinical concern in isolation.',
    high: 'Elevated SGPT (ALT) above reference interval, commonly associated with hepatocellular irritation or injury. Correlate with SGOT, bilirubin, medications, and clinical findings.',
    clinicalSignificance: 'ALT is predominantly liver-specific and useful for evaluating hepatic parenchymal status.',
    limitations: 'Mild transient elevations may follow medications, metabolic changes, or vigorous exertion.',
  },
  alp: {
    normal: 'Alkaline phosphatase (ALP) is within the validated reference interval (44–147 U/L).',
    low: 'ALP below reference interval; correlate clinically if persistently low.',
    high: 'Elevated ALP above reference interval. May reflect hepatobiliary cholestasis, bone turnover, growth in children, or pregnancy; correlate with GGT and clinical history.',
    clinicalSignificance: 'ALP originates primarily from liver/biliary epithelium and bone osteoblasts.',
    limitations: 'Physiologically elevated in growing children and during pregnancy.',
  },
  direct_bilirubin: {
    normal: 'Direct (conjugated) bilirubin is within the validated reference interval (0.0–0.3 mg/dL).',
    high: 'Elevated direct bilirubin above reference interval. Suggestive of impaired hepatic conjugation/excretion or biliary stasis; correlate with total bilirubin and liver enzymes.',
    clinicalSignificance: 'Differentiates conjugated hyperbilirubinemia from unconjugated causes.',
    limitations: 'Light exposure degrades bilirubin; ensure timely protected specimen handling.',
  },
  total_bilirubin: {
    normal: 'Total bilirubin is within the validated reference interval (0.1–1.2 mg/dL).',
    high: 'Elevated total bilirubin above reference interval. Correlate with direct bilirubin fraction, liver enzymes, and clinical assessment for jaundice or hemolysis.',
    clinicalSignificance: 'Reflects combined conjugated and unconjugated bilirubin metabolism.',
    limitations: 'Specimen exposure to light or fasting/hemolysis can alter results.',
  },
  ggt: {
    normal: 'GGT is within the validated reference interval (8–61 U/L).',
    high: 'Elevated GGT above reference interval. Supports hepatobiliary origin when ALP is elevated; may also reflect enzyme induction or alcohol/medication exposure.',
    clinicalSignificance: 'GGT is a sensitive indicator of biliary ductal or hepatocellular stress.',
    limitations: 'Non-specific induction occurs with several medications and metabolic states.',
  },
  urea: {
    normal: 'Serum urea is within the validated reference interval (10–50 mg/dL).',
    low: 'Low serum urea below reference limit; may relate to reduced protein intake, overhydration, or hepatic synthesis.',
    high: 'Elevated serum urea above reference interval. Correlate with serum creatinine, hydration status, and clinical evaluation of renal perfusion/function.',
    clinicalSignificance: 'Urea is a protein-metabolism end product cleared by the kidneys.',
    limitations: 'Influenced by hydration, dietary protein, catabolism, and GI bleeding.',
  },
  creatinine: {
    normal: 'Serum creatinine is within the validated reference interval (0.6–1.3 mg/dL).',
    low: 'Serum creatinine below reference interval; may reflect reduced muscle mass or pregnancy.',
    high: 'Elevated serum creatinine above reference interval. May indicate reduced glomerular filtration or acute/chronic renal stress; correlate with urea and clinical history.',
    clinicalSignificance: 'Creatinine is a key biomarker for estimating renal excretory function.',
    limitations: 'Affected by muscle mass, age, sex, hydration, and certain medications.',
  },
  triglycerides: {
    normal: 'Triglycerides are within the desirable reference interval (0–150 mg/dL).',
    high: 'Elevated triglycerides above reference interval. Confirm fasting state and correlate with complete lipid profile and metabolic risk factors.',
    clinicalSignificance: 'Part of routine lipid assessment for metabolic and cardiovascular risk evaluation.',
    limitations: 'Non-fasting meals markedly elevate triglyceride concentrations.',
  },
  cholesterol: {
    normal: 'Total cholesterol is within the desirable reference interval (0–200 mg/dL).',
    high: 'Elevated total cholesterol above reference interval. Interpret alongside HDL, LDL, and triglycerides for overall lipid risk profile.',
    clinicalSignificance: 'Screening component of lipid panel evaluating circulating cholesterol.',
    limitations: 'Should not be interpreted without HDL/LDL fractions and overall clinical risk factors.',
  },
  ldl: {
    normal: 'LDL cholesterol is within the optimal reference interval (0–100 mg/dL).',
    high: 'Elevated LDL cholesterol above reference interval. Correlate with total cardiovascular risk profile and clinical evaluation.',
    clinicalSignificance: 'Primary atherogenic lipoprotein fraction assessed in lipid management.',
    limitations: 'Calculated LDL accuracy decreases when triglycerides are markedly elevated.',
  },
  hdl: {
    normal: 'HDL cholesterol is within the reference interval (40–80 mg/dL).',
    low: 'Reduced HDL cholesterol below reference interval. Correlate with complete lipid panel and lifestyle/metabolic factors.',
    high: 'HDL cholesterol above upper reference interval; interpret in context of overall lipid profile.',
    clinicalSignificance: 'HDL participates in reverse cholesterol transport and forms part of cardiovascular risk evaluation.',
    limitations: 'Interpret alongside LDL, triglycerides, and patient history.',
  },
  total_protein: {
    normal: 'Total protein is within the validated reference interval (6.0–8.3 g/dL).',
    low: 'Reduced total protein below reference interval. May reflect nutritional deficit, dilution, liver synthetic reduction, or protein loss; correlate with albumin.',
    high: 'Elevated total protein above reference interval. May occur with dehydration or elevated globulins; correlate clinically.',
    clinicalSignificance: 'Measures combined circulating albumin and globulin fractions.',
    limitations: 'Prolonged tourniquet application can artificially elevate total protein.',
  },
  albumin: {
    normal: 'Serum albumin is within the validated reference interval (3.5–5.2 g/dL).',
    low: 'Reduced serum albumin below reference interval. Correlate with nutritional status, hepatic synthetic function, renal protein loss, or acute-phase inflammation.',
    high: 'Elevated albumin above reference interval; most commonly associated with hemoconcentration/dehydration.',
    clinicalSignificance: 'Principal plasma protein reflecting hepatic synthesis, oncotic balance, and nutritional state.',
    limitations: 'Acts as a negative acute-phase reactant during inflammation.',
  },
  amylase: {
    normal: 'Serum amylase is within the validated reference interval (28–100 U/L).',
    high: 'Elevated serum amylase above reference interval. Correlate with lipase and clinical evaluation for pancreatic or salivary/abdominal causes.',
    clinicalSignificance: 'Enzyme released by pancreatic acinar cells and salivary glands.',
    limitations: 'Less specific than lipase; non-pancreatic abdominal and renal conditions can elevate amylase.',
  },
  lipase: {
    normal: 'Serum lipase is within the validated reference interval (0–160 U/L).',
    high: 'Elevated serum lipase above reference interval. Correlate closely with abdominal symptoms and imaging where clinically indicated.',
    clinicalSignificance: 'Lipase is more specific than amylase for assessing pancreatic acinar irritation.',
    limitations: 'Mild elevations may occur in renal impairment or non-pancreatic GI conditions.',
  },
  ldh: {
    normal: 'LDH is within the validated reference interval (140–280 U/L).',
    high: 'Elevated LDH above reference interval. Non-specific marker of tissue turnover, muscle strain, hepatic/hematologic processes, or specimen hemolysis.',
    clinicalSignificance: 'Intracellular enzyme released during cellular damage across multiple organs.',
    limitations: 'Even mild hemolysis significantly elevates serum LDH; interpret cautiously.',
  },
  cpk: {
    normal: 'CPK is within the validated reference interval (20–200 U/L).',
    high: 'Elevated CPK above reference interval. Consider skeletal muscle exertion/trauma, intramuscular injections, or cardiac/clinical correlation.',
    clinicalSignificance: 'Enzyme concentrated in skeletal muscle, myocardium, and brain tissue.',
    limitations: 'Total CPK does not distinguish tissue origin without isoform/clinical correlation.',
  },
  sodium: {
    normal: 'Serum sodium (Na+) is within the validated reference interval (135–145 mmol/L).',
    low: 'Reduced serum sodium (hyponatremia range). Correlate with hydration, volume status, medications, and clinical urgency.',
    high: 'Elevated serum sodium (hypernatremia range). Assess fluid status and correlate clinically.',
    clinicalSignificance: 'Principal extracellular cation regulating water balance and osmolality.',
    limitations: 'Extreme hyperglycemia or lipemia can affect indirect ion-selective measurements.',
  },
  chloride: {
    normal: 'Serum chloride (Cl-) is within the validated reference interval (96–106 mmol/L).',
    low: 'Reduced serum chloride below reference interval. Correlate with sodium, bicarbonate, and acid-base/fluid status.',
    high: 'Elevated serum chloride above reference interval. Interpret alongside sodium, bicarbonate, and hydration status.',
    clinicalSignificance: 'Major extracellular anion involved in acid-base and osmotic balance.',
    limitations: 'Best interpreted as part of a full electrolyte and acid-base panel.',
  },
  calcium: {
    normal: 'Serum calcium (Ca) is within the validated reference interval (8.5–10.5 mg/dL).',
    low: 'Reduced total serum calcium below reference interval. Correlate with serum albumin and clinical symptoms.',
    high: 'Elevated total serum calcium above reference interval. Correlate with albumin, hydration, and clinical history.',
    clinicalSignificance: 'Essential electrolyte for neuromuscular, cardiac, and bone homeostasis.',
    limitations: 'Total calcium shifts with serum albumin concentration; prolonged tourniquet use raises levels.',
  },
  magnesium: {
    normal: 'Serum magnesium (Mg) is within the validated reference interval (1.7–2.2 mg/dL).',
    low: 'Reduced serum magnesium below reference interval. Correlate with potassium/calcium status and clinical symptoms.',
    high: 'Elevated serum magnesium above reference interval. Correlate with renal function and medication history.',
    clinicalSignificance: 'Cofactor important for neuromuscular stability and cardiac rhythm.',
    limitations: 'Hemolysis falsely elevates serum magnesium.',
  },
  bicarbonate: {
    normal: 'Serum bicarbonate (HCO3-) is within the validated reference interval (22–29 mmol/L).',
    low: 'Reduced bicarbonate below reference interval. Correlate with electrolytes, renal function, and acid-base status.',
    high: 'Elevated bicarbonate above reference interval. Correlate with respiratory/metabolic status and electrolytes.',
    clinicalSignificance: 'Primary buffer reflecting metabolic acid-base balance.',
    limitations: 'Delayed processing or open tubes can lower measured bicarbonate.',
  },
  phosphonate: {
    normal: 'Serum phosphate/phosphonate is within the validated reference interval (2.5–4.5 mg/dL).',
    low: 'Reduced level below reference interval; correlate with nutrition, calcium, and clinical status.',
    high: 'Elevated level above reference interval; correlate with renal function, calcium, and specimen integrity.',
    clinicalSignificance: 'Supports assessment of mineral metabolism and renal handling.',
    limitations: 'Hemolysis or delayed serum separation elevates results.',
  },
  uric_acid: {
    normal: 'Serum uric acid is within the validated reference interval (3.4–7.0 mg/dL).',
    low: 'Low serum uric acid below reference limit; typically benign in isolation.',
    high: 'Elevated serum uric acid above reference interval. Correlate with joint symptoms, renal function, diet, and medications.',
    clinicalSignificance: 'End product of purine metabolism evaluated in articular and renal contexts.',
    limitations: 'Asymptomatic elevation is common; clinical correlation is required.',
  },

  // === HORMONES & MARKERS ===
  tsh: {
    normal: 'TSH is within the validated euthyroid reference interval (0.4–4.0 mIU/L).',
    low: 'Suppressed TSH below reference interval. Correlate with Free T3, Total T4, and clinical thyroid signs.',
    high: 'Elevated TSH above reference interval. Correlate with Free T3/Total T4 and clinical evaluation of thyroid function.',
    clinicalSignificance: 'Primary screening hormone reflecting pituitary-thyroid feedback regulation.',
    limitations: 'Acute non-thyroidal illness, pregnancy, and medications may transiently alter TSH.',
  },
  free_t3: {
    normal: 'Free T3 is within the validated reference interval (2.0–4.4 pg/mL).',
    low: 'Reduced Free T3 below reference interval. Interpret alongside TSH, Total T4, and clinical context.',
    high: 'Elevated Free T3 above reference interval. Correlate with TSH, Total T4, and clinical thyroid status.',
    clinicalSignificance: 'Measures unbound biologically active triiodothyronine.',
    limitations: 'Acute systemic illness can reduce peripheral conversion of T4 to T3.',
  },
  total_t4: {
    normal: 'Total T4 is within the validated reference interval (4.5–12.0 ug/dL).',
    low: 'Reduced Total T4 below reference interval. Interpret alongside TSH and binding-protein status.',
    high: 'Elevated Total T4 above reference interval. Correlate with TSH, Free T3, pregnancy/estrogens, and clinical presentation.',
    clinicalSignificance: 'Measures total circulating thyroxine (bound and free).',
    limitations: 'Altered thyroid-binding globulin levels (e.g., pregnancy) affect Total T4 independently of free hormone.',
  },
  crp: {
    normal: 'CRP is within the validated non-elevated reference interval (0–5 mg/L).',
    high: 'Elevated CRP above reference interval, indicating an active acute-phase inflammatory or infectious response. Correlate clinically.',
    clinicalSignificance: 'Sensitive, non-specific marker of systemic inflammation and tissue injury.',
    limitations: 'Cannot localize the source or distinguish infectious from non-infectious inflammation.',
  },
  hba1c: {
    normal: 'HbA1c is within the non-diabetic reference interval (4.0–5.6%).',
    low: 'Low HbA1c below reference limit; may occur with shortened RBC lifespan or hemolytic conditions.',
    high: 'Elevated HbA1c above reference interval, reflecting higher average blood glucose over the preceding 2–3 months. Correlate with fasting glucose and clinical history.',
    clinicalSignificance: 'Reflects average glycemic exposure over the lifespan of circulating erythrocytes.',
    limitations: 'Hemoglobinopathies, anemia, recent transfusion, or altered RBC turnover can affect accuracy.',
  },
  fs_result: {
    normal: 'Hormone panel finding within expected reference limits as documented above.',
    abnormal: 'Finding outside expected reference range; correlate clinically with full endocrine context.',
    clinicalSignificance: 'Interpret strictly alongside validated assay reference limits and clinical timing.',
    limitations: 'Must be correlated with patient sex, cycle phase/age, and clinical presentation.',
  },
};

export const getDefaultParameterInterpretationTemplates = ({
  param = null,
  category = null,
  test = null,
} = {}) => {
  const dept = String(category?.departmentType || '').toUpperCase();
  const isRadiology = dept === 'RADIOLOGY' || test?.sampleType === 'IMAGING';
  const label = param?.labelEn || test?.nameEn || 'Parameter';
  const key = String(param?.key || '').trim().toLowerCase();

  if (isRadiology) {
    return {
      normal: `${label}: No acute sonographic abnormality identified within the visualized structures. Appearance falls within expected anatomical limits.`,
      low: '',
      high: '',
      positive: '',
      negative: `${label}: Negative for acute focal lesion or free fluid within the limitations of ultrasound evaluation.`,
      abnormal: `${label}: Abnormal sonographic finding(s) documented above. Correlate clinically and consider follow-up imaging if indicated.`,
      clinicalSignificance:
        'Ultrasound provides real-time structural imaging interpreted alongside physical examination and clinical history.',
      limitations:
        'Overlying bowel gas, body habitus, or early lesions may limit acoustic visualization. Radiologist/physician correlation is required.',
    };
  }

  const specific = SPECIFIC_PARAM_TEMPLATES[key];
  if (specific) {
    return {
      normal: specific.normal || '',
      low: specific.low || '',
      high: specific.high || '',
      positive: specific.positive || '',
      negative: specific.negative || '',
      abnormal: specific.abnormal || '',
      clinicalSignificance: specific.clinicalSignificance || '',
      limitations: specific.limitations || '',
    };
  }

  if (param?.inputType === 'NUMBER') {
    return {
      normal: `${label} is within the validated reference interval. No quantitative deviation detected.`,
      low: `${label} is below the validated reference interval. Verify pre-analytical factors and correlate clinically.`,
      high: `${label} is above the validated reference interval. Correlate with clinical context and repeat testing if indicated.`,
      positive: '',
      negative: '',
      abnormal: `${label} falls outside the expected reference interval. Review for clinical correlation.`,
      clinicalSignificance: `Quantitative ${label} supports clinical assessment alongside related parameters and patient history.`,
      limitations:
        'Reference intervals vary by laboratory method, age, sex, and physiological state (including pregnancy). Not an automatic diagnosis.',
    };
  }

  return {
    normal: `${label} finding is within expected normal limits.`,
    low: '',
    high: '',
    positive: `${label} is POSITIVE/REACTIVE. Confirm per clinic algorithm and correlate clinically.`,
    negative: `${label} is NEGATIVE/NON-REACTIVE. Repeat if early-window suspicion persists.`,
    abnormal: `${label} finding is ABNORMAL. Recommend clinical correlation.`,
    clinicalSignificance: `Qualitative ${label} supports clinical assessment when integrated with examination and other investigations.`,
    limitations:
      'Analytical sensitivity and window periods vary by assay method. Do not establish a definitive diagnosis from a single result alone.',
  };
};

export const resolveEffectiveRangeEnhanced = (template, patient = null) => {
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
