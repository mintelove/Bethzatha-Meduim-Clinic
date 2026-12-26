import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import argon2 from 'argon2';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { getOrCreateGlobalSettings } from '../src/models/Setting.js';
import User from '../src/models/User.js';
import { ROLES } from '../src/config/constants.js';
import { generateFinancialPdfBuffer } from '../src/services/financialExport.service.js';
import { generateDrugStockProfitPdfBuffer } from '../src/services/drugStockProfitExport.service.js';
import { generatePharmacyProfitPdfBuffer } from '../src/services/pharmacyProfitExport.service.js';
import { generateAdmissionFinancialPdfBuffer } from '../src/services/admissionReportExport.service.js';
import { generateInventoryReportPdfBuffer } from '../src/services/store.service.js';
import { generateTablePdfBuffer } from '../src/services/admin.service.js';
import { A4_PAGE_SPECS } from '../src/utils/a4FinancialPrintSystem.js';

let replSet;
const tokens = {};
const TEST_PWD = 'PrintA4Test123!';

/**
 * Parses PDF page count and MediaBox dimensions directly from PDFKit raw buffer.
 */
const inspectPdfBuffer = (buf) => {
  const raw = Buffer.from(buf);
  const header = raw.subarray(0, 5).toString('ascii');
  const ascii = raw.toString('latin1');
  const pageMatches = ascii.match(/\/Type\s*\/Page\b(?!s)/g) || [];
  const mediaBoxMatches = [...ascii.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([0-9.]+)\s+([0-9.]+)\s*\]/g)];
  const firstBox = mediaBoxMatches[0]
    ? { width: Number(mediaBoxMatches[0][1]), height: Number(mediaBoxMatches[0][2]) }
    : null;
  const hasEmbeddedImage = /\/Subtype\s*\/Image/.test(ascii);
  return {
    header,
    byteLength: raw.length,
    pageCount: pageMatches.length,
    firstBox,
    hasEmbeddedImage,
  };
};

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await connectDatabase(replSet.getUri());
  await getOrCreateGlobalSettings();

  const pwHash = await argon2.hash(TEST_PWD);
  for (const def of [
    { key: 'admin', username: 'a4_admin', displayName: 'A4 Print Admin', role: ROLES.SYSTEM_ADMIN },
    { key: 'rec', username: 'a4_rec', displayName: 'A4 Receptionist', role: ROLES.RECEPTIONIST },
  ]) {
    await User.create({
      username: def.username,
      usernameNormalized: def.username.toLowerCase(),
      displayName: def.displayName,
      role: def.role,
      passwordHash: pwHash,
      isActive: true,
      mustChangePassword: false,
    });
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: def.username, password: TEST_PWD });
    expect(loginRes.status).toBe(200);
    tokens[def.key] = loginRes.body.data.accessToken;
  }
}, 60000);

afterAll(async () => {
  await disconnectDatabase();
  if (replSet) await replSet.stop();
});

