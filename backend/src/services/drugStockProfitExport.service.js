import ExcelJS from 'exceljs';
import {
  CLINIC_EXCEL_COLORS,
  addClinicExcelBanner,
  sanitizeSheetName,
  styleExcelDataRow,
  styleExcelHeaderAndFreeze,
} from '../utils/exportDesignSystem.js';
import {
  createA4PdfDocument,
  drawA4ClinicHeader,
  drawA4KpiSummaryGrid,
  drawA4NoticeBanner,
  drawA4SectionTitle,
  drawA4TransactionTable,
  attachA4Footers,
  fmtEtb,
  fmtNum,
  fmtSignedEtb,
  fmtClinicDateTime,
  fmtPeriodWindow,
  getStatusTone,
  resolveOrientation,
} from '../utils/a4FinancialPrintSystem.js';

const slugify = (s) =>
  String(s || 'all')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'all';

export const buildDrugStockProfitExportFilename = (report, format = 'pdf') => {
  const branchSlug =
    !report?.filters?.branch || report.filters.branch === 'ALL'
      ? 'all-branches'
      : slugify(report.filters.branch);
  const periodSlug =
    report?.dateWindow?.startDate && report?.dateWindow?.endDate
      ? `${report.dateWindow.startDate}_to_${report.dateWindow.endDate}`
      : slugify(report?.dateWindow?.preset || 'all');
  return `bethzatha-profit-gain-from-drug-stock-${branchSlug}-${periodSlug}.${format}`;
};

const formatProfitCell = (row, currency) => {
  if (!row.hasCostData) {
    return { text: 'Missing Cost', tone: 'orange', bold: true };
  }
  if (!row.includedInProfitTotals) {
    return {
      text: row.transactionStatus === 'REFUNDED' ? '0.00 (Reversed)' : '0.00 (Excluded)',
      tone: row.transactionStatus === 'REFUNDED' ? 'red' : 'gray',
      bold: true,
    };
  }
  if (row.profitState === 'ZERO_PROFIT') {
    return { text: `0.00 ${currency} (Break-even)`, tone: 'gray', bold: true };
  }
  if (row.profitState === 'LOSS') {
    return { text: `${fmtNum(row.profitGain)} ${currency} (Loss)`, tone: 'red', bold: true };
  }
  return { text: `+${fmtNum(row.profitGain)} ${currency}`, tone: 'green', bold: true };
};

/**
 * Generates an executive, ink-saving, colorful A4 PDF report for "Profit Gain from Drug Stock"
 * supporting both Landscape (default for 12-col ledger) and Portrait orientations.
 */
