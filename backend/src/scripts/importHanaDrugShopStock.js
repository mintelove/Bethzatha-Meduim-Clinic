/**
 * Idempotent migration script: Import all stock categories, products, and batches
 * directly from Hana Drug Shop into Bethzatha Medium Clinic.
 *
 * Usage:
 *   node src/scripts/importHanaDrugShopStock.js --dry-run
 *   node src/scripts/importHanaDrugShopStock.js
 *   node src/scripts/importHanaDrugShopStock.js --source-env "C:\path\to\Hana Drug shop\backend\.env"
 *
 * Safety guarantees:
 * - Reads both MongoDB connection strings dynamically from .env files (never hardcoded or logged).
 * - Preserves all existing Bethzatha clinic categories, medicines, and batches untouched.
 * - Uses deterministic source mapping (sourceSystem + sourceId) so re-running never duplicates records.
 * - Preserves exact purchase prices (including 0), selling prices, quantities, categories, and currency.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BETH_BACKEND_ROOT = path.resolve(__dirname, '..', '..');
const DEFAULT_HANA_ENV = 'C:\\Users\\MaM\\Videos\\Hana Drug shop\\backend\\.env';
const SOURCE_SYSTEM = 'HANA_DRUG_SHOP';

const NON_RX_CATEGORIES = new Set([
  'Infants',
  'Nursery items',
  'Cosmetics',
  'Baby gear',
  'Toys',
  'First Aid & Medical Supplies',
]);

const mapDosageForm = (raw) => {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'tablets' || v === 'tablet') return 'TABLET';
  if (v === 'capsules' || v === 'capsule') return 'CAPSULE';
  if (v === 'syrups' || v === 'syrup' || v === 'suspensions' || v === 'suspension' || v === 'solutions' || v === 'solution') return 'SYRUP';
  if (v === 'injections' || v === 'injection') return 'INJECTION';
  if (v === 'creams' || v === 'cream' || v === 'ointments' || v === 'ointment') return 'CREAM';
  if (v === 'drops' || v === 'drop') return 'DROPS';
  if (v === 'inhalers' || v === 'inhaler') return 'INHALER';
  return 'OTHER';
};

const mapUnit = (raw) => {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'tab' || v === 'tablet' || v === 'tablets') return 'TAB';
  if (v === 'cap' || v === 'capsule' || v === 'capsules') return 'CAP';
  if (v === 'bottle' || v === 'bottles') return 'BOTTLE';
  if (v === 'vial' || v === 'vials') return 'VIAL';
  if (v === 'tube' || v === 'tubes') return 'TUBE';
  if (v === 'box' || v === 'boxes') return 'BOX';
  if (v === 'pack' || v === 'packs') return 'PACK';
  return 'UNIT';
};

const makeCategoryCode = (name, usedCodes) => {
  const baseRaw = String(name || 'CAT')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 22) || 'CAT';

  const candidates = [
    `H_${baseRaw}`.slice(0, 30),
    ...Array.from({ length: 50 }, (_, i) => `H_${baseRaw.slice(0, 24)}_${i + 2}`.slice(0, 30)),
  ];
  for (const code of candidates) {
    if (!usedCodes.has(code)) {
      usedCodes.add(code);
      return code;
    }
  }
  throw new Error(`Could not generate unique category code for "${name}"`);
};

const makeSkuFromSourceId = (sourceId) => `HANA-${String(sourceId).slice(-8).toUpperCase()}`;

const parseArgs = (argv) => {
  const args = { dryRun: false, sourceEnv: DEFAULT_HANA_ENV };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--dry-run') args.dryRun = true;
    else if (token === '--source-env' && argv[i + 1]) {
      args.sourceEnv = argv[i + 1];
      i += 1;
    }
  }
  return args;
};

const run = async () => {
  const { dryRun, sourceEnv } = parseArgs(process.argv.slice(2));
  const targetEnvPath = path.join(BETH_BACKEND_ROOT, '.env');

  if (!fs.existsSync(sourceEnv)) {
    throw new Error(`Source .env not found at: ${sourceEnv}`);
  }
  if (!fs.existsSync(targetEnvPath)) {
    throw new Error(`Target .env not found at: ${targetEnvPath}`);
  }

  const hanaEnv = dotenv.parse(fs.readFileSync(sourceEnv, 'utf8'));
  const bethEnv = dotenv.parse(fs.readFileSync(targetEnvPath, 'utf8'));

  const hanaUri = hanaEnv.MONGO_URI || hanaEnv.MONGODB_URI;
  const bethUri = bethEnv.MONGODB_URI || bethEnv.MONGO_URI;
  const bethDbName = bethEnv.DB_NAME || 'betezata_clinic';

  if (!hanaUri) throw new Error('MONGO_URI missing in Hana Drug Shop .env');
  if (!bethUri) throw new Error('MONGODB_URI missing in Bethzatha .env');

  console.log(`[importHanaStock] Mode: ${dryRun ? 'DRY RUN (read-only)' : 'LIVE IMPORT'}`);
  console.log(`[importHanaStock] Target DB: ${bethDbName}`);

  const hanaConn = await mongoose.createConnection(hanaUri, { serverSelectionTimeoutMS: 15000 }).asPromise();
  const bethConn = await mongoose.createConnection(bethUri, {
    dbName: bethDbName,
    serverSelectionTimeoutMS: 15000,
  }).asPromise();

  try {
    // Load Bethzatha models bound to this connection
    const { default: MedicineCategoryModel } = await import('../models/MedicineCategory.js');
    const { default: MedicineModel } = await import('../models/Medicine.js');
    const { default: InventoryBatchModel } = await import('../models/InventoryBatch.js');
    const { default: StockTransactionModel } = await import('../models/StockTransaction.js');

    const MedicineCategory = bethConn.model('MedicineCategory', MedicineCategoryModel.schema);
    const Medicine = bethConn.model('Medicine', MedicineModel.schema);
    const InventoryBatch = bethConn.model('InventoryBatch', InventoryBatchModel.schema);
    const StockTransaction = bethConn.model('StockTransaction', StockTransactionModel.schema);

    if (!dryRun) {
      await Promise.all([
        MedicineCategory.syncIndexes().catch(() => {}),
        Medicine.syncIndexes().catch(() => {}),
        InventoryBatch.syncIndexes().catch(() => {}),
      ]);
    }

    // 1. Read all Hana source records
    const [hanaCategories, hanaProducts, hanaBatches] = await Promise.all([
      hanaConn.collection('categories').find({}).sort({ name: 1 }).toArray(),
      hanaConn.collection('products').find({}).sort({ category: 1, name: 1, _id: 1 }).toArray(),
      hanaConn.collection('drugbatches').find({}).sort({ product_id: 1, expiryDate: 1, _id: 1 }).toArray(),
    ]);

    // Ensure any product category missing from categories collection is still included
    const catByName = new Map();
    for (const c of hanaCategories) {
      const name = String(c.name || '').trim();
      if (name) catByName.set(name, c);
    }
    for (const p of hanaProducts) {
      const name = String(p.category || '').trim();
      if (name && !catByName.has(name)) {
        catByName.set(name, { name, description: '' });
      }
    }

    // Find responsible actor in Bethzatha (Admin or Developer) for StockTransaction audit log
    const actor = await bethConn.collection('users').findOne(
      { role: { $in: ['ADMIN', 'DEVELOPER'] } },
      { sort: { role: 1, createdAt: 1 }, projection: { _id: 1, username: 1, role: 1 } }
    );
    if (!actor && !dryRun) {
      throw new Error('No ADMIN or DEVELOPER user found in Bethzatha for StockTransaction responsibleUserId');
    }

    // Pre-existing Bethzatha counts
    const [preCatCount, preMedCount, preBatchCount, existingCats] = await Promise.all([
      MedicineCategory.countDocuments(),
      Medicine.countDocuments({ sourceSystem: { $ne: SOURCE_SYSTEM } }),
      InventoryBatch.countDocuments({ sourceSystem: { $ne: SOURCE_SYSTEM } }),
      MedicineCategory.find({}).lean(),
    ]);

    const usedCodes = new Set(existingCats.map((c) => String(c.code || '').toUpperCase()));
    const existingCatByName = new Map(existingCats.map((c) => [String(c.nameEn || '').trim(), c]));

    const stats = {
      sourceCategories: catByName.size,
      sourceProducts: hanaProducts.length,
      sourceBatches: hanaBatches.length,
      categoriesCreated: 0,
      categoriesReused: 0,
      medicinesCreated: 0,
      medicinesUpdated: 0,
      batchesCreated: 0,
      batchesUpdated: 0,
      transactionsCreated: 0,
      preExistingBethMedicines: preMedCount,
      preExistingBethBatches: preBatchCount,
      preExistingBethCategories: preCatCount,
    };

    // 2. Import / map categories (preserving exact original names)
    const categoryIdByName = new Map();
    for (const [name, srcCat] of catByName.entries()) {
      const existing = existingCatByName.get(name);
      if (existing) {
        categoryIdByName.set(name, existing._id);
        stats.categoriesReused += 1;
        continue;
      }

      if (dryRun) {
        const code = makeCategoryCode(name, usedCodes);
        categoryIdByName.set(name, new mongoose.Types.ObjectId());
        stats.categoriesCreated += 1;
        console.log(`  [DRY RUN] Would create category: "${name}" (code=${code})`);
      } else {
        const code = makeCategoryCode(name, usedCodes);
        const created = await MedicineCategory.create({
          code,
          nameEn: name,
          nameAm: '',
          description: String(srcCat.description || '').trim().slice(0, 300),
          isActive: true,
        });
        categoryIdByName.set(name, created._id);
        existingCatByName.set(name, created);
        stats.categoriesCreated += 1;
      }
    }

    // 3. Import / upsert medicines (keyed uniquely by sourceSystem + sourceId)
    const medIdBySourceId = new Map();
    for (const p of hanaProducts) {
      const sourceId = String(p._id);
      const sku = makeSkuFromSourceId(sourceId);
      const categoryName = String(p.category || '').trim() || 'others';
      const categoryId = categoryIdByName.get(categoryName) || null;

      const doc = {
        sku,
        medicineName: String(p.name || '').trim(),
        genericName: String(p.genericName || p.name || '').trim(),
        genericNameAm: '',
        brandName: String(p.brandName || '').trim(),
        manufacturer: '',
        category: categoryName,
        categoryId,
        dosageForm: mapDosageForm(p.dosageForm),
        strength: String(p.strength || '').trim(),
        unit: mapUnit(p.unit),
        sellingPrice: Number(p.minSellingPrice ?? 0),
        purchasePrice: Number(p.purchasedPrice ?? 0),
        currency: String(p.currency || 'ETB').toUpperCase(),
        reorderLevel: Number(p.lowStockThreshold ?? 0),
        description: String(p.description || '').trim().slice(0, 400),
        requiresPrescription: !NON_RX_CATEGORIES.has(categoryName),
        isActive: true,
        sourceSystem: SOURCE_SYSTEM,
        sourceId,
        sourceUnit: String(p.unit || '').trim(),
        sourceDosageForm: String(p.dosageForm || '').trim(),
        sourceMeta: {
          initialStock: Number(p.initialStock ?? 0),
          initialExpiryDate: p.initialExpiryDate ? new Date(p.initialExpiryDate) : null,
          isSample: Boolean(p.isSample),
          sourceQuantity: Number(p.quantity ?? 0),
        },
      };

      if (dryRun) {
        medIdBySourceId.set(sourceId, new mongoose.Types.ObjectId());
        stats.medicinesCreated += 1;
      } else {
        const existingMed = await Medicine.findOne({ sourceSystem: SOURCE_SYSTEM, sourceId });
        if (existingMed) {
          await Medicine.updateOne({ _id: existingMed._id }, { $set: doc });
          medIdBySourceId.set(sourceId, existingMed._id);
          stats.medicinesUpdated += 1;
        } else {
          // Guard against accidental SKU collision with any non-Hana medicine
          let finalSku = doc.sku;
          const skuCollision = await Medicine.findOne({ sku: finalSku }).lean();
          if (skuCollision) {
            finalSku = `HANA-${sourceId.toUpperCase()}`;
          }
          const created = await Medicine.create({ ...doc, sku: finalSku });
          medIdBySourceId.set(sourceId, created._id);
          stats.medicinesCreated += 1;
        }
      }
    }

    // 4. Import / upsert batches (keyed uniquely by sourceSystem + sourceId)
    const now = new Date();
    const productBySourceId = new Map(hanaProducts.map((p) => [String(p._id), p]));
    let txSeq = 0;

    for (const b of hanaBatches) {
      const sourceId = String(b._id);
      const productSourceId = String(b.product_id);
      const medicineId = medIdBySourceId.get(productSourceId);
      const srcProd = productBySourceId.get(productSourceId);

      if (!medicineId || !srcProd) {
        console.warn(`[importHanaStock] Skipping orphan batch ${sourceId} (missing product ${productSourceId})`);
        continue;
      }

      const remainingQty = Number(b.remainingQuantity ?? 0);
      const initialQty = Math.max(Number(b.initialQuantity ?? remainingQty), remainingQty, 1);
      const expiryDate = b.expiryDate ? new Date(b.expiryDate) : null;
      const status =
        remainingQty === 0
          ? 'DEPLETED'
          : expiryDate && expiryDate < now
            ? 'EXPIRED'
            : 'ACTIVE';

      let batchNumber = String(b.batchNumber || '').trim() || `HANA-${sourceId.slice(-6).toUpperCase()}`;

      const batchDoc = {
        medicineId,
        batchNumber,
        manufactureDate: b.manufacturingDate ? new Date(b.manufacturingDate) : null,
        expiryDate,
        initialQuantity: initialQty,
        remainingQuantity: remainingQty,
        unitCost: Number(b.purchasePrice ?? 0),
        sellingPrice: Number(b.sellingPrice ?? srcProd.minSellingPrice ?? 0),
        isVerified: true,
        verifiedBy: actor ? actor._id : null,
        verifiedAt: now,
        receivedAt: b.createdAt ? new Date(b.createdAt) : now,
        branch: 'Main Clinic',
        status,
        sourceSystem: SOURCE_SYSTEM,
        sourceId,
        sourceSupplier: String(b.supplier || '').trim(),
        notes: String(b.notes || '').trim().slice(0, 500),
      };

      if (dryRun) {
        stats.batchesCreated += 1;
      } else {
        const existingBatch = await InventoryBatch.findOne({ sourceSystem: SOURCE_SYSTEM, sourceId });
        if (existingBatch) {
          await InventoryBatch.updateOne({ _id: existingBatch._id }, { $set: batchDoc });
          stats.batchesUpdated += 1;
        } else {
          // Avoid unique (medicineId, batchNumber) collision if two Hana batches share a batchNumber on the same product
          const dupBatchNum = await InventoryBatch.findOne({ medicineId, batchNumber }).lean();
          if (dupBatchNum) {
            batchDoc.batchNumber = `${batchNumber}-${sourceId.slice(-4).toUpperCase()}`;
          }
          const createdBatch = await InventoryBatch.create(batchDoc);
          stats.batchesCreated += 1;

          if (remainingQty > 0 && actor) {
            txSeq += 1;
            const txNum = `IMP-HANA-${sourceId.slice(-8).toUpperCase()}-${String(txSeq).padStart(3, '0')}`;
            const txExists = await StockTransaction.findOne({ transactionNumber: txNum }).lean();
            if (!txExists) {
              await StockTransaction.create({
                transactionNumber: txNum,
                medicineId,
                batchId: createdBatch._id,
                transactionType: 'PURCHASE',
                previousQuantity: 0,
                quantityChange: remainingQty,
                newQuantity: remainingQty,
                unitCostSnapshot: batchDoc.unitCost,
                costDataStatus: 'RECORDED',
                sellingPriceSnapshot: batchDoc.sellingPrice,
                batchNumberSnapshot: batchDoc.batchNumber,
                branch: 'Main Clinic',
                referenceType: 'ManualAdjustment',
                referenceId: sourceId,
                referenceNumber: batchDoc.batchNumber,
                responsibleUserId: actor._id,
                reason: 'Imported from Hana Drug Shop',
                occurredAt: batchDoc.receivedAt,
              });
              stats.transactionsCreated += 1;
            }
          }
        }
      }
    }

    console.log('\n[importHanaStock] Summary:', JSON.stringify(stats, null, 2));

    // 5. Post-import reconciliation verification (real runs)
    if (!dryRun) {
      const importedMeds = await Medicine.find({ sourceSystem: SOURCE_SYSTEM }).lean();
      const importedBatches = await InventoryBatch.find({ sourceSystem: SOURCE_SYSTEM }).lean();
      const nonHanaMeds = await Medicine.countDocuments({ sourceSystem: { $ne: SOURCE_SYSTEM } });
      const nonHanaBatches = await InventoryBatch.countDocuments({ sourceSystem: { $ne: SOURCE_SYSTEM } });
      const allBethCats = await MedicineCategory.find({}).lean();
      const bethCatNames = new Set(allBethCats.map((c) => c.nameEn));

      const importedMedBySource = new Map(importedMeds.map((m) => [m.sourceId, m]));
      const importedBatchBySource = new Map(importedBatches.map((b) => [b.sourceId, b]));

      const missingCategories = [...catByName.keys()].filter((name) => !bethCatNames.has(name));
      const mismatches = [];

      let srcTotalQty = 0;
      let dstTotalQty = 0;
      const dstQtyByMed = new Map();
      for (const b of importedBatches) {
        const key = String(b.medicineId);
        dstQtyByMed.set(key, (dstQtyByMed.get(key) || 0) + Number(b.remainingQuantity || 0));
        dstTotalQty += Number(b.remainingQuantity || 0);
      }

      for (const p of hanaProducts) {
        srcTotalQty += Number(p.quantity || 0);
        const m = importedMedBySource.get(String(p._id));
        if (!m) {
          mismatches.push({ type: 'MISSING_PRODUCT', id: String(p._id), name: p.name });
          continue;
        }
        if (m.medicineName !== String(p.name || '').trim()) mismatches.push({ type: 'NAME', id: String(p._id), src: p.name, dst: m.medicineName });
        if (m.category !== String(p.category || '').trim()) mismatches.push({ type: 'CATEGORY', id: String(p._id), src: p.category, dst: m.category });
        if (Number(m.purchasePrice) !== Number(p.purchasedPrice ?? 0)) mismatches.push({ type: 'PURCHASE_PRICE', id: String(p._id), src: p.purchasedPrice, dst: m.purchasePrice });
        if (Number(m.sellingPrice) !== Number(p.minSellingPrice ?? 0)) mismatches.push({ type: 'SELLING_PRICE', id: String(p._id), src: p.minSellingPrice, dst: m.sellingPrice });
        if ((m.currency || 'ETB') !== (p.currency || 'ETB')) mismatches.push({ type: 'CURRENCY', id: String(p._id), src: p.currency, dst: m.currency });
        const medBatchQty = dstQtyByMed.get(String(m._id)) || 0;
        if (medBatchQty !== Number(p.quantity || 0)) mismatches.push({ type: 'QUANTITY', id: String(p._id), name: p.name, src: p.quantity, dst: medBatchQty });
      }

      for (const b of hanaBatches) {
        const db = importedBatchBySource.get(String(b._id));
        if (!db) {
          mismatches.push({ type: 'MISSING_BATCH', id: String(b._id) });
          continue;
        }
        if (Number(db.remainingQuantity) !== Number(b.remainingQuantity || 0)) mismatches.push({ type: 'BATCH_QTY', id: String(b._id) });
        if (Number(db.unitCost) !== Number(b.purchasePrice ?? 0)) mismatches.push({ type: 'BATCH_COST', id: String(b._id) });
        if (Number(db.sellingPrice) !== Number(b.sellingPrice ?? 0)) mismatches.push({ type: 'BATCH_SELL', id: String(b._id) });
      }

      const verification = {
        hanaCategories: catByName.size,
        bethCategoriesTotal: allBethCats.length,
        missingCategories,
        hanaProducts: hanaProducts.length,
        importedMedicines: importedMeds.length,
        preservedClinicMedicines: nonHanaMeds,
        bethMedicinesTotal: importedMeds.length + nonHanaMeds,
        hanaBatches: hanaBatches.length,
        importedBatches: importedBatches.length,
        preservedClinicBatches: nonHanaBatches,
        sourceTotalQuantity: srcTotalQty,
        importedTotalQuantity: dstTotalQty,
        mismatchCount: mismatches.length,
        sampleMismatches: mismatches.slice(0, 10),
      };

      console.log('\n[importHanaStock] Verification:', JSON.stringify(verification, null, 2));

      if (missingCategories.length > 0 || mismatches.length > 0) {
        process.exitCode = 1;
      }
    }
  } finally {
    await hanaConn.close();
    await bethConn.close();
  }
};

run().catch((err) => {
  console.error('[importHanaStock] ERROR:', err.message);
  process.exit(1);
});
