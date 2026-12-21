import MedicineCategory from '../models/MedicineCategory.js';

export const DEFAULT_PHARMACY_CATEGORIES = [
  {
    code: 'ABX',
    nameEn: 'Antibiotics',
    nameAm: 'አንቲባዮቲኮች',
    description: 'Anti-infective and antibacterial medications',
  },
  {
    code: 'ANALG',
    nameEn: 'Analgesics and Pain Relief',
    nameAm: 'የህመም እና ትኩሳት ማስታገሻዎች',
    description: 'Pain relief and antipyretic medications',
  },
  {
    code: 'ANTIMAL',
    nameEn: 'Antimalarial Medicines',
    nameAm: 'የወባ መድሃኒቶች',
    description: 'Antimalarial treatments and prophylaxis',
  },
  {
    code: 'ANTIHTN',
    nameEn: 'Antihypertensive Medicines',
    nameAm: 'የደም ግፊት መድሃኒቶች',
    description: 'Blood pressure lowering agents and diuretics',
  },
  {
    code: 'ANTIDIAB',
    nameEn: 'Antidiabetic Medicines',
    nameAm: 'የስኳር መድሃኒቶች',
    description: 'Oral hypoglycemics and insulin preparations',
  },
  {
    code: 'GI',
    nameEn: 'Gastrointestinal',
    nameAm: 'የጨጓራና አንጀት መድሃኒቶች',
    description: 'PPIs, antacids, antiemetics, and ORS',
  },
  {
    code: 'IVFLUID',
    nameEn: 'IV Fluids & Consumables',
    nameAm: 'IV ፈሳሾች እና አቅርቦቶች',
    description: 'Infusions, electrolytes, and clinic consumables',
  },
  {
    code: 'RESP',
    nameEn: 'Respiratory Medicines',
    nameAm: 'የመተንፈሻ አካላት መድሃኒቶች',
    description: 'Bronchodilators, inhalers, and cough preparations',
  },
  {
    code: 'ALLERGY',
    nameEn: 'Antihistamines and Allergy Medicines',
    nameAm: 'የአለርጂ መድሃኒቶች',
    description: 'Antihistamines and anti-allergy formulations',
  },
  {
    code: 'VIT',
    nameEn: 'Vitamins and Supplements',
    nameAm: 'ቫይታሚኖች እና ማሟያዎች',
    description: 'Vitamins, minerals, iron, and nutritional supplements',
  },
  {
    code: 'DERM',
    nameEn: 'Dermatological Medicines',
    nameAm: 'የቆዳ መድሃኒቶች',
    description: 'Topical creams, ointments, antifungals, and antiseptics',
  },
  {
    code: 'ENT_EYE',
    nameEn: 'Eye and Ear Medicines',
    nameAm: 'የአይን እና የጆሮ መድሃኒቶች',
    description: 'Ophthalmic and otic drops and ointments',
  },
  {
    code: 'CARDIO',
    nameEn: 'Cardiovascular Medicines',
    nameAm: 'የልብ እና የደም ዝውውር መድሃኒቶች',
    description: 'Cardiac glycosides, statins, and antiplatelets',
  },
  {
    code: 'EMERG',
    nameEn: 'Emergency Medicines',
    nameAm: 'የድንገተኛ ጊዜ መድሃኒቶች',
    description: 'Critical care, resuscitation, and emergency injectables',
  },
  {
    code: 'OTHER_MED',
    nameEn: 'Other Medicines',
    nameAm: 'ሌሎች መድሃኒቶች',
    description: 'Miscellaneous clinic pharmacy items and consumables',
  },
];

export const seedDefaultStoreCategories = async () => {
  for (const cat of DEFAULT_PHARMACY_CATEGORIES) {
    const existing = await MedicineCategory.findOne({
      $or: [{ code: cat.code }, { nameEn: cat.nameEn }],
    })
      .select('_id')
      .lean();
    if (!existing) {
      await MedicineCategory.create({
        code: cat.code,
        nameEn: cat.nameEn,
        nameAm: cat.nameAm,
        description: cat.description,
        isActive: true,
      }).catch(() => {});
    }
  }
};
