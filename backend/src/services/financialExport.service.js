import ExcelJS from 'exceljs';
import { getOfficialClinicLogoPath } from '../utils/clinicLogo.js';
import {
  createA4PdfDocument,
  drawA4ClinicHeader,
  drawA4KpiSummaryGrid,
  drawA4SectionTitle,
  drawA4TransactionTable,
  attachA4Footers,
  fmtEtb,
  fmtNum as fmtA4Num,
  fmtClinicDateTime,
  fmtPeriodWindow,
  getStatusTone,
  resolveOrientation,
} from '../utils/a4FinancialPrintSystem.js';

const CATEGORY_LABELS = {
  REGISTRATION_CONSULTATION: 'Registration & Consultation',
  LABORATORY: 'Laboratory',
  ULTRASOUND: 'Ultrasound',
  PHARMACY: 'Clinic Pharmacy',
  PHARMACY_WALK_IN: 'Walk-In Pharmacy',
  BED_ADMISSION: 'Clinic Bed Admission',
  MIXED: 'Mixed Services',
};

const CATEGORY_SHORT = {
  REGISTRATION_CONSULTATION: 'Reg. & Consult.',
  LABORATORY: 'Laboratory',
  ULTRASOUND: 'Ultrasound',
  PHARMACY: 'Clinic Pharmacy',
  PHARMACY_WALK_IN: 'Walk-In Pharm.',
  BED_ADMISSION: 'Bed Admission',
  MIXED: 'Mixed Services',
};

const roundMoney = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;

const fmtDateTime = (d, tz = 'Africa/Addis_Ababa') => fmtClinicDateTime(d, tz);

const fmtPeriod = (dateWindow) => fmtPeriodWindow(dateWindow);

const slugify = (s) =>
  String(s || 'all')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'all';

export const buildFinancialExportFilename = (report, format = 'pdf') => {
  const recSlug =
    report?.selectedReceptionist?.id === 'ALL'
      ? 'all-receptionists'
      : slugify(report?.selectedReceptionist?.username || report?.selectedReceptionist?.name);
  const periodSlug =
    report?.dateWindow?.startDate && report?.dateWindow?.endDate
      ? `${report.dateWindow.startDate}_to_${report.dateWindow.endDate}`
      : slugify(report?.dateWindow?.preset || 'all');
  return `bethzatha-financial-report-${recSlug}-${periodSlug}.${format}`;
};

/**
 * Generates an ink-saving, colorful, print-ready A4 PDF financial report
 * using the unified Bethzatha Medium Clinic A4 Financial Print System.
 * Supports both Portrait and Landscape orientations cleanly.
 */