export const generateDrugStockProfitPdfBuffer = async (report, options = {}) => {
  const clinic = report.clinicInfo || {};
  const clinicName = clinic.clinicNameEn || 'Bethzatha Medium Clinic';
  const currency = report.currency || clinic.currency || 'ETB';
  const tz = report.dateWindow?.timezone || clinic.timezone || 'Africa/Addis_Ababa';
  const periodStr = fmtPeriodWindow(report.dateWindow);
  const generatedAt = report.generatedAt || new Date();
  const s = report.summary || {};
  const rows = report.transactions || [];
  const f = report.filters || {};
  const orientation = resolveOrientation(options.orientation, 'landscape');
  const preparedBy = options.preparedBy || '';
  const reportTitle = 'Profit Gain from Drug Stock';

  const branchLabel = f.branch && f.branch !== 'ALL' ? f.branch : 'All Branches';
  const filterParts = [
    `Category: ${f.category && f.category !== 'ALL' ? f.category : 'All'}`,
    `Status: ${f.status && f.status !== 'ALL' ? f.status : 'All'}`,
    ...(f.profitState && f.profitState !== 'ALL' ? [`Outcome: ${f.profitState}`] : []),
    ...(f.drugName ? [`Search: "${f.drugName}"`] : []),
  ];

  const { doc, finalizeToBuffer } = createA4PdfDocument({
    orientation,
    title: `${clinicName} — ${reportTitle} (${periodStr})`,
    author: clinicName,
    subject: 'Drug Stock Profit Financial Report',
  });

  const profitVal = Number(s.profitGainFromDrugStock || 0);
  const profitTone = profitVal > 0 ? 'green' : profitVal < 0 ? 'red' : 'gray';

  drawA4ClinicHeader(doc, {
    clinicInfo: clinic,
    reportTitle,
    subtitle: 'Batch-Accurate Pharmacy Gross Profit from Completed Medical Drug Sales',
    dateWindow: report.dateWindow,
    branch: branchLabel,
    filtersSummary: filterParts.join(' · '),
    generatedAt,
    preparedBy,
    accentTone: profitTone,
  });

  // Report-Specific Financial Summary KPI Cards
  const kpis = [
    {
      label: 'Total Drug Sales Revenue',
      value: fmtEtb(s.totalDrugSalesRevenue, currency),
      sub: 'Completed costed drug sales',
      tone: 'blue',
    },
    {
      label: 'Total Drug Purchase Cost',
      value: fmtEtb(s.totalDrugPurchaseCost, currency),
      sub: 'Historical batch purchase cost',
      tone: 'orange',
    },
    {
      label: 'Profit Gain from Drug Stock',
      value: fmtSignedEtb(profitVal, currency),
      sub:
        profitVal > 0
          ? 'Revenue − Purchase Cost (Net Profit)'
          : profitVal < 0
            ? 'Revenue − Purchase Cost (Net Loss)'
            : 'Break-even (0.00 ETB)',
      tone: profitTone,
      highlight: true,
    },
    {
      label: 'Profit Margin & Performance',
      value: `${Number(s.profitMarginPercent || 0).toFixed(1)}%`,
      sub: `Profit: ${s.profitableCount ?? 0} · Break-even: ${s.zeroProfitCount ?? 0} · Loss: ${s.lossCount ?? 0}`,
      tone: 'purple',
    },
    {
      label: 'Qty Sold & Completed Sales',
      value: `${Number(s.totalQuantitySold || 0).toLocaleString('en-US')} units`,
      sub: `${s.completedTransactionsCount ?? 0} sale(s) · ${s.completedBatchLinesCount ?? 0} batch line(s)`,
      tone: 'blue',
    },
  ];
  drawA4KpiSummaryGrid(doc, kpis);

  if ((s.missingCostTransactionsCount || 0) > 0) {
    drawA4NoticeBanner(
      doc,
      `${s.missingCostTransactionsCount} transaction(s) (${fmtEtb(s.missingCostSalesRevenue, currency)} sales revenue) are missing historical purchase cost at time of sale and are transparently excluded from realized Profit Gain.`,
      { tone: 'orange', boldPrefix: 'Missing Cost Data Notice:' }
    );
  }
  if ((s.lossCount || 0) > 0 || (s.refundedTransactionsCount || 0) > 0) {
    drawA4NoticeBanner(
      doc,
      `Loss lines: ${s.lossCount ?? 0} (${fmtEtb(s.totalLossAmount || 0, currency)}) · Refunded sales excluded: ${s.refundedTransactionsCount ?? 0} · Cancelled/Voided excluded: ${s.cancelledTransactionsCount ?? 0}.`,
      { tone: 'red', boldPrefix: 'Losses & Reversals Summary:' }
    );
  }

  drawA4SectionTitle(doc, 'Detailed Drug Profit Transactions', {
    tone: profitTone,
    badge: `${rows.length} Transaction Line(s)`,
  });

  const styledRows = rows.map((r) => ({
    ...r,
    _rowTone: r.profitState === 'LOSS' ? 'red' : r.profitState === 'MISSING_COST' ? 'orange' : null,
  }));

  drawA4TransactionTable(doc, {
    columns: [
      {
        key: 'transactionId',
        label: 'Transaction ID',
        flex: 1.25,
        bold: true,
        render: (r) =>
          r.isMultiBatchSplit
            ? `${r.transactionId} (B${r.allocationSequence}/${r.allocationBatchCount})`
            : r.transactionId,
      },
      {
        key: 'transactionDate',
        label: 'Date',
        flex: 1.15,
        render: (r) => fmtClinicDateTime(r.transactionDate, tz),
      },
      { key: 'drugName', label: 'Drug Name', flex: 1.7, bold: true },
      { key: 'drugCategory', label: 'Category', flex: 1.0 },
      { key: 'batchNumber', label: 'Batch #', flex: 0.95 },
      {
        key: 'quantitySold',
        label: 'Qty',
        flex: 0.55,
        align: 'right',
        bold: true,
        render: (r) => String(r.includedInProfitTotals ? r.effectiveQuantitySold : r.quantitySold),
      },
      {
        key: 'purchasePricePerUnit',
        label: 'Buy/Unit',
        flex: 0.9,
        align: 'right',
        render: (r) =>
          r.hasCostData
            ? { text: fmtNum(r.purchasePricePerUnit), tone: 'orange' }
            : { text: 'Missing', tone: 'orange', bold: true },
      },
      {
        key: 'sellingPricePerUnit',
        label: 'Sell/Unit',
        flex: 0.9,
        align: 'right',
        render: (r) => ({ text: fmtNum(r.sellingPricePerUnit), tone: 'blue' }),
      },
      {
        key: 'totalPurchaseCost',
        label: 'Total Cost',
        flex: 1.0,
        align: 'right',
        render: (r) =>
          r.hasCostData
            ? { text: fmtNum(r.totalPurchaseCost), tone: 'orange', bold: true }
            : { text: 'Missing', tone: 'orange', bold: true },
      },
      {
        key: 'totalSellingRevenue',
        label: 'Total Rev.',
        flex: 1.0,
        align: 'right',
        render: (r) => ({ text: fmtNum(r.totalSellingRevenue), tone: 'blue', bold: true }),
      },
      {
        key: 'profitGain',
        label: 'Profit Gain',
        flex: 1.4,
        align: 'right',
        render: (r) => formatProfitCell(r, currency),
      },
      {
        key: 'transactionStatus',
        label: 'Status',
        flex: 1.05,
        badge: true,
        render: (r) => ({
          text: r.transactionStatus,
          tone: getStatusTone(r.transactionStatus),
          badge: true,
        }),
      },
    ],
    rows: styledRows,
    emptyMessage: 'No drug stock sale transactions match the selected filters.',
    continuation: { clinicName, reportTitle, periodStr },
    totalsRow: {
      transactionId: 'TOTALS',
      drugName: `${s.completedTransactionsCount ?? 0} Completed Sale(s)`,
      quantitySold: String(s.totalQuantitySold ?? 0),
      totalPurchaseCost: { text: fmtNum(s.totalDrugPurchaseCost), tone: 'orange' },
      totalSellingRevenue: { text: fmtNum(s.totalDrugSalesRevenue), tone: 'blue' },
      profitGain: { text: fmtSignedEtb(profitVal, currency), tone: profitTone },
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

/**
 * Generates a formatted multi-sheet Excel (.xlsx) workbook for "Profit Gain from Drug Stock"
 * matching all displayed summary cards, filters, and detailed transaction rows.
 */
export const generateDrugStockProfitExcelBuffer = async (report) => {
  const clinic = report.clinicInfo || {};
  const clinicName = clinic.clinicNameEn || 'Bethzatha Medium Clinic';
  const currency = report.currency || clinic.currency || 'ETB';
  const tz = report.dateWindow?.timezone || clinic.timezone || 'Africa/Addis_Ababa';
  const periodStr = fmtPeriodWindow(report.dateWindow);
  const generatedAtStr = fmtClinicDateTime(report.generatedAt || new Date(), tz);
  const s = report.summary || {};
  const rows = report.transactions || [];
  const f = report.filters || {};

  const workbook = new ExcelJS.Workbook();
  workbook.creator = clinicName;
  workbook.created = new Date();

  const subtitle = `Period: ${periodStr} (${tz})  |  Branch: ${f.branch || 'ALL'}  |  Category: ${f.category || 'ALL'}  |  Status: ${f.status || 'ALL'}  |  Generated: ${generatedAtStr}`;

  // ---------- SHEET 1: PROFIT GAIN SUMMARY ----------
  const summarySheet = workbook.addWorksheet(sanitizeSheetName('Profit Gain Summary', 'Summary'), {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  summarySheet.columns = [{ width: 38 }, { width: 24 }, { width: 42 }];

  addClinicExcelBanner(summarySheet, {
    clinicName: clinicName.toUpperCase(),
    title: 'Profit Gain from Drug Stock — Executive Summary',
    subtitle,
    colCount: 3,
    workbook,
    includeLogo: true,
  });

  const sumHdr = summarySheet.addRow(['Financial Metric', `Amount / Value (${currency})`, 'Notes / Verification']);
  styleExcelHeaderAndFreeze(summarySheet, sumHdr, 3, CLINIC_EXCEL_COLORS.navy);

  const summaryRows = [
    ['Total Drug Sales Revenue', Number(s.totalDrugSalesRevenue || 0), 'Completed drug sales with recorded historical batch cost', '#,##0.00'],
    ['Total Drug Purchase Cost', Number(s.totalDrugPurchaseCost || 0), 'Actual batch-level purchase cost deducted on sale', '#,##0.00'],
    ['Profit Gain from Drug Stock', Number(s.profitGainFromDrugStock || 0), 'Formula: Total Drug Sales Revenue − Total Drug Purchase Cost', '#,##0.00'],
    ['Gross Profit Margin (%)', Number(s.profitMarginPercent || 0), 'Profit Gain / Total Drug Sales Revenue × 100', '0.0"%"'],
    ['Total Quantity Sold', Number(s.totalQuantitySold || 0), `${s.completedBatchLinesCount ?? 0} batch deduction line(s)`, '#,##0'],
    ['Completed Drug Transactions', Number(s.completedTransactionsCount || 0), 'Distinct completed paid sales counted once', '#,##0'],
    ['Profitable Lines (> 0 ETB)', Number(s.profitableCount || 0), 'Positive margin batch sales', '#,##0'],
    ['Zero-Profit / Break-even Lines (= 0 ETB)', Number(s.zeroProfitCount || 0), 'Sold at exact purchase cost', '#,##0'],
    ['Loss Lines (< 0 ETB)', Number(s.lossCount || 0), `Total loss amount: ${fmtEtb(s.totalLossAmount || 0, currency)}`, '#,##0'],
    ['Missing Historical Cost Transactions', Number(s.missingCostTransactionsCount || 0), `Revenue excluded from profit calc: ${fmtEtb(s.missingCostSalesRevenue || 0, currency)}`, '#,##0'],
    ['Excluded (Cancelled / Voided / Refunded)', Number(s.excludedTransactionsCount || 0), `Refunded: ${s.refundedTransactionsCount ?? 0} · Cancelled/Voided: ${s.cancelledTransactionsCount ?? 0}`, '#,##0'],
  ];

  summaryRows.forEach(([label, val, note, numFmt], idx) => {
    const r = summarySheet.addRow([label, val, note]);
    r.height = 21;
    styleExcelDataRow(r, idx, [{}, { numFmt }, {}]);
    r.getCell(1).font = { bold: true, size: 9.5, color: { argb: CLINIC_EXCEL_COLORS.text } };
    if (label === 'Profit Gain from Drug Stock') {
      const isNeg = val < 0;
      const isZero = val === 0;
      const fillArgb = isNeg ? 'FFFEF2F2' : isZero ? 'FFF1F5F9' : 'FFECFDF5';
      const fontArgb = isNeg ? 'FFB91C1C' : isZero ? 'FF475569' : 'FF047857';
      [1, 2, 3].forEach((c) => {
        r.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
        r.getCell(c).font = { bold: true, size: 10.5, color: { argb: fontArgb } };
      });
    }
  });

  // ---------- SHEET 2: DETAILED DRUG PROFIT TRANSACTIONS ----------
  const txSheet = workbook.addWorksheet(sanitizeSheetName('Drug Profit Transactions', 'Transactions'), {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  const txCols = [
    { header: 'Transaction ID', width: 20 },
    { header: 'Transaction Date', width: 20 },
    { header: 'Drug Name', width: 28 },
    { header: 'Drug Category', width: 18 },
    { header: 'Batch Number', width: 16 },
    { header: 'Branch', width: 15 },
    { header: 'Quantity Sold', width: 14, numFmt: '#,##0' },
    { header: `Purchase Price / Unit (${currency})`, width: 20, numFmt: '#,##0.00' },
    { header: `Selling Price / Unit (${currency})`, width: 20, numFmt: '#,##0.00' },
    { header: `Total Purchase Cost (${currency})`, width: 20, numFmt: '#,##0.00' },
    { header: `Total Selling Revenue (${currency})`, width: 22, numFmt: '#,##0.00' },
    { header: `Profit Gain from Drug Stock (${currency})`, width: 24, numFmt: '#,##0.00' },
    { header: 'Profit State', width: 16 },
    { header: 'Transaction Status', width: 18 },
  ];

  txSheet.columns = txCols.map((c) => ({ width: c.width }));

  addClinicExcelBanner(txSheet, {
    clinicName: clinicName.toUpperCase(),
    title: 'Profit Gain from Drug Stock — Detailed Transactions',
    subtitle,
    colCount: txCols.length,
    workbook,
    includeLogo: true,
  });

  const txHdr = txSheet.addRow(txCols.map((c) => c.header));
  styleExcelHeaderAndFreeze(txSheet, txHdr, txCols.length, CLINIC_EXCEL_COLORS.navy);

  rows.forEach((r, idx) => {
    const vals = [
      r.isMultiBatchSplit
        ? `${r.transactionId} (Batch ${r.allocationSequence}/${r.allocationBatchCount})`
        : r.transactionId,
      fmtClinicDateTime(r.transactionDate, tz),
      r.drugName,
      r.drugCategory,
      r.batchNumber,
      r.branch,
      r.includedInProfitTotals ? Number(r.effectiveQuantitySold) : Number(r.quantitySold),
      r.hasCostData ? Number(r.purchasePricePerUnit) : 'Missing Cost',
      Number(r.sellingPricePerUnit),
      r.hasCostData ? Number(r.totalPurchaseCost) : 'Missing Cost',
      Number(r.totalSellingRevenue),
      r.hasCostData ? Number(r.profitGain) : 'Missing Cost',
      r.profitState === 'ZERO_PROFIT'
        ? 'BREAK-EVEN (0)'
        : r.profitState === 'MISSING_COST'
          ? 'MISSING COST'
          : r.profitState,
      r.transactionStatus,
    ];
    const er = txSheet.addRow(vals);
    er.height = 19;
    styleExcelDataRow(er, idx, txCols);

    const profitCell = er.getCell(12);
    if (r.profitState === 'PROFIT') {
      profitCell.font = { bold: true, color: { argb: 'FF047857' }, size: 9.5 };
    } else if (r.profitState === 'LOSS') {
      profitCell.font = { bold: true, color: { argb: 'FFB91C1C' }, size: 9.5 };
      profitCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF2F2' } };
    } else if (r.profitState === 'ZERO_PROFIT') {
      profitCell.font = { bold: true, color: { argb: 'FF475569' }, size: 9.5 };
    } else if (r.profitState === 'MISSING_COST') {
      profitCell.font = { bold: true, color: { argb: 'FFC2410C' }, size: 9.5 };
      profitCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF7ED' } };
    }
  });

  const totalRow = txSheet.addRow([
    'TOTAL',
    '',
    `${s.completedTransactionsCount ?? 0} Completed Sale(s)`,
    '',
    '',
    '',
    Number(s.totalQuantitySold || 0),
    '',
    '',
    Number(s.totalDrugPurchaseCost || 0),
    Number(s.totalDrugSalesRevenue || 0),
    Number(s.profitGainFromDrugStock || 0),
    s.profitGainFromDrugStock > 0 ? 'NET PROFIT' : s.profitGainFromDrugStock < 0 ? 'NET LOSS' : 'BREAK-EVEN',
    '',
  ]);
  totalRow.height = 22;
  for (let c = 1; c <= txCols.length; c += 1) {
    const cell = totalRow.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: CLINIC_EXCEL_COLORS.navy } };
    cell.font = { bold: true, color: { argb: CLINIC_EXCEL_COLORS.white }, size: 10 };
    if (txCols[c - 1]?.numFmt && typeof cell.value === 'number') {
      cell.numFmt = txCols[c - 1].numFmt;
    }
  }

  txSheet.autoFilter = {
    from: { row: txHdr.number, column: 1 },
    to: { row: Math.max(txHdr.number, txHdr.number + rows.length), column: txCols.length },
  };

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
};