describe('Professional A4 Financial & Profit PDF Printing Validation', () => {
  it('1. Validates exact ISO A4 Portrait (595.28x841.89pt) and Landscape (841.89x595.28pt) dimensions and embedded clinic logo', async () => {
    const sampleDrugProfitReport = {
      currency: 'ETB',
      clinicInfo: { clinicNameEn: 'Bethzatha Medium Clinic', address: 'Addis Ababa', phone: '+251110000000', timezone: 'Africa/Addis_Ababa' },
      dateWindow: { preset: 'THIS_MONTH', startDate: '2026-12-01', endDate: '2026-12-25', timezone: 'Africa/Addis_Ababa' },
      filters: { branch: 'Main Clinic', category: 'ALL', status: 'ALL', profitState: 'ALL', drugName: '' },
      summary: {
        totalDrugSalesRevenue: 12345678.9,
        totalDrugPurchaseCost: 8000000.0,
        profitGainFromDrugStock: 4345678.9,
        profitMarginPercent: 35.2,
        totalQuantitySold: 4200,
        completedTransactionsCount: 3,
        completedBatchLinesCount: 4,
        profitableCount: 1,
        zeroProfitCount: 1,
        lossCount: 1,
        totalLossAmount: 250.5,
        missingCostTransactionsCount: 1,
        missingCostSalesRevenue: 1200,
        refundedTransactionsCount: 1,
        cancelledTransactionsCount: 0,
      },
      transactions: [
        {
          transactionId: 'STK-20261225-0001',
          transactionDate: '2026-12-25T09:15:00.000Z',
          drugName: 'Amoxicillin + Clavulanic Acid Extra Long Extended-Release Oral Suspension Formulation 625mg/5ml',
          drugCategory: 'Antibiotic',
          batchNumber: 'AMX-2026-001',
          quantitySold: 5,
          effectiveQuantitySold: 5,
          purchasePricePerUnit: 300,
          sellingPricePerUnit: 400,
          totalPurchaseCost: 1500,
          totalSellingRevenue: 2000,
          profitGain: 500,
          hasCostData: true,
          profitState: 'PROFIT',
          transactionStatus: 'COMPLETED',
          includedInProfitTotals: true,
          isMultiBatchSplit: true,
          allocationSequence: 1,
          allocationBatchCount: 2,
        },
        {
          transactionId: 'STK-20261225-0002',
          transactionDate: '2026-12-25T10:00:00.000Z',
          drugName: 'ORS Oral Rehydration Salts',
          drugCategory: 'Electrolytes',
          batchNumber: 'ORS-001',
          quantitySold: 2,
          effectiveQuantitySold: 2,
          purchasePricePerUnit: 300,
          sellingPricePerUnit: 300,
          totalPurchaseCost: 600,
          totalSellingRevenue: 600,
          profitGain: 0,
          hasCostData: true,
          profitState: 'ZERO_PROFIT',
          transactionStatus: 'COMPLETED',
          includedInProfitTotals: true,
        },
        {
          transactionId: 'STK-20261225-0003',
          transactionDate: '2026-12-25T11:00:00.000Z',
          drugName: 'Clearance Cough Syrup 100ml',
          drugCategory: 'Respiratory',
          batchNumber: 'SYR-LOSS',
          quantitySold: 3,
          effectiveQuantitySold: 3,
          purchasePricePerUnit: 350.5,
          sellingPricePerUnit: 267,
          totalPurchaseCost: 1051.5,
          totalSellingRevenue: 801,
          profitGain: -250.5,
          hasCostData: true,
          profitState: 'LOSS',
          transactionStatus: 'COMPLETED',
          includedInProfitTotals: true,
        },
        {
          transactionId: 'STK-20261225-0004',
          transactionDate: '2026-12-25T11:30:00.000Z',
          drugName: 'Legacy Stock Antibiotic',
          drugCategory: 'Antibiotic',
          batchNumber: 'LEG-01',
          quantitySold: 4,
          effectiveQuantitySold: 4,
          purchasePricePerUnit: null,
          sellingPricePerUnit: 300,
          totalPurchaseCost: null,
          totalSellingRevenue: 1200,
          profitGain: null,
          hasCostData: false,
          profitState: 'MISSING_COST',
          transactionStatus: 'COMPLETED',
          includedInProfitTotals: true,
        },
      ],
    };

    const portraitPdf = await generateDrugStockProfitPdfBuffer(sampleDrugProfitReport, {
      orientation: 'portrait',
      preparedBy: 'A4 Print Admin',
    });
    const landscapePdf = await generateDrugStockProfitPdfBuffer(sampleDrugProfitReport, {
      orientation: 'landscape',
      preparedBy: 'A4 Print Admin',
    });

    const pInfo = inspectPdfBuffer(portraitPdf);
    const lInfo = inspectPdfBuffer(landscapePdf);

    expect(pInfo.header).toBe('%PDF-');
    expect(pInfo.hasEmbeddedImage).toBe(true); // Official Bethzatha logo embedded
    expect(Math.round(pInfo.firstBox.width)).toBe(Math.round(A4_PAGE_SPECS.portrait.widthPt));
    expect(Math.round(pInfo.firstBox.height)).toBe(Math.round(A4_PAGE_SPECS.portrait.heightPt));

    expect(lInfo.header).toBe('%PDF-');
    expect(lInfo.hasEmbeddedImage).toBe(true);
    expect(Math.round(lInfo.firstBox.width)).toBe(Math.round(A4_PAGE_SPECS.landscape.widthPt));
    expect(Math.round(lInfo.firstBox.height)).toBe(Math.round(A4_PAGE_SPECS.landscape.heightPt));
  });

  it('2. Handles multi-page pagination (65 transactions with long names & large ETB figures) and empty report results cleanly', async () => {
    const manyTransactions = Array.from({ length: 65 }, (_, i) => ({
      paymentNumber: `PAY-20261225-${String(i + 1).padStart(4, '0')}`,
      collectedAt: '2026-12-25T10:15:00.000Z',
      patient: `Ato Wolde-Michael Gebre-Mariam Tesfaye Long Patient Name #${i + 1}`,
      patientCode: `BMC-${String(i + 1).padStart(6, '0')}`,
      cashier: 'Senior Receptionist',
      category: i % 3 === 0 ? 'PHARMACY' : i % 3 === 1 ? 'LABORATORY' : 'BED_ADMISSION',
      paymentMethod: i % 2 === 0 ? 'CASH' : 'TELEBIRR',
      status: i % 10 === 0 ? 'REVERSED' : 'COMPLETED',
      amount: 150000.75 + i * 100,
    }));

    const multiPageFinPdf = await generateFinancialPdfBuffer(
      {
        currency: 'ETB',
        section: 'ALL',
        clinicInfo: { clinicNameEn: 'Bethzatha Medium Clinic', timezone: 'Africa/Addis_Ababa' },
        dateWindow: { preset: 'THIS_MONTH', startDate: '2026-12-01', endDate: '2026-12-25', timezone: 'Africa/Addis_Ababa' },
        selectedReceptionist: { id: 'ALL', label: 'All Receptionists' },
        filters: { paymentMethod: 'ALL', status: 'ALL' },
        overall: {
          totalCollectedRevenue: 9250000.5,
          totalInvoicedAmount: 9850000.0,
          pendingBalanceAmount: 599999.5,
          refundsTotal: 150000.75,
          totalReversedAmount: 0,
          totalTransactions: 65,
          paidTransactionsCount: 58,
          reversedTransactionsCount: 7,
          pendingTransactionsCount: 4,
          summaryByMethod: [{ method: 'CASH', txCount: 33, amount: 5000000, sharePct: 54.1 }],
          revenueByCategory: [{ category: 'PHARMACY', txCount: 22, amount: 3500000, sharePct: 37.8 }],
          breakdownByReceptionist: [{ receptionistName: 'Senior Receptionist', username: 'rec1', totalTransactions: 65, completedCount: 58, reversedCount: 7, totalRevenue: 9250000.5, sharePct: 100 }],
          cashierTransactions: manyTransactions,
        },
      },
      { orientation: 'landscape', preparedBy: 'A4 Print Admin' }
    );

    const mpInfo = inspectPdfBuffer(multiPageFinPdf);
    expect(mpInfo.header).toBe('%PDF-');
    expect(mpInfo.pageCount).toBeGreaterThanOrEqual(3); // Automatic multi-page pagination
    expect(mpInfo.hasEmbeddedImage).toBe(true);

    // Empty report test across Financial, Pharmacy Profit, Admission, Inventory & Operational PDFs
    const [emptyFin, emptyPharm, emptyAdm, emptyInv, emptyOps] = await Promise.all([
      generateFinancialPdfBuffer({ overall: { cashierTransactions: [] }, clinicInfo: {} }, { orientation: 'portrait' }),
      generatePharmacyProfitPdfBuffer({ summary: {}, medicines: [], filterWindow: {} }, { orientation: 'portrait' }),
      generateAdmissionFinancialPdfBuffer({ summary: {}, admissions: [] }, { orientation: 'landscape' }),
      generateInventoryReportPdfBuffer({ type: 'MEDICINE_SALES', title: 'Medicine Sales Report', columns: [{ key: 'invoiceNumber', label: 'Invoice #' }], rows: [], summary: {} }, { orientation: 'portrait' }),
      generateTablePdfBuffer({ title: 'Operational Report', columns: [{ key: 'name', label: 'Name' }], rows: [], summary: {} }, { orientation: 'portrait' }),
    ]);

    for (const buf of [emptyFin, emptyPharm, emptyAdm, emptyInv, emptyOps]) {
      const info = inspectPdfBuffer(buf);
      expect(info.header).toBe('%PDF-');
      expect(info.pageCount).toBe(1);
      expect(info.hasEmbeddedImage).toBe(true);
    }
  });

  it('3. Live API endpoints return valid A4 PDFs with Portrait/Landscape support and enforce Admin-only RBAC', async () => {
    const endpoints = [
      '/api/v1/admin/reports/financial?format=pdf&orientation=portrait',
      '/api/v1/admin/reports/drug-stock-profit?format=pdf&orientation=landscape',
      '/api/v1/store/profit?format=pdf&orientation=portrait',
      '/api/v1/admissions/report?format=pdf&orientation=landscape',
      '/api/v1/store/reports?type=MEDICINE_SALES&format=pdf&orientation=portrait',
    ];

    for (const url of endpoints) {
      const res = await request(app)
        .get(url)
        .set('Authorization', `Bearer ${tokens.admin}`)
        .responseType('blob');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/pdf');
      const info = inspectPdfBuffer(res.body);
      expect(info.header).toBe('%PDF-');
      expect(info.hasEmbeddedImage).toBe(true);

      // Verify Receptionist is blocked (403) from all Admin Financial/Profit/Admission PDF reports
      const deniedRes = await request(app)
        .get(url)
        .set('Authorization', `Bearer ${tokens.rec}`);
      expect(deniedRes.status).toBe(403);
    }
  });
});
