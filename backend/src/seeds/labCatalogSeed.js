import TestCategory from '../models/TestCategory.js';
import LaboratoryTestType from '../models/LaboratoryTestType.js';
import {
  inferInterpretationMode,
  getDefaultWholeTestInterpretationTemplates,
  getDefaultParameterInterpretationTemplates,
} from '../utils/labInterpretationDefaults.js';

const buildTextParam = (key, labelEn, referenceRangeText = '', unit = '') => ({
  key,
  labelEn,
  unit,
  referenceRangeText,
  inputType: 'TEXT',
});

const buildNumberParam = (key, labelEn, unit, referenceRangeText, minNormal, maxNormal, extra = {}) => ({
  key,
  labelEn,
  unit,
  referenceRangeText,
  ...(minNormal !== undefined ? { minNormal } : {}),
  ...(maxNormal !== undefined ? { maxNormal } : {}),
  ...(extra.criticalMin !== undefined ? { criticalMin: extra.criticalMin } : {}),
  ...(extra.criticalMax !== undefined ? { criticalMax: extra.criticalMax } : {}),
  ...(Array.isArray(extra.sexRanges) ? { sexRanges: extra.sexRanges } : {}),
  inputType: 'NUMBER',
});

export const BETEZATA_CLINIC_CATALOG = [
  {
    code: 'CBC',
    legacyCodes: ['CBE', 'HEM'],
    nameEn: 'CBC (Complete Blood Count)',
    nameAm: 'ሙሉ የደም ቆጠራ (CBC)',
    departmentType: 'LABORATORY',
    description: 'Complete Blood Count package (300 ETB) plus independent Peripheral Morphology and Blood Parasite (BF) testing.',
    sortOrder: 1,
    accentColor: 'rose',
    tests: [
      {
        code: 'CBC',
        nameEn: 'CBC (Complete Blood Count)',
        nameAm: 'ሙሉ የደም ቆጠራ (CBC)',
        sampleType: 'BLOOD',
        price: 300,
        turnaroundMinutes: 45,
        sortOrder: 1,
        isPackage: true,
        individuallySelectable: true,
        description: 'Complete Blood Count package including Total WBC, Differential Count (L, E, M, B), Hemoglobin, Hematocrit, ESR, and Platelet Count.',
        includedComponents: [
          'Total WBC',
          'Differential Count (L, E, M, B)',
          'Hemoglobin',
          'Hematocrit',
          'ESR',
          'Platelet Count',
        ],
        parameterTemplates: [
          buildNumberParam('wbc', 'Total WBC', '10^9/L', '4.0 - 11.0', 4.0, 11.0, { criticalMin: 2.0, criticalMax: 30.0 }),
          buildNumberParam('lymphocytes', 'Lymphocytes (L)', '%', '20 - 40', 20, 40),
          buildNumberParam('eosinophils', 'Eosinophils (E)', '%', '1 - 6', 1, 6),
          buildNumberParam('monocytes', 'Monocytes (M)', '%', '2 - 10', 2, 10),
          buildNumberParam('basophils', 'Basophils (B)', '%', '0 - 2', 0, 2),
          buildNumberParam('hgb', 'Hemoglobin', 'g/dL', '12.0 - 17.5', 12.0, 17.5, {
            criticalMin: 7.0,
            criticalMax: 20.0,
            sexRanges: [
              { sex: 'MALE', minNormal: 13.5, maxNormal: 17.5, criticalMin: 7.0, criticalMax: 20.0, referenceRangeText: '13.5 - 17.5' },
              { sex: 'FEMALE', minNormal: 12.0, maxNormal: 16.0, criticalMin: 7.0, criticalMax: 20.0, referenceRangeText: '12.0 - 16.0' },
            ],
          }),
          buildNumberParam('hematocrit', 'Hematocrit', '%', '36 - 50', 36, 50, {
            criticalMin: 20,
            criticalMax: 60,
            sexRanges: [
              { sex: 'MALE', minNormal: 40, maxNormal: 50, criticalMin: 20, criticalMax: 60, referenceRangeText: '40 - 50' },
              { sex: 'FEMALE', minNormal: 36, maxNormal: 46, criticalMin: 20, criticalMax: 60, referenceRangeText: '36 - 46' },
            ],
          }),
          buildNumberParam('esr', 'ESR', 'mm/hr', '0 - 20', 0, 20),
          buildNumberParam('plt', 'Platelet Count', '10^9/L', '150 - 450', 150, 450, { criticalMin: 50, criticalMax: 1000 }),
        ],
      },
      {
        code: 'CBE-WBC',
        nameEn: 'Total WBC',
        nameAm: 'ጠቅላላ ነጭ የደም ሴል (Total WBC)',
        sampleType: 'BLOOD',
        price: 0,
        turnaroundMinutes: 30,
        sortOrder: 2,
        isPackage: false,
        individuallySelectable: false,
        parentPackageCode: 'CBC',
        description: 'Included automatically inside CBC (Complete Blood Count) package.',
        parameterTemplates: [buildNumberParam('total_wbc', 'Total WBC', '10^9/L', '4.0 - 11.0', 4.0, 11.0)],
      },
      {
        code: 'CBE-DIFF',
        nameEn: 'Differential Count (L, E, M, B)',
        nameAm: 'ዲፈረንሻል ቆጠራ (L, E, M, B)',
        sampleType: 'BLOOD',
        price: 0,
        turnaroundMinutes: 30,
        sortOrder: 3,
        isPackage: false,
        individuallySelectable: false,
        parentPackageCode: 'CBC',
        description: 'Included automatically inside CBC (Complete Blood Count) package.',
        parameterTemplates: [
          buildNumberParam('lymphocytes', 'Lymphocytes (L)', '%', '20 - 40', 20, 40),
          buildNumberParam('eosinophils', 'Eosinophils (E)', '%', '1 - 6', 1, 6),
          buildNumberParam('monocytes', 'Monocytes (M)', '%', '2 - 10', 2, 10),
          buildNumberParam('basophils', 'Basophils (B)', '%', '0 - 2', 0, 2),
        ],
      },
      {
        code: 'CBE-HGB',
        nameEn: 'Hemoglobin',
        nameAm: 'ሄሞግሎቢን',
        sampleType: 'BLOOD',
        price: 0,
        turnaroundMinutes: 25,
        sortOrder: 4,
        isPackage: false,
        individuallySelectable: false,
        parentPackageCode: 'CBC',
        description: 'Included automatically inside CBC (Complete Blood Count) package.',
        parameterTemplates: [buildNumberParam('hemoglobin', 'Hemoglobin', 'g/dL', '12.0 - 17.5', 12.0, 17.5)],
      },
      {
        code: 'CBE-HCT',
        nameEn: 'Hematocrit',
        nameAm: 'ሄማቶክሪት',
        sampleType: 'BLOOD',
        price: 0,
        turnaroundMinutes: 25,
        sortOrder: 5,
        isPackage: false,
        individuallySelectable: false,
        parentPackageCode: 'CBC',
        description: 'Included automatically inside CBC (Complete Blood Count) package.',
        parameterTemplates: [buildNumberParam('hematocrit', 'Hematocrit', '%', '36 - 50', 36, 50)],
      },
      {
        code: 'ESR',
        nameEn: 'ESR',
        nameAm: 'ESR ምርመራ',
        sampleType: 'BLOOD',
        price: 0,
        turnaroundMinutes: 60,
        sortOrder: 6,
        isPackage: false,
        individuallySelectable: false,
        parentPackageCode: 'CBC',
        description: 'Included automatically inside CBC (Complete Blood Count) package.',
        parameterTemplates: [buildNumberParam('esr', 'ESR (1 hr)', 'mm/hr', '0 - 20', 0, 20)],
      },
      {
        code: 'CBE-PLT',
        nameEn: 'Platelet Count',
        nameAm: 'ፕሌትሌት ቆጠራ',
        sampleType: 'BLOOD',
        price: 0,
        turnaroundMinutes: 30,
        sortOrder: 7,
        isPackage: false,
        individuallySelectable: false,
        parentPackageCode: 'CBC',
        description: 'Included automatically inside CBC (Complete Blood Count) package.',
        parameterTemplates: [buildNumberParam('platelets', 'Platelet Count', '10^9/L', '150 - 450', 150, 450)],
      },
      {
        code: 'CBE-MORPH',
        nameEn: 'Peripheral Morphology',
        nameAm: 'ፔሪፈራል ሞርፎሎጂ',
        sampleType: 'BLOOD',
        price: 300,
        turnaroundMinutes: 45,
        sortOrder: 8,
        isPackage: false,
        individuallySelectable: true,
        parameterTemplates: [buildTextParam('morphology', 'Peripheral Morphology', 'Normocytic normochromic')],
      },
      {
        code: 'CBE-BF',
        nameEn: 'Blood Parasite (BF)',
        nameAm: 'የደም ጥገኛ (BF / Malaria)',
        sampleType: 'BLOOD',
        price: 500,
        turnaroundMinutes: 30,
        sortOrder: 9,
        isPackage: false,
        individuallySelectable: true,
        parameterTemplates: [buildTextParam('blood_parasite', 'Blood Film (BF)', 'No hemoparasite seen')],
      },
    ],
  },
  {
    code: 'SEROLOGY',
    nameEn: 'Serology',
    nameAm: 'ሴሮሎጂ ምርመራዎች',
    departmentType: 'LABORATORY',
    description: 'Serological rapid and agglutination tests.',
    sortOrder: 2,
    accentColor: 'amber',
    tests: [
      { code: 'SER-VDRL', nameEn: 'VDRL (RPR)', sampleType: 'BLOOD', price: 150, turnaroundMinutes: 30, sortOrder: 1, parameterTemplates: [buildTextParam('vdrl', 'VDRL (RPR)', 'Non-reactive')] },
      { code: 'SER-HIV', nameEn: 'Rapid HIV Test', sampleType: 'BLOOD', price: 150, turnaroundMinutes: 30, sortOrder: 2, parameterTemplates: [buildTextParam('hiv', 'Rapid HIV Test', 'Non-reactive')] },
      { code: 'SER-BG', nameEn: 'Blood Group', sampleType: 'BLOOD', price: 150, turnaroundMinutes: 20, sortOrder: 3, parameterTemplates: [buildTextParam('blood_group', 'Blood Group & Rh', 'ABO / Rh')] },
      { code: 'SER-HP', nameEn: 'H. pylori', sampleType: 'BLOOD', price: 150, turnaroundMinutes: 30, sortOrder: 4, parameterTemplates: [buildTextParam('h_pylori', 'H. pylori', 'Negative')] },
      { code: 'SER-HCV', nameEn: 'HCV Antibody', sampleType: 'BLOOD', price: 150, turnaroundMinutes: 30, sortOrder: 5, parameterTemplates: [buildTextParam('hcv', 'HCV Antibody', 'Non-reactive')] },
      { code: 'SER-HBSAG', nameEn: 'HBsAg', sampleType: 'BLOOD', price: 150, turnaroundMinutes: 30, sortOrder: 6, parameterTemplates: [buildTextParam('hbsag', 'HBsAg', 'Non-reactive')] },
      { code: 'SER-ASO', nameEn: 'ASO Titer', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 30, sortOrder: 7, parameterTemplates: [buildTextParam('aso', 'ASO Titer', '< 200 IU/mL', 'IU/mL')] },
      { code: 'SER-RF', nameEn: 'Rheumatoid Factor', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 30, sortOrder: 8, parameterTemplates: [buildTextParam('rf', 'Rheumatoid Factor', 'Negative')] },
      { code: 'SER-WIDAL', nameEn: 'Widal', sampleType: 'BLOOD', price: 200, turnaroundMinutes: 30, sortOrder: 9, parameterTemplates: [buildTextParam('widal', 'Widal Test (O & H)', 'Non-reactive (< 1:80)')] },
      { code: 'SER-WF', nameEn: 'Weil-Felix', sampleType: 'BLOOD', price: 100, turnaroundMinutes: 30, sortOrder: 10, parameterTemplates: [buildTextParam('weil_felix', 'Weil-Felix (OX-19)', 'Non-reactive (< 1:80)')] },
      { code: 'SER-HCG', nameEn: 'HCG', sampleType: 'URINE', price: 60, turnaroundMinutes: 20, sortOrder: 11, parameterTemplates: [buildTextParam('hcg', 'HCG Pregnancy Test', 'Negative / Positive')] },
    ],
  },
  {
    code: 'CHEM',
    nameEn: 'Blood Chemistry',
    nameAm: 'የደም ኬሚስትሪ (Blood Chemistry)',
    departmentType: 'LABORATORY',
    description: 'Blood glucose, liver, renal, lipid, pancreatic, cardiac, and electrolyte chemistry assays.',
    sortOrder: 3,
    accentColor: 'cyan',
    tests: [
      { code: 'FBS', nameEn: 'FBS', nameAm: 'የጾም የደም ስኳር (FBS)', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 30, sortOrder: 1, parameterTemplates: [buildNumberParam('glucose', 'FBS (Fasting Glucose)', 'mg/dL', '70 - 110', 70, 110)] },
      { code: 'CHM-RBS', nameEn: 'RBS', sampleType: 'BLOOD', price: 150, turnaroundMinutes: 20, sortOrder: 2, parameterTemplates: [buildNumberParam('rbs', 'RBS (Random Glucose)', 'mg/dL', '70 - 140', 70, 140)] },
      { code: 'CHM-SGOT', nameEn: 'SGOT', sampleType: 'BLOOD', price: 150, turnaroundMinutes: 45, sortOrder: 3, parameterTemplates: [buildNumberParam('sgot', 'SGOT (AST)', 'U/L', '10 - 40', 10, 40)] },
      { code: 'CHM-SGPT', nameEn: 'SGPT', sampleType: 'BLOOD', price: 150, turnaroundMinutes: 45, sortOrder: 4, parameterTemplates: [buildNumberParam('sgpt', 'SGPT (ALT)', 'U/L', '7 - 56', 7, 56)] },
      { code: 'CHM-ALP', nameEn: 'ALP', sampleType: 'BLOOD', price: 150, turnaroundMinutes: 45, sortOrder: 5, parameterTemplates: [buildNumberParam('alp', 'ALP', 'U/L', '44 - 147', 44, 147)] },
      { code: 'CHM-DBIL', nameEn: 'Direct Bilirubin', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 6, parameterTemplates: [buildNumberParam('direct_bilirubin', 'Direct Bilirubin', 'mg/dL', '0.0 - 0.3', 0.0, 0.3)] },
      { code: 'CHM-TBIL', nameEn: 'Total Bilirubin', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 7, parameterTemplates: [buildNumberParam('total_bilirubin', 'Total Bilirubin', 'mg/dL', '0.1 - 1.2', 0.1, 1.2)] },
      { code: 'CHM-GGT', nameEn: 'GGT', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 8, parameterTemplates: [buildNumberParam('ggt', 'GGT', 'U/L', '8 - 61', 8, 61)] },
      { code: 'CHM-UREA', nameEn: 'Urea', sampleType: 'BLOOD', price: 150, turnaroundMinutes: 45, sortOrder: 9, parameterTemplates: [buildNumberParam('urea', 'Urea', 'mg/dL', '10 - 50', 10, 50)] },
      { code: 'CHM-CREAT', nameEn: 'Creatinine', sampleType: 'BLOOD', price: 150, turnaroundMinutes: 45, sortOrder: 10, parameterTemplates: [buildNumberParam('creatinine', 'Creatinine', 'mg/dL', '0.6 - 1.3', 0.6, 1.3)] },
      { code: 'CHM-TG', nameEn: 'Triglycerides', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 11, parameterTemplates: [buildNumberParam('triglycerides', 'Triglycerides', 'mg/dL', '0 - 150', 0, 150)] },
      { code: 'CHM-CHOL', nameEn: 'Cholesterol', sampleType: 'BLOOD', price: 350, turnaroundMinutes: 45, sortOrder: 12, parameterTemplates: [buildNumberParam('cholesterol', 'Total Cholesterol', 'mg/dL', '0 - 200', 0, 200)] },
      { code: 'CHM-LDL', nameEn: 'LDL', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 13, parameterTemplates: [buildNumberParam('ldl', 'LDL Cholesterol', 'mg/dL', '0 - 100', 0, 100)] },
      { code: 'CHM-HDL', nameEn: 'HDL', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 14, parameterTemplates: [buildNumberParam('hdl', 'HDL Cholesterol', 'mg/dL', '40 - 80', 40, 80)] },
      { code: 'CHM-TP', nameEn: 'Total Protein', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 15, parameterTemplates: [buildNumberParam('total_protein', 'Total Protein', 'g/dL', '6.0 - 8.3', 6.0, 8.3)] },
      { code: 'CHM-ALB', nameEn: 'Albumin', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 16, parameterTemplates: [buildNumberParam('albumin', 'Albumin', 'g/dL', '3.5 - 5.2', 3.5, 5.2)] },
      { code: 'CHM-AMY', nameEn: 'Amylase', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 17, parameterTemplates: [buildNumberParam('amylase', 'Amylase', 'U/L', '28 - 100', 28, 100)] },
      { code: 'CHM-LIP', nameEn: 'Lipase', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 18, parameterTemplates: [buildNumberParam('lipase', 'Lipase', 'U/L', '0 - 160', 0, 160)] },
      { code: 'CHM-LDH', nameEn: 'LDH', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 19, parameterTemplates: [buildNumberParam('ldh', 'LDH', 'U/L', '140 - 280', 140, 280)] },
      { code: 'CHM-CPK', nameEn: 'CPK', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 20, parameterTemplates: [buildNumberParam('cpk', 'CPK', 'U/L', '20 - 200', 20, 200)] },
      { code: 'CHM-NA', nameEn: 'Sodium (Na)', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 21, parameterTemplates: [buildNumberParam('sodium', 'Sodium (Na)', 'mmol/L', '135 - 145', 135, 145)] },
      { code: 'CHM-CL', nameEn: 'Chloride (Cl)', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 22, parameterTemplates: [buildNumberParam('chloride', 'Chloride (Cl)', 'mmol/L', '96 - 106', 96, 106)] },
      { code: 'CHM-CA', nameEn: 'Calcium (Ca)', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 23, parameterTemplates: [buildNumberParam('calcium', 'Calcium (Ca)', 'mg/dL', '8.5 - 10.5', 8.5, 10.5)] },
      { code: 'CHM-MG', nameEn: 'Magnesium (Mg)', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 24, parameterTemplates: [buildNumberParam('magnesium', 'Magnesium (Mg)', 'mg/dL', '1.7 - 2.2', 1.7, 2.2)] },
      { code: 'CHM-HCO3', nameEn: 'Bicarbonate', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 25, parameterTemplates: [buildNumberParam('bicarbonate', 'Bicarbonate', 'mmol/L', '22 - 29', 22, 29)] },
      { code: 'CHM-PHOS', nameEn: 'Phosphonate', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 26, parameterTemplates: [buildNumberParam('phosphonate', 'Phosphonate', 'mg/dL', '2.5 - 4.5', 2.5, 4.5)] },
      { code: 'CHM-UA', nameEn: 'Uric Acid', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 45, sortOrder: 27, parameterTemplates: [buildNumberParam('uric_acid', 'Uric Acid', 'mg/dL', '3.4 - 7.0', 3.4, 7.0)] },
    ],
  },
  {
    code: 'BACT',
    nameEn: 'Bacteriology',
    nameAm: 'ባክቴሪዮሎጂ (Bacteriology)',
    departmentType: 'LABORATORY',
    description: 'Complete Bacteriology package (300 ETB) including KOH, Gram Stain, Wet Mount, and AFB 1-3.',
    sortOrder: 4,
    accentColor: 'emerald',
    tests: [
      {
        code: 'BACT-PKG',
        nameEn: 'Bacteriology (Complete Package)',
        nameAm: 'ሙሉ ባክቴሪዮሎጂ ምርመራ (ጥቅል)',
        sampleType: 'SWAB',
        price: 300,
        turnaroundMinutes: 60,
        sortOrder: 0,
        isPackage: true,
        individuallySelectable: true,
        description: 'Complete Bacteriology examination package including KOH, Gram Stain, Wet Mount, AFB 1, AFB 2, and AFB 3.',
        includedComponents: ['KOH', 'Gram Stain', 'Wet Mount', 'AFB 1', 'AFB 2', 'AFB 3'],
        parameterTemplates: [
          buildTextParam('koh', 'KOH Preparation', 'No fungal elements seen'),
          buildTextParam('gram_stain', 'Gram Stain', 'No organisms seen'),
          buildTextParam('wet_mount', 'Wet Mount', 'Normal'),
          buildTextParam('afb1', 'AFB Smear 1', 'No AFB seen'),
          buildTextParam('afb2', 'AFB Smear 2', 'No AFB seen'),
          buildTextParam('afb3', 'AFB Smear 3', 'No AFB seen'),
        ],
      },
      { code: 'BAC-KOH', nameEn: 'KOH', sampleType: 'SWAB', price: 0, turnaroundMinutes: 30, sortOrder: 1, isPackage: false, individuallySelectable: false, parentPackageCode: 'BACT-PKG', description: 'Included automatically inside Bacteriology (Complete Package).', parameterTemplates: [buildTextParam('koh', 'KOH Preparation', 'No fungal elements seen')] },
      { code: 'BAC-GRAM', nameEn: 'Gram Stain', sampleType: 'SWAB', price: 0, turnaroundMinutes: 30, sortOrder: 2, isPackage: false, individuallySelectable: false, parentPackageCode: 'BACT-PKG', description: 'Included automatically inside Bacteriology (Complete Package).', parameterTemplates: [buildTextParam('gram_stain', 'Gram Stain', 'No organisms seen')] },
      { code: 'BAC-WET', nameEn: 'Wet Mount', sampleType: 'SWAB', price: 0, turnaroundMinutes: 25, sortOrder: 3, isPackage: false, individuallySelectable: false, parentPackageCode: 'BACT-PKG', description: 'Included automatically inside Bacteriology (Complete Package).', parameterTemplates: [buildTextParam('wet_mount', 'Wet Mount', 'Normal')] },
      { code: 'BAC-AFB1', nameEn: 'AFB 1', sampleType: 'SPUTUM', price: 0, turnaroundMinutes: 60, sortOrder: 4, isPackage: false, individuallySelectable: false, parentPackageCode: 'BACT-PKG', description: 'Included automatically inside Bacteriology (Complete Package).', parameterTemplates: [buildTextParam('afb1', 'AFB Smear 1', 'No AFB seen')] },
      { code: 'BAC-AFB2', nameEn: 'AFB 2', sampleType: 'SPUTUM', price: 0, turnaroundMinutes: 60, sortOrder: 5, isPackage: false, individuallySelectable: false, parentPackageCode: 'BACT-PKG', description: 'Included automatically inside Bacteriology (Complete Package).', parameterTemplates: [buildTextParam('afb2', 'AFB Smear 2', 'No AFB seen')] },
      { code: 'BAC-AFB3', nameEn: 'AFB 3', sampleType: 'SPUTUM', price: 0, turnaroundMinutes: 60, sortOrder: 6, isPackage: false, individuallySelectable: false, parentPackageCode: 'BACT-PKG', description: 'Included automatically inside Bacteriology (Complete Package).', parameterTemplates: [buildTextParam('afb3', 'AFB Smear 3', 'No AFB seen')] },
    ],
  },
  {
    code: 'URINE',
    nameEn: 'Urine Analysis',
    nameAm: 'የሽንት ምርመራ (Urine Analysis)',
    departmentType: 'LABORATORY',
    description: 'Complete Urine Analysis package (300 ETB) covering physical & dipstick chemistry parameters.',
    sortOrder: 5,
    accentColor: 'teal',
    tests: [
      {
        code: 'URINE-PKG',
        nameEn: 'Urine Analysis (Complete Package)',
        nameAm: 'ሙሉ የሽንት ምርመራ (ጥቅል)',
        sampleType: 'URINE',
        price: 300,
        turnaroundMinutes: 25,
        sortOrder: 0,
        isPackage: true,
        individuallySelectable: true,
        description: 'Complete Urine Analysis package including Color, PH, Leukocytes, Specific Gravity (SG), Protein, Glucose, Ketone, Bilirubin, Nitrate, and Blood.',
        includedComponents: [
          'Color',
          'PH',
          'Leukocytes',
          'Specific Gravity (SG)',
          'Protein',
          'Glucose',
          'Ketone',
          'Bilirubin',
          'Nitrate',
          'Blood',
        ],
        parameterTemplates: [
          buildTextParam('urine_color', 'Color', 'Pale Yellow / Amber'),
          buildNumberParam('urine_ph', 'PH', '', '4.5 - 8.0', 4.5, 8.0),
          buildTextParam('urine_leukocytes', 'Leukocytes', 'Negative'),
          buildNumberParam('urine_sg', 'Specific Gravity (SG)', '', '1.005 - 1.030', 1.005, 1.03),
          buildTextParam('urine_protein', 'Protein', 'Negative'),
          buildTextParam('urine_glucose', 'Glucose', 'Negative'),
          buildTextParam('urine_ketone', 'Ketone', 'Negative'),
          buildTextParam('urine_bilirubin', 'Bilirubin', 'Negative'),
          buildTextParam('urine_nitrate', 'Nitrate', 'Negative'),
          buildTextParam('urine_blood', 'Blood', 'Negative'),
        ],
      },
      { code: 'URN-COLOR', nameEn: 'Color', sampleType: 'URINE', price: 0, turnaroundMinutes: 20, sortOrder: 1, isPackage: false, individuallySelectable: false, parentPackageCode: 'URINE-PKG', description: 'Included automatically inside Urine Analysis (Complete Package).', parameterTemplates: [buildTextParam('urine_color', 'Color', 'Pale Yellow / Amber')] },
      { code: 'URN-PH', nameEn: 'PH', sampleType: 'URINE', price: 0, turnaroundMinutes: 20, sortOrder: 2, isPackage: false, individuallySelectable: false, parentPackageCode: 'URINE-PKG', description: 'Included automatically inside Urine Analysis (Complete Package).', parameterTemplates: [buildNumberParam('urine_ph', 'PH', '', '4.5 - 8.0', 4.5, 8.0)] },
      { code: 'URN-LEU', nameEn: 'Leukocytes', sampleType: 'URINE', price: 0, turnaroundMinutes: 20, sortOrder: 3, isPackage: false, individuallySelectable: false, parentPackageCode: 'URINE-PKG', description: 'Included automatically inside Urine Analysis (Complete Package).', parameterTemplates: [buildTextParam('urine_leukocytes', 'Leukocytes', 'Negative')] },
      { code: 'URN-SG', nameEn: 'Specific Gravity (SG)', sampleType: 'URINE', price: 0, turnaroundMinutes: 20, sortOrder: 4, isPackage: false, individuallySelectable: false, parentPackageCode: 'URINE-PKG', description: 'Included automatically inside Urine Analysis (Complete Package).', parameterTemplates: [buildNumberParam('urine_sg', 'Specific Gravity (SG)', '', '1.005 - 1.030', 1.005, 1.03)] },
      { code: 'URN-PROT', nameEn: 'Protein', sampleType: 'URINE', price: 0, turnaroundMinutes: 20, sortOrder: 5, isPackage: false, individuallySelectable: false, parentPackageCode: 'URINE-PKG', description: 'Included automatically inside Urine Analysis (Complete Package).', parameterTemplates: [buildTextParam('urine_protein', 'Protein', 'Negative')] },
      { code: 'URN-GLU', nameEn: 'Glucose', sampleType: 'URINE', price: 0, turnaroundMinutes: 20, sortOrder: 6, isPackage: false, individuallySelectable: false, parentPackageCode: 'URINE-PKG', description: 'Included automatically inside Urine Analysis (Complete Package).', parameterTemplates: [buildTextParam('urine_glucose', 'Glucose', 'Negative')] },
      { code: 'URN-KET', nameEn: 'Ketone', sampleType: 'URINE', price: 0, turnaroundMinutes: 20, sortOrder: 7, isPackage: false, individuallySelectable: false, parentPackageCode: 'URINE-PKG', description: 'Included automatically inside Urine Analysis (Complete Package).', parameterTemplates: [buildTextParam('urine_ketone', 'Ketone', 'Negative')] },
      { code: 'URN-BIL', nameEn: 'Bilirubin', sampleType: 'URINE', price: 0, turnaroundMinutes: 20, sortOrder: 8, isPackage: false, individuallySelectable: false, parentPackageCode: 'URINE-PKG', description: 'Included automatically inside Urine Analysis (Complete Package).', parameterTemplates: [buildTextParam('urine_bilirubin', 'Bilirubin', 'Negative')] },
      { code: 'URN-NIT', nameEn: 'Nitrate', sampleType: 'URINE', price: 0, turnaroundMinutes: 20, sortOrder: 9, isPackage: false, individuallySelectable: false, parentPackageCode: 'URINE-PKG', description: 'Included automatically inside Urine Analysis (Complete Package).', parameterTemplates: [buildTextParam('urine_nitrate', 'Nitrate', 'Negative')] },
      { code: 'URN-BLD', nameEn: 'Blood', sampleType: 'URINE', price: 0, turnaroundMinutes: 20, sortOrder: 10, isPackage: false, individuallySelectable: false, parentPackageCode: 'URINE-PKG', description: 'Included automatically inside Urine Analysis (Complete Package).', parameterTemplates: [buildTextParam('urine_blood', 'Blood', 'Negative')] },
    ],
  },
  {
    code: 'MICROSCOPY',
    nameEn: 'Microscopy',
    nameAm: 'ማይክሮስኮፒ (Microscopy)',
    departmentType: 'LABORATORY',
    description: 'Urine sediment microscopic cellular, cast, and crystal analysis.',
    sortOrder: 6,
    accentColor: 'indigo',
    tests: [
      { code: 'MIC-EPI', nameEn: 'Epithelial Cells', sampleType: 'URINE', price: 300, turnaroundMinutes: 25, sortOrder: 1, parameterTemplates: [buildTextParam('epithelial_cells', 'Epithelial Cells', '0 - 5 /HPF', '/HPF')] },
      { code: 'MIC-WBC', nameEn: 'WBC', sampleType: 'URINE', price: 300, turnaroundMinutes: 25, sortOrder: 2, parameterTemplates: [buildTextParam('microscopy_wbc', 'WBC', '0 - 5 /HPF', '/HPF')] },
      { code: 'MIC-RBC', nameEn: 'RBC', sampleType: 'URINE', price: 300, turnaroundMinutes: 25, sortOrder: 3, parameterTemplates: [buildTextParam('microscopy_rbc', 'RBC', '0 - 2 /HPF', '/HPF')] },
      { code: 'MIC-CAST', nameEn: 'Cast', sampleType: 'URINE', price: 300, turnaroundMinutes: 25, sortOrder: 4, parameterTemplates: [buildTextParam('cast', 'Cast', 'None seen', '/LPF')] },
      { code: 'MIC-CRYS', nameEn: 'Crystal', sampleType: 'URINE', price: 300, turnaroundMinutes: 25, sortOrder: 5, parameterTemplates: [buildTextParam('crystal', 'Crystal', 'None seen', '/HPF')] },
    ],
  },
  {
    code: 'STOOL_EXAM',
    nameEn: 'Parasitology',
    nameAm: 'ፓራሲቶሎጂ / የሰገራ ምርመራ (Parasitology)',
    departmentType: 'LABORATORY',
    description: 'Complete Parasitology / Stool examination package (300 ETB) covering consistency, O/P, and other findings.',
    sortOrder: 7,
    accentColor: 'blue',
    tests: [
      {
        code: 'PARA-PKG',
        nameEn: 'Parasitology (Complete Package)',
        nameAm: 'ሙሉ ፓራሲቶሎጂ / የሰገራ ምርመራ (ጥቅል)',
        sampleType: 'STOOL',
        price: 300,
        turnaroundMinutes: 30,
        sortOrder: 0,
        isPackage: true,
        individuallySelectable: true,
        description: 'Complete Parasitology package including Stool Consistency, O/P (Ova & Parasite), and Others.',
        includedComponents: ['Stool Consistency', 'O/P', 'Others'],
        parameterTemplates: [
          buildTextParam('stool_consistency', 'Stool Consistency', 'Formed / Soft'),
          buildTextParam('ova_parasite', 'O/P (Ova & Parasite)', 'No ova or parasite seen'),
          buildTextParam('stool_others', 'Other Stool Findings', 'None'),
        ],
      },
      { code: 'STL-CONS', nameEn: 'Stool Consistency', sampleType: 'STOOL', price: 0, turnaroundMinutes: 30, sortOrder: 1, isPackage: false, individuallySelectable: false, parentPackageCode: 'PARA-PKG', description: 'Included automatically inside Parasitology (Complete Package).', parameterTemplates: [buildTextParam('stool_consistency', 'Stool Consistency', 'Formed / Soft')] },
      { code: 'STL-OP', nameEn: 'O/P', sampleType: 'STOOL', price: 0, turnaroundMinutes: 30, sortOrder: 2, isPackage: false, individuallySelectable: false, parentPackageCode: 'PARA-PKG', description: 'Included automatically inside Parasitology (Complete Package).', parameterTemplates: [buildTextParam('ova_parasite', 'O/P (Ova & Parasite)', 'No ova or parasite seen')] },
      { code: 'STL-OTH', nameEn: 'Others', sampleType: 'STOOL', price: 0, turnaroundMinutes: 30, sortOrder: 3, isPackage: false, individuallySelectable: false, parentPackageCode: 'PARA-PKG', description: 'Included automatically inside Parasitology (Complete Package).', parameterTemplates: [buildTextParam('stool_others', 'Other Stool Findings', 'None')] },
    ],
  },
  {
    code: 'HORM',
    nameEn: 'Hormones',
    nameAm: 'የሆርሞን ምርመራዎች (Hormones)',
    departmentType: 'LABORATORY',
    description: 'Endocrine thyroid panel, CRP, HbA1c, and F/S investigations.',
    sortOrder: 8,
    accentColor: 'violet',
    tests: [
      { code: 'HRM-FS', nameEn: 'F/S', sampleType: 'BLOOD', price: 300, turnaroundMinutes: 60, sortOrder: 1, parameterTemplates: [buildTextParam('fs_result', 'F/S', '')] },
      { code: 'HRM-FT3', nameEn: 'Free T3', sampleType: 'BLOOD', price: 1000, turnaroundMinutes: 90, sortOrder: 2, parameterTemplates: [buildNumberParam('free_t3', 'Free T3', 'pg/mL', '2.0 - 4.4', 2.0, 4.4)] },
      { code: 'HRM-TT4', nameEn: 'Total T4', sampleType: 'BLOOD', price: 1000, turnaroundMinutes: 90, sortOrder: 3, parameterTemplates: [buildNumberParam('total_t4', 'Total T4', 'ug/dL', '4.5 - 12.0', 4.5, 12.0)] },
      {
        code: 'TSH',
        nameEn: 'TSH',
        nameAm: 'TSH የታይሮይድ ሆርሞን',
        sampleType: 'BLOOD',
        price: 1000,
        turnaroundMinutes: 90,
        sortOrder: 4,
        parameterTemplates: [buildNumberParam('tsh', 'TSH', 'mIU/L', '0.4 - 4.0', 0.4, 4.0)],
      },
      { code: 'HRM-CRP', nameEn: 'CRP', sampleType: 'BLOOD', price: 350, turnaroundMinutes: 45, sortOrder: 5, parameterTemplates: [buildNumberParam('crp', 'CRP (C-Reactive Protein)', 'mg/L', '0 - 5', 0, 5)] },
      { code: 'HRM-HBA1C', nameEn: 'HbA1c', sampleType: 'BLOOD', price: 800, turnaroundMinutes: 60, sortOrder: 6, parameterTemplates: [buildNumberParam('hba1c', 'HbA1c', '%', '4.0 - 5.6', 4.0, 5.6)] },
    ],
  },
  {
    code: 'RAD',
    nameEn: 'Radiology & Ultrasound',
    nameAm: 'ራዲዮሎጂ እና አልትራሳውንድ',
    departmentType: 'RADIOLOGY',
    description: 'Diagnostic ultrasound imaging investigations.',
    sortOrder: 9,
    accentColor: 'sky',
    tests: [
      {
        code: 'US-ABD',
        nameEn: 'Abdominal Ultrasound',
        nameAm: 'የሆድ አልትራሳውንድ',
        sampleType: 'IMAGING',
        price: 500,
        turnaroundMinutes: 30,
        sortOrder: 1,
        parameterTemplates: [buildTextParam('findings', 'Ultrasound Findings', 'Normal abdominal viscera')],
      },
      {
        code: 'US-OB',
        nameEn: 'Obstetric / Pelvic Ultrasound',
        nameAm: 'የማህፀን / ፔልቪክ አልትራሳውንድ',
        sampleType: 'IMAGING',
        price: 500,
        turnaroundMinutes: 30,
        sortOrder: 2,
        parameterTemplates: [buildTextParam('findings', 'Pelvic / Obstetric Findings', 'Normal study')],
      },
    ],
  },
];

