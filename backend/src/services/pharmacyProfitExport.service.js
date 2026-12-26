/**
 * A4 Pharmacy Profit & Sales Analytics PDF Export
 * Uses the shared ink-saving Bethzatha Medium Clinic A4 Financial Print System.
 */

import { getOrCreateGlobalSettings } from '../models/Setting.js';
import {
  createA4PdfDocument,
  drawA4ClinicHeader,
  drawA4KpiSummaryGrid,
  drawA4SectionTitle,
  drawA4TransactionTable,
  attachA4Footers,
  fmtEtb,
  fmtNum,
  fmtSignedEtb,
  fmtPeriodWindow,
  resolveOrientation,
} from '../utils/a4FinancialPrintSystem.js';

export const generatePharmacyProfitPdfBuffer = async (analytics, options = {}) => {
  const settings = await getOrCreateGlobalSettings();
  const clinicName = settings.clinicNameEn || 'Bethzatha Medium Clinic';
  const currency = analytics?.summary?.currency || settings.currency || 'ETB';
  const tz = analytics?.filterWindow?.timezone || settings.timezone || 'Africa/Addis_Ababa';
  const orientation = resolveOrientation(options.orientation, 'portrait');
  const preparedBy = options.preparedBy || '';
  const s = analytics?.summary || {};
  const rows = analytics?.medicines || [];
  const generatedAt = new Date();
  const reportTitle = 'Pharmacy Profit & Sales Analytics Report';

  const { doc, finalizeToBuffer } = createA4PdfDocument({
    orientation,
    title: `${clinicName} — ${reportTitle}`,
    author: clinicName,
    subject: 'Pharmacy Gross Profit Breakdown',
  });

  drawA4ClinicHeader(doc, {
    clinicInfo: settings,
    reportTitle,
    subtitle: 'Batch-Accurate Realized Gross Profit from Completed Pharmacy Sales',
    dateWindow: analytics?.filterWindow,
    branch: options.branch || 'All Branches',
    filtersSummary: options.filtersSummary || 'Completed Paid Dispensings Only',
    generatedAt,
    preparedBy,
    accentTone: 'purple',
  });

  const grossProfit = Number(s.grossProfit || 0);
  const profitTone = grossProfit > 0 ? 'green' : grossProfit < 0 ? 'red' : 'gray';

  drawA4KpiSummaryGrid(doc, [
    {
      label: 'Total Medicine Sales Revenue',
      value: fmtEtb(s.totalSalesRevenue, currency),
      sub: 'Completed paid dispensing only',
      tone: 'blue',
    },
    {
      label: 'Cost of Medicines Sold (COGS)',
      value: fmtEtb(s.totalCostOfGoodsSold, currency),
      sub: 'Historical batch purchase cost',
      tone: 'orange',
    },
    {
      label: 'Realized Gross Profit',
      value: fmtSignedEtb(grossProfit, currency),
      sub: 'Revenue − Batch COGS',
      tone: profitTone,
      highlight: true,
    },
    {
      label: 'Gross Profit Margin',
      value: `${Number(s.grossMarginPercent || 0).toFixed(1)}%`,
      sub: `Potential on-hand: ${fmtEtb(s.potentialOnHandGrossProfit, currency)}`,
      tone: 'purple',
    },
    {
      label: 'Total Units Sold',
      value: `${Number(s.totalUnitsSold || 0).toLocaleString('en-US')} units`,
      sub: `${s.completedDispensingCount ?? 0} batch deductions · ${s.distinctMedicinesSold ?? 0} drugs`,
      tone: 'blue',
    },
  ]);

  drawA4SectionTitle(doc, 'Medicine-by-Medicine Profit Breakdown', {
    tone: 'purple',
    badge: `${rows.length} Medicine(s)`,
  });

  const periodStr = fmtPeriodWindow(analytics?.filterWindow);
  drawA4TransactionTable(doc, {
    columns: [
      {
        key: 'medicineName',
        label: 'Medicine',
        flex: 2.3,
        bold: true,
        render: (r) =>
          `${r.medicineName || r.genericName || '—'}${r.strength ? ` ${r.strength}` : ''}${r.sku ? ` (${r.sku})` : ''}`,
      },
      { key: 'category', label: 'Category', flex: 1.2 },
      {
        key: 'unitsSold',
        label: 'Qty Sold',
        flex: 0.85,
        align: 'right',
        bold: true,
        render: (r) => `${Number(r.unitsSold || 0).toLocaleString('en-US')}`,
      },
      {
        key: 'purchaseCostCOGS',
        label: `Purchase Cost (${currency})`,
        flex: 1.3,
        align: 'right',
        render: (r) => ({ text: fmtNum(r.purchaseCostCOGS), tone: 'orange' }),
      },
      {
        key: 'sellingRevenue',
        label: `Sales Revenue (${currency})`,
        flex: 1.3,
        align: 'right',
        render: (r) => ({ text: fmtNum(r.sellingRevenue), tone: 'blue', bold: true }),
      },
      {
        key: 'grossProfit',
        label: `Gross Profit (${currency})`,
        flex: 1.35,
        align: 'right',
        render: (r) => {
          const gp = Number(r.grossProfit || 0);
          return {
            text: gp > 0 ? `+${fmtNum(gp)}` : fmtNum(gp),
            tone: gp > 0 ? 'green' : gp < 0 ? 'red' : 'gray',
            bold: true,
          };
        },
      },
      {
        key: 'grossMarginPercent',
        label: 'Margin',
        flex: 0.85,
        align: 'right',
        render: (r) => ({ text: `${Number(r.grossMarginPercent || 0).toFixed(1)}%`, tone: 'purple', bold: true }),
      },
    ],
    rows,
    emptyMessage: 'No paid & completed medicine dispensing transactions found in the selected period.',
    continuation: { clinicName, reportTitle, periodStr },
    totalsRow: {
      medicineName: `TOTAL (${rows.length} Medicines)`,
      unitsSold: String(s.totalUnitsSold ?? 0),
      purchaseCostCOGS: { text: fmtNum(s.totalCostOfGoodsSold), tone: 'orange' },
      sellingRevenue: { text: fmtNum(s.totalSalesRevenue), tone: 'blue' },
      grossProfit: { text: fmtSignedEtb(grossProfit, currency), tone: profitTone },
      grossMarginPercent: { text: `${Number(s.grossMarginPercent || 0).toFixed(1)}%`, tone: 'purple' },
    },
  });

  attachA4Footers(doc, {
    clinicName,
    reportTitle,
    generatedAt,
    timezone: tz,
    preparedBy,
  });

  return finalizeToBuffer();
};
