import mongoose from 'mongoose';
import MedicineCategory from '../models/MedicineCategory.js';
import Medicine from '../models/Medicine.js';
import InventoryBatch from '../models/InventoryBatch.js';
import StockTransaction from '../models/StockTransaction.js';
import User from '../models/User.js';
import { getNextSequence } from '../models/Counter.js';
import { seedDefaultStoreCategories } from './storeCatalogSeed.js';

export const INITIAL_MEDICINE_CATALOG = [
  // 1. Analgesics (ANALG)
  { categoryCode: 'ANALG', genericName: 'Paracetamol', strength: '500 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Analgesic and antipyretic tablet (500 mg)' },
  { categoryCode: 'ANALG', genericName: 'Ibuprofen', strength: '400 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'NSAID analgesic and anti-inflammatory tablet (400 mg)' },
  { categoryCode: 'ANALG', genericName: 'Diclofenac', strength: '50 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'NSAID pain relief tablet (50 mg)' },

  // 2. Antibiotics (ABX)
  { categoryCode: 'ABX', genericName: 'Amoxicillin', strength: '500 mg', dosageForm: 'CAPSULE', unit: 'CAP', description: 'Penicillin-class broad-spectrum antibiotic capsule (500 mg)' },
  { categoryCode: 'ABX', genericName: 'Azithromycin', strength: '500 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Macrolide antibiotic tablet (500 mg)' },
  { categoryCode: 'ABX', genericName: 'Cephalexin', strength: '500 mg', dosageForm: 'CAPSULE', unit: 'CAP', description: 'First-generation cephalosporin capsule (500 mg)' },

  // 3. Antidiabetic Medicines (ANTIDIAB)
  { categoryCode: 'ANTIDIAB', genericName: 'Metformin', strength: '500 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Biguanide oral hypoglycemic tablet (500 mg)' },
  { categoryCode: 'ANTIDIAB', genericName: 'Gliclazide', strength: '80 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Sulfonylurea oral antidiabetic tablet (80 mg)' },
  { categoryCode: 'ANTIDIAB', genericName: 'Glibenclamide', strength: '5 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Sulfonylurea blood glucose lowering tablet (5 mg)' },

  // 4. Antihistamines and Allergy Medicines (ALLERGY)
  { categoryCode: 'ALLERGY', genericName: 'Cetirizine', strength: '10 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Second-generation non-drowsy antihistamine tablet (10 mg)' },
  { categoryCode: 'ALLERGY', genericName: 'Loratadine', strength: '10 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Antihistamine for allergic rhinitis and urticaria (10 mg)' },
  { categoryCode: 'ALLERGY', genericName: 'Chlorpheniramine', strength: '4 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'First-generation antihistamine allergy tablet (4 mg)' },

  // 5. Antihypertensive Medicines (ANTIHTN)
  { categoryCode: 'ANTIHTN', genericName: 'Amlodipine', strength: '5 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Calcium channel blocker antihypertensive tablet (5 mg)' },
  { categoryCode: 'ANTIHTN', genericName: 'Enalapril', strength: '5 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'ACE inhibitor antihypertensive tablet (5 mg)' },
  { categoryCode: 'ANTIHTN', genericName: 'Losartan', strength: '50 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Angiotensin II receptor blocker tablet (50 mg)' },

  // 6. Antimalarial Medicines (ANTIMAL)
  { categoryCode: 'ANTIMAL', genericName: 'Artemether/Lumefantrine', strength: '20/120 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'ACT first-line antimalarial combination tablet' },
  { categoryCode: 'ANTIMAL', genericName: 'Chloroquine', strength: '250 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Antimalarial tablet (250 mg)' },
  { categoryCode: 'ANTIMAL', genericName: 'Quinine', strength: '300 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Antimalarial alkaloid tablet (300 mg)' },

  // 7. Cardiovascular Medicines (CARDIO)
  { categoryCode: 'CARDIO', genericName: 'Aspirin', strength: '75 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Low-dose antiplatelet cardiovascular tablet (75 mg)' },
  { categoryCode: 'CARDIO', genericName: 'Atorvastatin', strength: '20 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'HMG-CoA reductase lipid-lowering tablet (20 mg)' },
  { categoryCode: 'CARDIO', genericName: 'Furosemide', strength: '40 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Loop diuretic tablet (40 mg)' },

  // 8. Dermatological Medicines (DERM)
  { categoryCode: 'DERM', genericName: 'Clotrimazole Cream', strength: '1%', dosageForm: 'CREAM', unit: 'TUBE', description: 'Topical antifungal dermatological cream (1%)' },
  { categoryCode: 'DERM', genericName: 'Hydrocortisone Cream', strength: '1%', dosageForm: 'CREAM', unit: 'TUBE', description: 'Topical mild corticosteroid cream (1%)' },
  { categoryCode: 'DERM', genericName: 'Mupirocin Ointment', strength: '2%', dosageForm: 'CREAM', unit: 'TUBE', description: 'Topical antibacterial skin ointment (2%)' },

  // 9. Emergency Medicines (EMERG)
  { categoryCode: 'EMERG', genericName: 'Adrenaline Injection', strength: '1 mg/mL', dosageForm: 'INJECTION', unit: 'VIAL', description: 'Emergency sympathomimetic ampoule for anaphylaxis/resuscitation' },
  { categoryCode: 'EMERG', genericName: 'Atropine Injection', strength: '0.6 mg/mL', dosageForm: 'INJECTION', unit: 'VIAL', description: 'Emergency anticholinergic injection' },
  { categoryCode: 'EMERG', genericName: 'Dexamethasone Injection', strength: '4 mg/mL', dosageForm: 'INJECTION', unit: 'VIAL', description: 'Emergency systemic corticosteroid injectable' },

  // 10. Eye and Ear Medicines (ENT_EYE)
  { categoryCode: 'ENT_EYE', genericName: 'Chloramphenicol Eye Drops', strength: '0.5%', dosageForm: 'DROPS', unit: 'BOTTLE', description: 'Antibiotic ophthalmic solution (0.5%)' },
  { categoryCode: 'ENT_EYE', genericName: 'Ciprofloxacin Eye Drops', strength: '0.3%', dosageForm: 'DROPS', unit: 'BOTTLE', description: 'Fluoroquinolone ophthalmic antibiotic drops (0.3%)' },
  { categoryCode: 'ENT_EYE', genericName: 'Ofloxacin Ear Drops', strength: '0.3%', dosageForm: 'DROPS', unit: 'BOTTLE', description: 'Otic antibacterial solution (0.3%)' },

  // 11. Gastrointestinal (GI)
  { categoryCode: 'GI', genericName: 'Omeprazole', strength: '20 mg', dosageForm: 'CAPSULE', unit: 'CAP', description: 'Proton pump inhibitor gastric acid reducer (20 mg)' },
  { categoryCode: 'GI', genericName: 'ORS Sachets', strength: '20.5 g', dosageForm: 'OTHER', unit: 'PACK', description: 'Oral rehydration salts sachet' },
  { categoryCode: 'GI', genericName: 'Metronidazole', strength: '400 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Antiprotozoal and anaerobic antibacterial tablet (400 mg)' },

  // 12. IV Fluids & Consumables (IVFLUID)
  { categoryCode: 'IVFLUID', genericName: 'Normal Saline', strength: '0.9%', dosageForm: 'INJECTION', unit: 'BOTTLE', description: 'Isotonic sodium chloride 0.9% intravenous infusion' },
  { categoryCode: 'IVFLUID', genericName: "Ringer's Lactate", strength: '500 mL', dosageForm: 'INJECTION', unit: 'BOTTLE', description: 'Compound sodium lactate intravenous infusion' },
  { categoryCode: 'IVFLUID', genericName: 'Dextrose', strength: '5%', dosageForm: 'INJECTION', unit: 'BOTTLE', description: 'Dextrose 5% in water intravenous infusion' },

  // 13. Other Medicines (OTHER_MED)
  { categoryCode: 'OTHER_MED', genericName: 'Ferrous Sulfate', strength: '200 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Oral iron supplement tablet (200 mg)' },
  { categoryCode: 'OTHER_MED', genericName: 'Folic Acid', strength: '5 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Folate supplement tablet (5 mg)' },
  { categoryCode: 'OTHER_MED', genericName: 'Zinc Sulfate', strength: '20 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Dispersible zinc supplement tablet (20 mg)' },

  // 14. Respiratory (RESP)
  { categoryCode: 'RESP', genericName: 'Salbutamol Inhaler', strength: '100 mcg', dosageForm: 'INHALER', unit: 'UNIT', description: 'Short-acting beta-2 agonist bronchodilator MDI inhaler' },
  { categoryCode: 'RESP', genericName: 'Budesonide Inhaler', strength: '200 mcg', dosageForm: 'INHALER', unit: 'UNIT', description: 'Inhaled corticosteroid maintenance inhaler' },
  { categoryCode: 'RESP', genericName: 'Ambroxol Syrup', strength: '30 mg/5 mL', dosageForm: 'SYRUP', unit: 'BOTTLE', description: 'Mucolytic expectorant oral syrup' },

  // 15. Vitamins and Supplements (VIT)
  { categoryCode: 'VIT', genericName: 'Vitamin C', strength: '500 mg', dosageForm: 'TABLET', unit: 'TAB', description: 'Ascorbic acid supplement tablet (500 mg)' },
  { categoryCode: 'VIT', genericName: 'Vitamin B Complex', strength: 'Standard', dosageForm: 'TABLET', unit: 'TAB', description: 'B-vitamin complex supplement tablet' },
  { categoryCode: 'VIT', genericName: 'Vitamin D3', strength: '1000 IU', dosageForm: 'CAPSULE', unit: 'CAP', description: 'Cholecalciferol supplement capsule (1000 IU)' },
];

const normalizeKey = (name, strength, dosageForm) =>
  `${String(name || '').trim().toLowerCase()}||${String(strength || '').trim().toLowerCase()}||${String(dosageForm || 'TABLET').trim().toUpperCase()}`;

export const seedInitialPharmacyCatalog = async ({ actorId = null } = {}) => {
  await seedDefaultStoreCategories();

  let responsibleUserId = actorId;
  if (!responsibleUserId) {
    const adminUser =
      (await User.findOne({ role: 'SYSTEM_ADMIN', isActive: true }).select('_id').lean()) ||
      (await User.findOne({}).select('_id').lean());
    responsibleUserId = adminUser?._id || new mongoose.Types.ObjectId();
  }

  const [categories, existingMeds] = await Promise.all([
    MedicineCategory.find({}).lean(),
    Medicine.find({}).lean(),
  ]);

  const catByCode = new Map(categories.map((c) => [c.code.toUpperCase(), c]));
  const existingByKey = new Map(
    existingMeds.map((m) => [normalizeKey(m.genericName, m.strength, m.dosageForm), m])
  );

  let createdMedicines = 0;
  let reusedMedicines = 0;
  let createdInitialBatches = 0;
  const now = new Date();
  const dateBucket = now.toISOString().slice(0, 10);
  const compactDate = dateBucket.replace(/-/g, '');

  for (const spec of INITIAL_MEDICINE_CATALOG) {
    const catDoc = catByCode.get(spec.categoryCode.toUpperCase());
    if (!catDoc) continue;

    const key = normalizeKey(spec.genericName, spec.strength, spec.dosageForm);
    let medDoc = existingByKey.get(key);

    if (!medDoc) {
      const seq = await getNextSequence('medicine:sku');
      const sku = `MED-${String(seq).padStart(4, '0')}`;
      const created = await Medicine.create({
        sku,
        medicineName: spec.genericName,
        genericName: spec.genericName,
        strength: spec.strength,
        dosageForm: spec.dosageForm,
        unit: spec.unit,
        category: catDoc.nameEn,
        categoryId: catDoc._id,
        purchasePrice: 200,
        sellingPrice: 300,
        reorderLevel: 5,
        description: `${spec.description} — Initial unverified sample stock; Admin verification of real batch & expiry required.`,
        isActive: true,
      });
      medDoc = created.toObject();
      existingByKey.set(key, medDoc);
      createdMedicines += 1;
    } else {
      reusedMedicines += 1;
      // Only fill default 200 ETB purchasePrice on untouched unverified sample medicines with zero purchase/dispense history
      if ((medDoc.purchasePrice === 0 || medDoc.purchasePrice == null) && medDoc.sellingPrice === 300) {
        const realTxCount = await StockTransaction.countDocuments({
          medicineId: medDoc._id,
          transactionType: { $ne: 'PURCHASE' },
        });
        const realBatchCount = await InventoryBatch.countDocuments({
          medicineId: medDoc._id,
          isVerified: true,
        });
        if (realTxCount === 0 && realBatchCount === 0) {
          await Medicine.updateOne({ _id: medDoc._id }, { $set: { purchasePrice: 200 } });
          medDoc.purchasePrice = 200;
        }
      }
    }

    const existingBatchCount = await InventoryBatch.countDocuments({ medicineId: medDoc._id });
    if (existingBatchCount === 0) {
      const unverifiedBatchNumber = `UNVERIFIED-INIT-${medDoc.sku}`;
      const [batch] = await InventoryBatch.create([
        {
          medicineId: medDoc._id,
          batchNumber: unverifiedBatchNumber,
          expiryDate: null,
          manufactureDate: null,
          initialQuantity: 10,
          remainingQuantity: 10,
          unitCost: 200,
          sellingPrice: 300,
          receivedAt: now,
          isVerified: false,
          status: 'UNVERIFIED',
        },
      ]);

      const txSeq = await getNextSequence(`stocktx:${dateBucket}`);
      const transactionNumber = `STK-${compactDate}-${String(txSeq).padStart(4, '0')}`;
      await StockTransaction.create({
        transactionNumber,
        medicineId: medDoc._id,
        batchId: batch._id,
        transactionType: 'PURCHASE',
        previousQuantity: 0,
        quantityChange: 10,
        newQuantity: 10,
        unitCostSnapshot: 200,
        sellingPriceSnapshot: 300,
        referenceType: 'ManualAdjustment',
        referenceId: batch._id.toString(),
        referenceNumber: unverifiedBatchNumber,
        responsibleUserId,
        reason: 'Initial catalog setup (Unverified sample stock: Admin must verify actual batch & expiry before dispensing)',
        occurredAt: now,
      });

      createdInitialBatches += 1;
    } else {
      // Safely set default 200 ETB unitCost on untouched unverified initial batches that had unitCost: 0
      const unverifiedInitBatch = await InventoryBatch.findOne({
        medicineId: medDoc._id,
        batchNumber: `UNVERIFIED-INIT-${medDoc.sku}`,
        isVerified: false,
        status: 'UNVERIFIED',
        unitCost: 0,
      });
      if (unverifiedInitBatch) {
        await InventoryBatch.updateOne({ _id: unverifiedInitBatch._id }, { $set: { unitCost: 200 } });
        await StockTransaction.updateOne(
          {
            batchId: unverifiedInitBatch._id,
            referenceNumber: unverifiedInitBatch.batchNumber,
            unitCostSnapshot: 0,
          },
          { $set: { unitCostSnapshot: 200 } }
        );
      }
    }
  }

  return {
    catalogCount: INITIAL_MEDICINE_CATALOG.length,
    createdMedicines,
    reusedMedicines,
    createdInitialBatches,
  };
};