export const generateFinancialPdfBuffer = async (report, options = {}) => {
  const clinic = report.clinicInfo || {};
  const clinicName = clinic.clinicNameEn || 'Bethzatha Medium Clinic';
  const currency = report.currency || clinic.currency || 'ETB';
  const tz = report.dateWindow?.timezone || clinic.timezone || 'Africa/Addis_Ababa';
  const periodStr = fmtPeriod(report.dateWindow);
  const generatedAt = new Date();
  const receptionistLabel = report.selectedReceptionist?.label || 'All Receptionists';
  const sectionLabel = report.section || 'ALL';
  const methodFilterLabel =
    report.filters?.paymentMethod && report.filters.paymentMethod !== 'ALL'
      ? report.filters.paymentMethod
      : 'All Methods';
  const statusFilterLabel =
    report.filters?.status && report.filters.status !== 'ALL'
      ? report.filters.status
      : 'All Statuses';
  const orientation = resolveOrientation(options.orientation, 'landscape');
  const preparedBy = options.preparedBy || '';

  const ov = report.overall || {};
  const transactions = ov.cashierTransactions || [];
  const methods = ov.summaryByMethod || [];
  const receptionists = ov.breakdownByReceptionist || [];
  const categories = ov.revenueByCategory || [];

  const totalCollected = Number(ov.totalCollectedRevenue || 0);
  const totalInvoiced = Number(ov.totalInvoicedAmount || 0);
  const pendingBalance = Number(ov.pendingBalanceAmount ?? ov.totalOutstandingBalance ?? 0);
  const refundsAndReversals = roundMoney(
    Number(ov.refundsTotal || 0) + Number(ov.totalReversedAmount || 0)
  );
  const collectionRate = totalInvoiced > 0 ? roundMoney((totalCollected / totalInvoiced) * 100) : 0;

  const sectionTitles = {
    ALL: 'Clinic Financial & Revenue Report',
    OVERALL: 'Overall Financial Revenue Report',
    LABORATORY: 'Laboratory Financial Revenue Report',
    ULTRASOUND: 'Ultrasound Financial Revenue Report',
    MEDICINE: 'Pharmacy & Medicine Revenue Report',
  };
  const reportTitle = sectionTitles[sectionLabel] || `Financial Report (${sectionLabel})`;

  const { doc, finalizeToBuffer } = createA4PdfDocument({
    orientation,
    title: `${clinicName} — ${reportTitle} (${periodStr})`,
    author: clinicName,
    subject: `Financial Report — ${receptionistLabel}`,
  });

  drawA4ClinicHeader(doc, {
    clinicInfo: clinic,
    reportTitle,
    subtitle: `Receptionist Scope: ${receptionistLabel} · Section: ${sectionLabel}`,
    dateWindow: report.dateWindow,
    branch: 'Main Clinic',
    filtersSummary: `${methodFilterLabel} · ${statusFilterLabel}`,
    generatedAt,
    preparedBy,
    accentTone: 'green',
  });

  // Report-Specific Financial Summary Cards
  drawA4KpiSummaryGrid(doc, [
    {
      label: 'Total Collected Revenue',
      value: fmtEtb(totalCollected, currency),
      sub: `${ov.paidTransactionsCount ?? 0} completed payment(s)`,
      tone: 'green',
      highlight: true,
    },
    {
      label: 'Total Invoiced Amount',
      value: fmtEtb(totalInvoiced, currency),
      sub: `${ov.totalTransactions ?? 0} total transaction(s)`,
      tone: 'blue',
    },
    {
      label: 'Pending / Outstanding Balance',
      value: fmtEtb(pendingBalance, currency),
      sub: `${ov.pendingTransactionsCount ?? 0} unpaid/partial invoice(s)`,
      tone: pendingBalance > 0 ? 'orange' : 'green',
    },
    {
      label: 'Refunds & Reversals',
      value: fmtEtb(refundsAndReversals, currency),
      sub: `${ov.reversedTransactionsCount ?? 0} reversed tx excluded`,
      tone: refundsAndReversals > 0 ? 'red' : 'gray',
    },
    {
      label: 'Collection Efficiency',
      value: `${collectionRate.toFixed(1)}%`,
      sub: `Net Realized: ${fmtEtb(totalCollected, currency)}`,
      tone: 'purple',
    },
  ]);

  if (methods.length > 0) {
    drawA4SectionTitle(doc, 'Payment Method Breakdown', {
      tone: 'blue',
      badge: `${methods.length} Method(s)`,
    });
    drawA4TransactionTable(doc, {
      columns: [
        { key: 'method', label: 'Payment Method', flex: 2.0, bold: true, render: (m) => m.method || m.paymentMethod || 'CASH' },
        { key: 'txCount', label: 'Paid Tx', flex: 0.9, align: 'right', render: (m) => String(m.txCount ?? m.count ?? 0) },
        {
          key: 'amount',
          label: `Collected Revenue (${currency})`,
          flex: 1.5,
          align: 'right',
          render: (m) => ({ text: fmtA4Num(m.amount ?? m.totalCollected ?? 0), tone: 'green', bold: true }),
        },
        {
          key: 'sharePct',
          label: 'Share %',
          flex: 0.9,
          align: 'right',
          render: (m) => ({
            text: `${Number(m.sharePct ?? (totalCollected > 0 ? ((Number(m.amount ?? m.totalCollected ?? 0) / totalCollected) * 100) : 0)).toFixed(1)}%`,
            tone: 'purple',
            bold: true,
          }),
        },
      ],
      rows: methods,
      continuation: { clinicName, reportTitle, periodStr },
    });
  }

  if (categories.length > 0) {
    drawA4SectionTitle(doc, 'Revenue by Service Category', {
      tone: 'purple',
      badge: `${categories.length} Category(ies)`,
    });
    drawA4TransactionTable(doc, {
      columns: [
        {
          key: 'category',
          label: 'Service Category',
          flex: 2.2,
          bold: true,
          render: (cat) => CATEGORY_LABELS[cat.category] || cat.category || '—',
        },
        { key: 'txCount', label: 'Transactions', flex: 0.9, align: 'right', render: (cat) => String(cat.txCount ?? cat.count ?? 0) },
        {
          key: 'amount',
          label: `Collected Revenue (${currency})`,
          flex: 1.5,
          align: 'right',
          render: (cat) => ({ text: fmtA4Num(cat.amount ?? cat.collectedRevenue ?? 0), tone: 'green', bold: true }),
        },
        {
          key: 'sharePct',
          label: 'Share %',
          flex: 0.9,
          align: 'right',
          render: (cat) => ({ text: `${Number(cat.sharePct || 0).toFixed(1)}%`, tone: 'purple', bold: true }),
        },
      ],
      rows: categories,
      continuation: { clinicName, reportTitle, periodStr },
    });
  }

  if (receptionists.length > 0) {
    drawA4SectionTitle(doc, 'Receptionist / Cashier Attribution Breakdown', {
      tone: 'blue',
      badge: `${receptionists.length} Staff Account(s)`,
    });
    drawA4TransactionTable(doc, {
      columns: [
        {
          key: 'receptionistName',
          label: 'Receptionist / Cashier',
          flex: 2.0,
          bold: true,
          render: (r) => `${r.receptionistName || '—'} (@${r.username || 'staff'})`,
        },
        { key: 'totalTransactions', label: 'Total Tx', flex: 0.8, align: 'right', render: (r) => String(r.totalTransactions ?? 0) },
        { key: 'completedCount', label: 'Paid', flex: 0.7, align: 'right', render: (r) => ({ text: String(r.completedCount ?? 0), tone: 'green', bold: true }) },
        { key: 'reversedCount', label: 'Reversed', flex: 0.8, align: 'right', render: (r) => ({ text: String(r.reversedCount ?? 0), tone: Number(r.reversedCount || 0) > 0 ? 'red' : 'gray' }) },
        {
          key: 'totalRevenue',
          label: `Collected (${currency})`,
          flex: 1.4,
          align: 'right',
          render: (r) => ({ text: fmtA4Num(r.totalRevenue), tone: 'green', bold: true }),
        },
        {
          key: 'sharePct',
          label: 'Share %',
          flex: 0.8,
          align: 'right',
          render: (r) => ({ text: `${Number(r.sharePct || 0).toFixed(1)}%`, tone: 'purple', bold: true }),
        },
      ],
      rows: receptionists,
      continuation: { clinicName, reportTitle, periodStr },
    });
  }

  drawA4SectionTitle(doc, 'Detailed Financial Transactions Ledger', {
    tone: 'green',
    badge: `${transactions.length} Transaction(s)`,
  });

  const txRows = transactions.map((tx) => ({
    ...tx,
    _rowTone: tx.status === 'REVERSED' ? 'red' : null,
  }));

  drawA4TransactionTable(doc, {
    columns: [
      { key: 'paymentNumber', label: 'Transaction ID', flex: 1.25, bold: true },
      {
        key: 'collectedAt',
        label: 'Date & Time',
        flex: 1.2,
        render: (r) => fmtClinicDateTime(r.collectedAt, tz),
      },
      {
        key: 'patient',
        label: 'Patient',
        flex: 1.6,
        bold: true,
        render: (r) => `${r.patient || '—'}${r.patientCode ? ` (${r.patientCode})` : ''}`,
      },
      { key: 'cashier', label: 'Receptionist', flex: 1.15 },
      {
        key: 'category',
        label: 'Payment Type',
        flex: 1.2,
        render: (r) => ({ text: CATEGORY_SHORT[r.category] || r.category || '—', tone: 'blue', bold: true }),
      },
      { key: 'paymentMethod', label: 'Method', flex: 0.9 },
      {
        key: 'status',
        label: 'Status',
        flex: 0.95,
        badge: true,
        render: (r) => ({ text: r.status || 'COMPLETED', tone: getStatusTone(r.status), badge: true }),
      },
      {
        key: 'amount',
        label: `Amount (${currency})`,
        flex: 1.15,
        align: 'right',
        render: (r) => ({
          text: fmtA4Num(r.amount),
          tone: r.status === 'REVERSED' ? 'red' : 'green',
          bold: true,
        }),
      },
    ],
    rows: txRows,
    emptyMessage: 'No financial transactions match the selected receptionist and filter criteria.',
    continuation: { clinicName, reportTitle, periodStr },
    totalsRow: {
      paymentNumber: 'TOTALS',
      patient: `${ov.paidTransactionsCount ?? 0} Paid · ${ov.reversedTransactionsCount ?? 0} Reversed Excl.`,
      amount: { text: fmtEtb(totalCollected, currency), tone: 'green' },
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

/* -------------------------------------------------------------------------- */
/* PROFESSIONAL 3-WORKSHEET EXCEL WORKBOOK (exceljs)                          */
/* -------------------------------------------------------------------------- */

const ARGB = {
  navy: 'FF0B1F3A',
  navyMid: 'FF13315C',
  teal: 'FF0E7490',
  emerald: 'FF047857',
  emeraldSoft: 'FFECFDF5',
  amber: 'FFB45309',
  amberSoft: 'FFFFFBEB',
  rose: 'FFBE123C',
  roseSoft: 'FFFFF1F2',
  tealSoft: 'FFE0F2FE',
  zebra: 'FFF8FAFC',
  white: 'FFFFFFFF',
  border: 'FFCBD5E1',
  slate: 'FF334155',
  muted: 'FF64748B',
};

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: ARGB.border } },
  left: { style: 'thin', color: { argb: ARGB.border } },
  bottom: { style: 'thin', color: { argb: ARGB.border } },
  right: { style: 'thin', color: { argb: ARGB.border } },
};

const styleBannerRow = (sheet, rowNum, totalCols, title, subtitle, bgArgb = ARGB.navy) => {
  sheet.mergeCells(rowNum, 1, rowNum, totalCols);
  const titleCell = sheet.getCell(rowNum, 1);
  titleCell.value = title;
  titleCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: ARGB.white } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sheet.getRow(rowNum).height = 30;

  if (subtitle) {
    sheet.mergeCells(rowNum + 1, 1, rowNum + 1, totalCols);
    const subCell = sheet.getCell(rowNum + 1, 1);
    subCell.value = subtitle;
    subCell.font = { name: 'Calibri', size: 9.5, italic: false, color: { argb: 'FFE0F2FE' } };
    subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.teal } };
    subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    sheet.getRow(rowNum + 1).height = 20;
  }
};