const LEGACY_DEACTIVATE_CATEGORY_CODES = ['MICRO'];
const LEGACY_DEACTIVATE_TEST_CODES = ['LFT', 'RFT', 'UA', 'STOOL'];

const sameStringList = (a = [], b = []) =>
  a.length === b.length && a.every((val, idx) => val === b[idx]);

const sameTemplateDetails = (a = [], b = []) =>
  a.length === b.length &&
  a.every(
    (val, idx) =>
      val?.key === b[idx]?.key &&
      (val?.criticalMin ?? null) === (b[idx]?.criticalMin ?? null) &&
      (val?.criticalMax ?? null) === (b[idx]?.criticalMax ?? null) &&
      (val?.sexRanges?.length || 0) === (b[idx]?.sexRanges?.length || 0)
  );

const upsertCatalogTest = async (category, testDef, codeToId, summary) => {
  const existingTest = await LaboratoryTestType.findOne({ code: testDef.code });
  const targetPrice = testDef.price === undefined ? null : testDef.price;
  const targetIsPackage = Boolean(testDef.isPackage);
  const targetIndividuallySelectable =
    testDef.individuallySelectable === undefined ? true : Boolean(testDef.individuallySelectable);
  const targetParentPackageId = testDef.parentPackageCode
    ? codeToId.get(testDef.parentPackageCode) || null
    : null;
  const targetIncludedComponents = Array.isArray(testDef.includedComponents)
    ? testDef.includedComponents
    : [];
  const targetInterpretationMode = inferInterpretationMode({
    category,
    test: { code: testDef.code, nameEn: testDef.nameEn, interpretationMode: testDef.interpretationMode },
  });
  const targetWholeTemplates =
    targetInterpretationMode === 'WHOLE_TEST'
      ? getDefaultWholeTestInterpretationTemplates({
          category,
          test: { code: testDef.code, nameEn: testDef.nameEn },
        })
      : { normal: '', commonAbnormal: '', clinicalSignificance: '', limitations: '', samplePatterns: [] };
  const buildEnrichedParams = (rawParams = []) =>
    rawParams.map((p) => ({
      ...p,
      interpretationTemplates:
        targetInterpretationMode === 'PER_PARAMETER'
          ? getDefaultParameterInterpretationTemplates({ param: p, category, test: testDef })
          : { normal: '', low: '', high: '', positive: '', negative: '', abnormal: '', clinicalSignificance: '', limitations: '' },
    }));

  if (!existingTest) {
    const created = await LaboratoryTestType.create({
      code: testDef.code,
      categoryId: category._id,
      nameEn: testDef.nameEn,
      nameAm: testDef.nameAm || '',
      sampleType: testDef.sampleType,
      price: targetPrice,
      turnaroundMinutes: testDef.turnaroundMinutes || 30,
      description: testDef.description || '',
      sortOrder: testDef.sortOrder ?? 100,
      isPackage: targetIsPackage,
      individuallySelectable: targetIndividuallySelectable,
      parentPackageId: targetParentPackageId,
      includedComponents: targetIncludedComponents,
      interpretationMode: targetInterpretationMode,
      wholeTestInterpretationTemplates: targetWholeTemplates,
      parameterTemplates: buildEnrichedParams(testDef.parameterTemplates || []),
      isActive: true,
    });
    codeToId.set(created.code, created._id);
    summary.createdTests += 1;
    return;
  }

  let dirty = false;
  if (String(existingTest.categoryId) !== String(category._id)) {
    existingTest.categoryId = category._id;
    dirty = true;
  }
  if (existingTest.nameEn !== testDef.nameEn) {
    existingTest.nameEn = testDef.nameEn;
    dirty = true;
  }
  if (testDef.nameAm && existingTest.nameAm !== testDef.nameAm) {
    existingTest.nameAm = testDef.nameAm;
    dirty = true;
  }
  if (existingTest.sampleType !== testDef.sampleType) {
    existingTest.sampleType = testDef.sampleType;
    dirty = true;
  }
  if ((existingTest.price ?? null) !== targetPrice) {
    existingTest.price = targetPrice;
    dirty = true;
  }
  if (existingTest.sortOrder !== (testDef.sortOrder ?? 100)) {
    existingTest.sortOrder = testDef.sortOrder ?? 100;
    dirty = true;
  }
  if (Boolean(existingTest.isPackage) !== targetIsPackage) {
    existingTest.isPackage = targetIsPackage;
    dirty = true;
  }
  if (Boolean(existingTest.individuallySelectable ?? true) !== targetIndividuallySelectable) {
    existingTest.individuallySelectable = targetIndividuallySelectable;
    dirty = true;
  }
  if (String(existingTest.parentPackageId || '') !== String(targetParentPackageId || '')) {
    existingTest.parentPackageId = targetParentPackageId;
    dirty = true;
  }
  if (!sameStringList(existingTest.includedComponents || [], targetIncludedComponents)) {
    existingTest.includedComponents = targetIncludedComponents;
    dirty = true;
  }
  if (testDef.description && existingTest.description !== testDef.description) {
    existingTest.description = testDef.description;
    dirty = true;
  }
  if (!existingTest.isActive) {
    existingTest.isActive = true;
    dirty = true;
  }
  const shouldSyncTemplates =
    testDef.parameterTemplates?.length &&
    (!existingTest.parameterTemplates?.length ||
      (targetIsPackage && !sameTemplateDetails(existingTest.parameterTemplates, testDef.parameterTemplates)));
  if (shouldSyncTemplates) {
    existingTest.parameterTemplates = buildEnrichedParams(testDef.parameterTemplates);
    dirty = true;
  }
  // Ensure interpretationMode and clinic-specific sample templates are persisted without overwriting staff customizations
  if (existingTest.interpretationMode !== targetInterpretationMode) {
    existingTest.interpretationMode = targetInterpretationMode;
    dirty = true;
  }
  if (targetInterpretationMode === 'WHOLE_TEST') {
    const wt = existingTest.wholeTestInterpretationTemplates || {};
    const hasWhole =
      String(wt.normal || '').trim() ||
      String(wt.commonAbnormal || '').trim() ||
      (Array.isArray(wt.samplePatterns) && wt.samplePatterns.length > 0);
    if (!hasWhole) {
      existingTest.wholeTestInterpretationTemplates = targetWholeTemplates;
      dirty = true;
    }
    // Strip stray per-parameter sample templates on WHOLE_TEST entries so UI stays clean
    const currentParams = existingTest.parameterTemplates || [];
    if (
      currentParams.some(
        (p) => p.interpretationTemplates && Object.values(p.interpretationTemplates).some((v) => String(v || '').trim())
      )
    ) {
      existingTest.parameterTemplates = currentParams.map((p) => {
        const plain = typeof p.toObject === 'function' ? p.toObject() : p;
        return {
          ...plain,
          interpretationTemplates: {
            normal: '',
            low: '',
            high: '',
            positive: '',
            negative: '',
            abnormal: '',
            clinicalSignificance: '',
            limitations: '',
          },
        };
      });
      dirty = true;
    }
  } else {
    const currentParams = existingTest.parameterTemplates || [];
    let paramsUpdated = false;
    const nextParams = currentParams.map((p) => {
      const plain = typeof p.toObject === 'function' ? p.toObject() : p;
      const it = plain.interpretationTemplates || {};
      const hasAny = Object.values(it).some((v) => String(v || '').trim().length > 0);
      if (hasAny) return plain;
      paramsUpdated = true;
      return {
        ...plain,
        interpretationTemplates: getDefaultParameterInterpretationTemplates({
          param: plain,
          category,
          test: testDef,
        }),
      };
    });
    if (paramsUpdated) {
      existingTest.parameterTemplates = nextParams;
      dirty = true;
    }
  }
  if (dirty) {
    await existingTest.save();
    summary.updatedTests += 1;
  }
  codeToId.set(existingTest.code, existingTest._id);
};

export const syncBetezataLabCatalog = async () => {
  const summary = {
    createdCategories: 0,
    updatedCategories: 0,
    createdTests: 0,
    updatedTests: 0,
    migratedCbeToCbc: false,
    deactivatedLegacyCategories: 0,
    deactivatedLegacyTests: 0,
  };

  // Preserve ObjectId by renaming legacy CBE or HEM category in place when CBC does not exist yet
  let existingCbc = await TestCategory.findOne({ code: 'CBC' });
  const existingCbe = await TestCategory.findOne({ code: 'CBE' });
  const existingHem = await TestCategory.findOne({ code: 'HEM' });

  if (!existingCbc && existingCbe) {
    existingCbe.code = 'CBC';
    existingCbe.nameEn = 'CBC (Complete Blood Count)';
    existingCbe.nameAm = 'ሙሉ የደም ቆጠራ (CBC)';
    await existingCbe.save();
    existingCbc = existingCbe;
    summary.migratedCbeToCbc = true;
  } else if (!existingCbc && existingHem) {
    existingHem.code = 'CBC';
    existingHem.nameEn = 'CBC (Complete Blood Count)';
    existingHem.nameAm = 'ሙሉ የደም ቆጠራ (CBC)';
    await existingHem.save();
    existingCbc = existingHem;
    summary.migratedCbeToCbc = true;
  }

  for (const duplicateLegacy of [existingCbe, existingHem]) {
    if (duplicateLegacy && existingCbc && String(duplicateLegacy._id) !== String(existingCbc._id)) {
      await LaboratoryTestType.updateMany(
        { categoryId: duplicateLegacy._id },
        { $set: { categoryId: existingCbc._id } }
      );
      if (duplicateLegacy.isActive) {
        duplicateLegacy.isActive = false;
        await duplicateLegacy.save();
        summary.deactivatedLegacyCategories += 1;
      }
    }
  }

  const codeToId = new Map();

  for (const catDef of BETEZATA_CLINIC_CATALOG) {
    let category = await TestCategory.findOne({ code: catDef.code });
    if (!category) {
      category = await TestCategory.create({
        code: catDef.code,
        nameEn: catDef.nameEn,
        nameAm: catDef.nameAm || '',
        departmentType: catDef.departmentType,
        description: catDef.description || '',
        sortOrder: catDef.sortOrder,
        accentColor: catDef.accentColor || 'teal',
        isActive: true,
      });
      summary.createdCategories += 1;
    } else {
      let dirty = false;
      const updates = {
        nameEn: catDef.nameEn,
        nameAm: catDef.nameAm || category.nameAm || '',
        departmentType: catDef.departmentType,
        description: catDef.description || '',
        sortOrder: catDef.sortOrder,
        accentColor: catDef.accentColor || 'teal',
        isActive: true,
      };
      for (const [k, v] of Object.entries(updates)) {
        if (category[k] !== v) {
          category[k] = v;
          dirty = true;
        }
      }
      if (dirty) {
        await category.save();
        summary.updatedCategories += 1;
      }
    }

    const topLevelTests = catDef.tests.filter((t) => !t.parentPackageCode);
    const componentTests = catDef.tests.filter((t) => Boolean(t.parentPackageCode));

    for (const testDef of topLevelTests) {
      await upsertCatalogTest(category, testDef, codeToId, summary);
    }
    for (const testDef of componentTests) {
      await upsertCatalogTest(category, testDef, codeToId, summary);
    }
  }

  for (const legacyCatCode of LEGACY_DEACTIVATE_CATEGORY_CODES) {
    const res = await TestCategory.updateMany(
      { code: legacyCatCode, isActive: true },
      { $set: { isActive: false } }
    );
    summary.deactivatedLegacyCategories += res.modifiedCount || 0;
  }

  for (const legacyTestCode of LEGACY_DEACTIVATE_TEST_CODES) {
    const res = await LaboratoryTestType.updateMany(
      { code: legacyTestCode, isActive: true },
      { $set: { isActive: false } }
    );
    summary.deactivatedLegacyTests += res.modifiedCount || 0;
  }

  // Strictly deactivate any active category or test type NOT in BETEZATA_CLINIC_CATALOG (preserve historical reports)
  const allowedCategoryCodes = BETEZATA_CLINIC_CATALOG.map((c) => c.code);
  const allowedTestCodes = BETEZATA_CLINIC_CATALOG.flatMap((c) => c.tests.map((t) => t.code));
  const extraCatRes = await TestCategory.updateMany(
    { code: { $nin: allowedCategoryCodes }, isActive: true },
    { $set: { isActive: false } }
  );
  const extraTestRes = await LaboratoryTestType.updateMany(
    { code: { $nin: allowedTestCodes }, isActive: true },
    { $set: { isActive: false } }
  );
  summary.deactivatedLegacyCategories += extraCatRes.modifiedCount || 0;
  summary.deactivatedLegacyTests += extraTestRes.modifiedCount || 0;

  return summary;
};

export const seedDefaultLabCatalog = async () => {
  const existingCategories = await TestCategory.countDocuments();
  if (existingCategories > 0) {
    return [];
  }

  await syncBetezataLabCatalog();
  return BETEZATA_CLINIC_CATALOG.flatMap((cat) => cat.tests.map((t) => t.code));
};