const styleHeaderRow = (row, bgArgb = ARGB.navyMid) => {
  row.height = 23;
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: ARGB.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = THIN_BORDER;
  });
};

export const generateFinancialExcelBuffer = async (report) => {
  const clinic = report.clinicInfo || {};
  const clinicName = clinic.clinicNameEn || 'Bethzatha Medium Clinic';
  const currency = report.currency || clinic.currency || 'ETB';
  const tz = report.dateWindow?.timezone || clinic.timezone || 'Africa/Addis_Ababa';
  const periodStr = fmtPeriod(report.dateWindow);
  const generatedAtStr = fmtDateTime(new Date(), tz);
  const receptionistLabel = report.selectedReceptionist?.label || 'All Receptionists';
  const ov = report.overall || {};
  const transactions = ov.cashierTransactions || [];
  const methods = ov.summaryByMethod || [];
  const categories = ov.revenueByCategory || [];
  const receptionists = ov.breakdownByReceptionist || [];
  const logoPath = getOfficialClinicLogoPath();

  const workbook = new ExcelJS.Workbook();
  workbook.creator = clinicName;
  workbook.created = new Date();
  workbook.company = clinicName;

  const currencyFmt = `#,##0.00 "${currency}"`;
  const pctFmt = '0.0"%"';

  // ==================== SHEET 1: FINANCIAL SUMMARY ====================
  const s1 = workbook.addWorksheet('Financial Summary', {
    views: [{ showGridLines: true }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  s1.columns = [
    { width: 28 },
    { width: 22 },
    { width: 16 },
    { width: 22 },
    { width: 14 },
    { width: 18 },
  ];

  styleBannerRow(
    s1,
    1,
    6,
    `        ${clinicName.toUpperCase()} — FINANCIAL REPORT`,
    `Period: ${periodStr} (${tz})   |   Receptionist: ${receptionistLabel}   |   Generated: ${generatedAtStr}`
  );

  if (logoPath) {
    try {
      const logoId = workbook.addImage({ filename: logoPath, extension: 'png' });
      s1.addImage(logoId, {
        tl: { col: 0.08, row: 0.1 },
        ext: { width: 48, height: 35 },
      });
    } catch {
      // Proceed gracefully without image
    }
  }

  s1.addRow([]);
  const metaTitle = s1.addRow(['Report Parameters & Key Totals', '', '', '', '', '']);
  s1.mergeCells(metaTitle.number, 1, metaTitle.number, 6);
  metaTitle.getCell(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: ARGB.navy } };
  metaTitle.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.tealSoft } };
  metaTitle.getCell(1).border = THIN_BORDER;
  metaTitle.height = 21;

  const kvRows = [
    ['Clinic Name', clinicName, 'Total Collected Revenue', Number(ov.totalCollectedRevenue || 0), currencyFmt, ARGB.emeraldSoft],
    ['Selected Receptionist', receptionistLabel, 'Total Invoiced Amount', Number(ov.totalInvoicedAmount || 0), currencyFmt, ARGB.white],
    ['Date Range', periodStr, 'Total Transactions', Number(ov.totalTransactions || 0), '#,##0', ARGB.zebra],
    ['Section Filter', report.section || 'ALL', 'Paid Transactions', Number(ov.paidTransactionsCount || 0), '#,##0', ARGB.emeraldSoft],
    ['Payment Method Filter', report.filters?.paymentMethod || 'ALL', 'Pending / Unpaid Invoices', Number(ov.pendingTransactionsCount || 0), '#,##0', ARGB.amberSoft],
    ['Status Filter', report.filters?.status || 'ALL', 'Outstanding Balance', Number(ov.pendingBalanceAmount || 0), currencyFmt, ARGB.amberSoft],
    ['Generated At', generatedAtStr, 'Refunds / Reversals Total', roundMoney((ov.refundsTotal || 0) + (ov.totalReversedAmount || 0)), currencyFmt, ARGB.roseSoft],
  ];

  kvRows.forEach(([k1, v1, k2, v2, numFmt, tint]) => {
    const r = s1.addRow([k1, v1, '', k2, '', v2]);
    s1.mergeCells(r.number, 2, r.number, 3);
    s1.mergeCells(r.number, 4, r.number, 5);
    r.height = 19;
    [1, 2, 3, 4, 5, 6].forEach((ci) => {
      const cell = r.getCell(ci);
      cell.border = THIN_BORDER;
      cell.alignment = { vertical: 'middle' };
    });
    r.getCell(1).font = { bold: true, color: { argb: ARGB.slate } };
    r.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.zebra } };
    r.getCell(2).font = { color: { argb: ARGB.navy } };
    r.getCell(4).font = { bold: true, color: { argb: ARGB.slate } };
    r.getCell(4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: tint } };
    const valCell = r.getCell(6);
    valCell.numFmt = numFmt;
    valCell.font = { bold: true, color: { argb: ARGB.navy } };
    valCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: tint } };
    valCell.alignment = { vertical: 'middle', horizontal: 'right' };
  });

  // Payment Method Breakdown
  s1.addRow([]);
  const pmSec = s1.addRow(['Payment Method Breakdown']);
  s1.mergeCells(pmSec.number, 1, pmSec.number, 6);
  pmSec.getCell(1).font = { size: 11, bold: true, color: { argb: ARGB.teal } };
  const pmHdr = s1.addRow(['Payment Method', 'Transactions', 'Total Collected (ETB)', '% Share', '', '']);
  styleHeaderRow(pmHdr, ARGB.teal);
  pmHdr.getCell(2).alignment = { horizontal: 'right', vertical: 'middle' };
  pmHdr.getCell(3).alignment = { horizontal: 'right', vertical: 'middle' };
  pmHdr.getCell(4).alignment = { horizontal: 'right', vertical: 'middle' };
  s1.mergeCells(pmHdr.number, 4, pmHdr.number, 6);

  methods.forEach((m, idx) => {
    const r = s1.addRow([m.method, m.txCount, Number(m.amount), Number(m.sharePct || 0), '', '']);
    s1.mergeCells(r.number, 4, r.number, 6);
    r.height = 18;
    const bg = idx % 2 === 0 ? ARGB.white : ARGB.zebra;
    [1, 2, 3, 4, 5, 6].forEach((ci) => {
      const c = r.getCell(ci);
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      c.border = THIN_BORDER;
    });
    r.getCell(2).numFmt = '#,##0';
    r.getCell(2).alignment = { horizontal: 'right' };
    r.getCell(3).numFmt = currencyFmt;
    r.getCell(3).alignment = { horizontal: 'right' };
    r.getCell(4).numFmt = pctFmt;
    r.getCell(4).alignment = { horizontal: 'right' };
  });
  const pmTot = s1.addRow([
    'TOTAL',
    methods.reduce((s, m) => s + m.txCount, 0),
    Number(ov.totalCollectedRevenue || 0),
    methods.length ? 100 : 0,
    '',
    '',
  ]);
  s1.mergeCells(pmTot.number, 4, pmTot.number, 6);
  [1, 2, 3, 4, 5, 6].forEach((ci) => {
    const c = pmTot.getCell(ci);
    c.font = { bold: true, color: { argb: ARGB.navy } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.tealSoft } };
    c.border = THIN_BORDER;
  });
  pmTot.getCell(2).numFmt = '#,##0';
  pmTot.getCell(2).alignment = { horizontal: 'right' };
  pmTot.getCell(3).numFmt = currencyFmt;
  pmTot.getCell(3).alignment = { horizontal: 'right' };
  pmTot.getCell(4).numFmt = pctFmt;
  pmTot.getCell(4).alignment = { horizontal: 'right' };

  // Revenue by Category Breakdown
  s1.addRow([]);
  const catSec = s1.addRow(['Revenue by Department / Category']);
  s1.mergeCells(catSec.number, 1, catSec.number, 6);
  catSec.getCell(1).font = { size: 11, bold: true, color: { argb: ARGB.navyMid } };
  const catHdr = s1.addRow(['Category', 'Transactions', 'Total Collected (ETB)', '% Share', '', '']);
  styleHeaderRow(catHdr, ARGB.navyMid);
  s1.mergeCells(catHdr.number, 4, catHdr.number, 6);
  catHdr.getCell(2).alignment = { horizontal: 'right', vertical: 'middle' };
  catHdr.getCell(3).alignment = { horizontal: 'right', vertical: 'middle' };
  catHdr.getCell(4).alignment = { horizontal: 'right', vertical: 'middle' };

  categories.forEach((cat, idx) => {
    const r = s1.addRow([
      CATEGORY_LABELS[cat.category] || cat.category,
      cat.txCount,
      Number(cat.amount),
      Number(cat.sharePct || 0),
      '',
      '',
    ]);
    s1.mergeCells(r.number, 4, r.number, 6);
    const bg = idx % 2 === 0 ? ARGB.white : ARGB.zebra;
    [1, 2, 3, 4, 5, 6].forEach((ci) => {
      const c = r.getCell(ci);
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      c.border = THIN_BORDER;
    });
    r.getCell(2).numFmt = '#,##0';
    r.getCell(2).alignment = { horizontal: 'right' };
    r.getCell(3).numFmt = currencyFmt;
    r.getCell(3).alignment = { horizontal: 'right' };
    r.getCell(4).numFmt = pctFmt;
    r.getCell(4).alignment = { horizontal: 'right' };
  });

  // Receptionist Breakdown on Summary Sheet
  s1.addRow([]);
  const recSec = s1.addRow(['Receptionist / Cashier Revenue Breakdown']);
  s1.mergeCells(recSec.number, 1, recSec.number, 6);
  recSec.getCell(1).font = { size: 11, bold: true, color: { argb: ARGB.emerald } };
  const recHdr = s1.addRow(['Receptionist Name', 'Username', 'Transactions', 'Total Revenue (ETB)', '% Share', 'Role']);
  styleHeaderRow(recHdr, ARGB.emerald);
  recHdr.getCell(3).alignment = { horizontal: 'right', vertical: 'middle' };
  recHdr.getCell(4).alignment = { horizontal: 'right', vertical: 'middle' };
  recHdr.getCell(5).alignment = { horizontal: 'right', vertical: 'middle' };

  receptionists.forEach((rec, idx) => {
    const r = s1.addRow([
      rec.receptionistName,
      rec.username ? `@${rec.username}` : '—',
      rec.totalTransactions,
      Number(rec.totalRevenue),
      Number(rec.sharePct || 0),
      rec.role || '—',
    ]);
    const bg = idx % 2 === 0 ? ARGB.white : ARGB.zebra;
    r.eachCell({ includeEmpty: true }, (c) => {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      c.border = THIN_BORDER;
    });
    r.getCell(3).numFmt = '#,##0';
    r.getCell(3).alignment = { horizontal: 'right' };
    r.getCell(4).numFmt = currencyFmt;
    r.getCell(4).alignment = { horizontal: 'right' };
    r.getCell(5).numFmt = pctFmt;
    r.getCell(5).alignment = { horizontal: 'right' };
  });
  const recTot = s1.addRow([
    'TOTAL',
    `${receptionists.length} account(s)`,
    receptionists.reduce((s, r) => s + r.totalTransactions, 0),
    Number(ov.totalCollectedRevenue || 0),
    receptionists.length ? 100 : 0,
    '',
  ]);
  recTot.eachCell({ includeEmpty: true }, (c) => {
    c.font = { bold: true, color: { argb: ARGB.navy } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.emeraldSoft } };
    c.border = THIN_BORDER;
  });
  recTot.getCell(3).numFmt = '#,##0';
  recTot.getCell(3).alignment = { horizontal: 'right' };
  recTot.getCell(4).numFmt = currencyFmt;
  recTot.getCell(4).alignment = { horizontal: 'right' };
  recTot.getCell(5).numFmt = pctFmt;
  recTot.getCell(5).alignment = { horizontal: 'right' };

  // ==================== SHEET 2: TRANSACTION DETAILS ====================
  const s2 = workbook.addWorksheet('Transaction Details', {
    views: [{ state: 'frozen', ySplit: 4, showGridLines: true }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const s2Cols = [
    { header: 'Transaction ID', key: 'paymentNumber', width: 20 },
    { header: 'Invoice #', key: 'invoiceNumber', width: 19 },
    { header: 'Transaction Date & Time', key: 'collectedAt', width: 22 },
    { header: 'Patient Name', key: 'patient', width: 24 },
    { header: 'Patient ID', key: 'patientCode', width: 14 },
    { header: 'Receptionist Name', key: 'cashier', width: 22 },
    { header: 'Account', key: 'receptionistUsername', width: 16 },
    { header: 'Receptionist User ID', key: 'receptionistId', width: 26 },
    { header: 'Payment Type', key: 'category', width: 24 },
    { header: 'Payment Method', key: 'paymentMethod', width: 16 },
    { header: 'Status', key: 'status', width: 13 },
    { header: `Amount (${currency})`, key: 'amount', width: 18 },
  ];
  s2.columns = s2Cols.map((c) => ({ width: c.width }));

  styleBannerRow(
    s2,
    1,
    s2Cols.length,
    `${clinicName} — Transaction Details`,
    `Period: ${periodStr}   |   Receptionist: ${receptionistLabel}   |   Records: ${transactions.length}   |   Generated: ${generatedAtStr}`
  );
  s2.addRow([]);
  const txHeader = s2.addRow(s2Cols.map((c) => c.header));
  styleHeaderRow(txHeader, ARGB.navyMid);
  txHeader.getCell(12).alignment = { horizontal: 'right', vertical: 'middle' };

  transactions.forEach((tx, idx) => {
    const r = s2.addRow([
      tx.paymentNumber || '',
      tx.invoiceNumber || '',
      tx.collectedAt ? new Date(tx.collectedAt) : '',
      tx.patient || '',
      tx.patientCode || '',
      tx.cashier || '',
      tx.receptionistUsername ? `@${tx.receptionistUsername}` : '',
      tx.receptionistId || '',
      CATEGORY_LABELS[tx.category] || tx.category || '',
      tx.paymentMethod || '',
      tx.status || '',
      Number(tx.amount || 0),
    ]);
    r.height = 19;
    const bg = idx % 2 === 0 ? ARGB.white : ARGB.zebra;
    r.eachCell({ includeEmpty: true }, (c) => {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      c.border = THIN_BORDER;
      c.alignment = { vertical: 'middle' };
    });
    if (tx.collectedAt) r.getCell(3).numFmt = 'yyyy-mm-dd hh:mm AM/PM';
    const isRev = tx.status === 'REVERSED';
    r.getCell(11).font = { bold: true, color: { argb: isRev ? ARGB.rose : ARGB.emerald } };
    r.getCell(11).alignment = { vertical: 'middle', horizontal: 'center' };
    const amtCell = r.getCell(12);
    amtCell.numFmt = currencyFmt;
    amtCell.font = { bold: true, color: { argb: isRev ? ARGB.rose : ARGB.emerald } };
    amtCell.alignment = { vertical: 'middle', horizontal: 'right' };
  });

  const txTotRow = s2.addRow([
    'TOTAL COLLECTED (COMPLETED)',
    '',
    '',
    `${transactions.length} total transactions (${ov.paidTransactionsCount ?? 0} paid)`,
    '',
    '',
    '',
    '',
    '',
    '',
    'COMPLETED',
    Number(ov.totalCollectedRevenue || 0),
  ]);
  txTotRow.height = 22;
  txTotRow.eachCell({ includeEmpty: true }, (c) => {
    c.font = { bold: true, color: { argb: ARGB.navy } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.tealSoft } };
    c.border = THIN_BORDER;
    c.alignment = { vertical: 'middle' };
  });
  txTotRow.getCell(12).numFmt = currencyFmt;
  txTotRow.getCell(12).alignment = { vertical: 'middle', horizontal: 'right' };
  s2.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: Math.max(4, 4 + transactions.length), column: s2Cols.length },
  };

  // ==================== SHEET 3: RECEPTIONIST BREAKDOWN ====================
  const allMethodKeys = [
    ...new Set([
      ...methods.map((m) => m.method),
      ...receptionists.flatMap((r) => Object.keys(r.byMethod || {})),
    ]),
  ].sort();

  const s3Cols = [
    { header: 'Receptionist Name', width: 26 },
    { header: 'Username', width: 18 },
    { header: 'User ID', width: 26 },
    { header: 'Total Transactions', width: 16 },
    { header: 'Completed Tx', width: 14 },
    { header: 'Reversed Tx', width: 13 },
    { header: `Total Revenue (${currency})`, width: 20 },
    { header: '% Share', width: 12 },
    ...allMethodKeys.map((mk) => ({ header: `${mk} (${currency})`, width: 18 })),
  ];

  const s3 = workbook.addWorksheet('Receptionist Breakdown', {
    views: [{ state: 'frozen', ySplit: 4, showGridLines: true }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  s3.columns = s3Cols.map((c) => ({ width: c.width }));

  styleBannerRow(
    s3,
    1,
    s3Cols.length,
    `${clinicName} — Receptionist / Cashier Revenue Breakdown`,
    `Period: ${periodStr}   |   Filter: ${receptionistLabel}   |   Generated: ${generatedAtStr}`,
    ARGB.emerald
  );
  s3.addRow([]);
  const s3Hdr = s3.addRow(s3Cols.map((c) => c.header));
  styleHeaderRow(s3Hdr, ARGB.navy);

  receptionists.forEach((rec, idx) => {
    const r = s3.addRow([
      rec.receptionistName,
      rec.username ? `@${rec.username}` : '',
      rec.receptionistId,
      rec.totalTransactions,
      rec.completedCount,
      rec.reversedCount,
      Number(rec.totalRevenue || 0),
      Number(rec.sharePct || 0),
      ...allMethodKeys.map((mk) => Number(rec.byMethod?.[mk] || 0)),
    ]);
    r.height = 19;
    const bg = idx % 2 === 0 ? ARGB.white : ARGB.zebra;
    r.eachCell({ includeEmpty: true }, (c) => {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      c.border = THIN_BORDER;
      c.alignment = { vertical: 'middle' };
    });
    [4, 5, 6].forEach((ci) => {
      r.getCell(ci).numFmt = '#,##0';
      r.getCell(ci).alignment = { horizontal: 'right', vertical: 'middle' };
    });
    r.getCell(7).numFmt = currencyFmt;
    r.getCell(7).font = { bold: true, color: { argb: ARGB.emerald } };
    r.getCell(7).alignment = { horizontal: 'right', vertical: 'middle' };
    r.getCell(8).numFmt = pctFmt;
    r.getCell(8).alignment = { horizontal: 'right', vertical: 'middle' };
    allMethodKeys.forEach((_mk, mIdx) => {
      const cell = r.getCell(9 + mIdx);
      cell.numFmt = currencyFmt;
      cell.alignment = { horizontal: 'right', vertical: 'middle' };
    });
  });

  const s3Tot = s3.addRow([
    'GRAND TOTAL',
    `${receptionists.length} account(s)`,
    '',
    receptionists.reduce((s, r) => s + r.totalTransactions, 0),
    receptionists.reduce((s, r) => s + r.completedCount, 0),
    receptionists.reduce((s, r) => s + r.reversedCount, 0),
    Number(ov.totalCollectedRevenue || 0),
    receptionists.length ? 100 : 0,
    ...allMethodKeys.map((mk) =>
      roundMoney(receptionists.reduce((s, r) => s + Number(r.byMethod?.[mk] || 0), 0))
    ),
  ]);
  s3Tot.height = 22;
  s3Tot.eachCell({ includeEmpty: true }, (c) => {
    c.font = { bold: true, color: { argb: ARGB.navy } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ARGB.emeraldSoft } };
    c.border = THIN_BORDER;
    c.alignment = { vertical: 'middle' };
  });
  [4, 5, 6].forEach((ci) => {
    s3Tot.getCell(ci).numFmt = '#,##0';
    s3Tot.getCell(ci).alignment = { horizontal: 'right', vertical: 'middle' };
  });
  s3Tot.getCell(7).numFmt = currencyFmt;
  s3Tot.getCell(7).alignment = { horizontal: 'right', vertical: 'middle' };
  s3Tot.getCell(8).numFmt = pctFmt;
  s3Tot.getCell(8).alignment = { horizontal: 'right', vertical: 'middle' };
  allMethodKeys.forEach((_mk, mIdx) => {
    const cell = s3Tot.getCell(9 + mIdx);
    cell.numFmt = currencyFmt;
    cell.alignment = { horizontal: 'right', vertical: 'middle' };
  });

  s3.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: Math.max(4, 4 + receptionists.length), column: s3Cols.length },
  };

  return Buffer.from(await workbook.xlsx.writeBuffer());
};
