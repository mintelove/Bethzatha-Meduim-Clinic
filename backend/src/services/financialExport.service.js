import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import { getOfficialClinicLogoPath } from '../utils/clinicLogo.js';

// Harmonious Bethzatha Medium Clinic official report palette
const PALETTE = {
  navy: '#0B1F3A',
  navyMid: '#13315C',
  teal: '#0E7490',
  tealLight: '#E0F2FE',
  emerald: '#047857',
  emeraldSoft: '#ECFDF5',
  amber: '#B45309',
  amberSoft: '#FFFBEB',
  rose: '#BE123C',
  roseSoft: '#FFF1F2',
  slate: '#334155',
  muted: '#64748B',
  border: '#CBD5E1',
  zebra: '#F8FAFC',
  white: '#FFFFFF',
  indigo: '#4338CA',
  indigoSoft: '#EEF2FF',
};

const CATEGORY_LABELS = {
  REGISTRATION_CONSULTATION: 'Registration & Consultation',
  LABORATORY: 'Laboratory',
  ULTRASOUND: 'Ultrasound',
  PHARMACY: 'Clinic Pharmacy',
  PHARMACY_WALK_IN: 'Walk-In Pharmacy',
  MIXED: 'Mixed Services',
};

const CATEGORY_SHORT = {
  REGISTRATION_CONSULTATION: 'Reg. & Consult.',
  LABORATORY: 'Laboratory',
  ULTRASOUND: 'Ultrasound',
  PHARMACY: 'Clinic Pharmacy',
  PHARMACY_WALK_IN: 'Walk-In Pharm.',
  MIXED: 'Mixed Services',
};

const clipOneLine = (text, maxChars) => {
  const s = String(text ?? '');
  if (!maxChars || s.length <= maxChars) return s;
  return `${s.slice(0, Math.max(1, maxChars - 1))}…`;
};

const roundMoney = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;

const fmtMoney = (val, currency = 'ETB') =>
  `${Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;

const fmtNum = (val) =>
  Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const fmtDateTime = (d, tz = 'Africa/Addis_Ababa') => {
  if (!d) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(d));
  } catch {
    return new Date(d).toISOString().slice(0, 16).replace('T', ' ');
  }
};

const fmtPeriod = (dateWindow) => {
  if (!dateWindow?.startDate && !dateWindow?.endDate) return 'All Time';
  if (dateWindow.startDate === dateWindow.endDate) return dateWindow.startDate;
  return `${dateWindow.startDate || 'Start'} to ${dateWindow.endDate || 'Present'}`;
};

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

const drawRoundedRect = (doc, x, y, w, h, r, fill, stroke = null, strokeWidth = 0.75) => {
  doc.save();
  doc.roundedRect(x, y, w, h, r);
  if (fill && stroke) {
    doc.lineWidth(strokeWidth).fillAndStroke(fill, stroke);
  } else if (fill) {
    doc.fill(fill);
  } else if (stroke) {
    doc.lineWidth(strokeWidth).stroke(stroke);
  }
  doc.restore();
};

/**
 * Generates an executive, print-ready A4 Landscape PDF financial report
 * with the official Bethzatha Medium Clinic logo, KPI cards, payment method
 * breakdown, receptionist breakdown, repeating table headers, ETB formatting,
 * and Page X of Y footers.
 */
export const generateFinancialPdfBuffer = async (report) => {
  const clinic = report.clinicInfo || {};
  const clinicName = clinic.clinicNameEn || 'Bethzatha Medium Clinic';
  const currency = report.currency || clinic.currency || 'ETB';
  const tz = report.dateWindow?.timezone || clinic.timezone || 'Africa/Addis_Ababa';
  const generatedAtStr = fmtDateTime(new Date(), tz);
  const periodStr = fmtPeriod(report.dateWindow);
  const receptionistLabel = report.selectedReceptionist?.label || 'All Receptionists';
  const sectionLabel = report.section || 'ALL';
  const methodFilterLabel = report.filters?.paymentMethod && report.filters.paymentMethod !== 'ALL'
    ? report.filters.paymentMethod
    : 'All Methods';
  const statusFilterLabel = report.filters?.status && report.filters.status !== 'ALL'
    ? report.filters.status
    : 'All Statuses';

  const logoPath = getOfficialClinicLogoPath();
  const ov = report.overall || {};
  const transactions = ov.cashierTransactions || [];
  const methods = ov.summaryByMethod || [];
  const receptionists = ov.breakdownByReceptionist || [];
  const categories = ov.revenueByCategory || [];

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margins: { top: 28, bottom: 38, left: 32, right: 32 },
      bufferPages: true,
      info: {
        Title: `${clinicName} — Financial Report (${periodStr})`,
        Author: clinicName,
        Subject: `Financial Report — ${receptionistLabel}`,
      },
    });

    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width;
    const pageH = doc.page.height;
    const marginX = 32;
    const usableW = pageW - marginX * 2; // ~777.89 pt
    const maxBodyY = pageH - 46;

    // ---------- TOP OFFICIAL CLINIC BANNER ----------
    const bannerH = 74;
    drawRoundedRect(doc, marginX, 24, usableW, bannerH, 8, PALETTE.navy);
    // Teal bottom accent stripe on banner
    doc.rect(marginX + 8, 24 + bannerH - 4, usableW - 16, 4).fill(PALETTE.teal);

    // Official Logo inside crisp white rounded badge (never stretched/distorted)
    const logoBoxX = marginX + 14;
    const logoBoxY = 34;
    const logoBoxW = 70;
    const logoBoxH = 50;
    drawRoundedRect(doc, logoBoxX, logoBoxY, logoBoxW, logoBoxH, 6, PALETTE.white);
    if (logoPath) {
      try {
        doc.image(logoPath, logoBoxX + 5, logoBoxY + 4, {
          fit: [logoBoxW - 10, logoBoxH - 8],
          align: 'center',
          valign: 'center',
        });
      } catch {
        // Fallback text inside logo box
        doc.fillColor(PALETTE.navy).font('Helvetica-Bold').fontSize(8)
          .text('BMC', logoBoxX, logoBoxY + 19, { width: logoBoxW, align: 'center' });
      }
    }

    // Clinic name & contact details
    const titleX = logoBoxX + logoBoxW + 14;
    doc.fillColor(PALETTE.white).font('Helvetica-Bold').fontSize(15)
      .text(clinicName.toUpperCase(), titleX, 34, { width: 340, lineBreak: false });
    doc.fillColor('#93C5FD').font('Helvetica').fontSize(8.2)
      .text(
        [clinic.address, clinic.phone, clinic.email].filter(Boolean).join('  ·  ') ||
          'Clinical Care, Laboratory & Pharmacy Services',
        titleX,
        54,
        { width: 350, lineBreak: false }
      );
    doc.fillColor('#6EE7B7').font('Helvetica-Bold').fontSize(8.2)
      .text(`OFFICIAL FINANCIAL REPORT  ·  SECTION: ${sectionLabel}`, titleX, 69, {
        width: 350,
        lineBreak: false,
      });

    // Right metadata pill block inside banner
    const metaW = 285;
    const metaX = marginX + usableW - metaW - 12;
    drawRoundedRect(doc, metaX, 33, metaW, 52, 6, '#132C50', '#1E4A7A', 0.75);
    doc.fillColor('#CBD5E1').font('Helvetica-Bold').fontSize(7)
      .text('PERIOD:', metaX + 10, 40, { width: 64, lineBreak: false });
    doc.fillColor(PALETTE.white).font('Helvetica').fontSize(7.5)
      .text(`${periodStr} (${tz})`, metaX + 76, 40, { width: metaW - 84, lineBreak: false, ellipsis: true });

    doc.fillColor('#CBD5E1').font('Helvetica-Bold').fontSize(7)
      .text('RECEPTIONIST:', metaX + 10, 52, { width: 64, lineBreak: false });
    doc.fillColor('#6EE7B7').font('Helvetica-Bold').fontSize(7.5)
      .text(receptionistLabel, metaX + 76, 52, { width: metaW - 84, lineBreak: false, ellipsis: true });

    doc.fillColor('#CBD5E1').font('Helvetica-Bold').fontSize(7)
      .text('FILTERS:', metaX + 10, 64, { width: 64, lineBreak: false });
    doc.fillColor('#E2E8F0').font('Helvetica').fontSize(7.2)
      .text(`${methodFilterLabel} · ${statusFilterLabel} · Gen: ${generatedAtStr}`, metaX + 76, 64, {
        width: metaW - 84,
        lineBreak: false,
        ellipsis: true,
      });

    let y = 24 + bannerH + 12;

    // ---------- KPI SUMMARY CARDS ROW ----------
    const kpiGap = 8;
    const kpiW = (usableW - kpiGap * 4) / 5;
    const kpiH = 54;
    const kpiCards = [
      {
        label: 'TOTAL COLLECTED REVENUE',
        value: fmtMoney(ov.totalCollectedRevenue, currency),
        sub: `Invoiced: ${fmtMoney(ov.totalInvoicedAmount, currency)}`,
        bg: PALETTE.emeraldSoft,
        accent: PALETTE.emerald,
        border: '#A7F3D0',
      },
      {
        label: 'TOTAL TRANSACTIONS',
        value: String(ov.totalTransactions ?? 0),
        sub: `Paid: ${ov.paidTransactionsCount ?? 0}  ·  Reversed: ${ov.reversedTransactionsCount ?? 0}`,
        bg: PALETTE.tealLight,
        accent: PALETTE.navy,
        border: '#BAE6FD',
      },
      {
        label: 'PENDING / UNPAID',
        value: String(ov.pendingTransactionsCount ?? 0),
        sub: `Balance: ${fmtMoney(ov.pendingBalanceAmount, currency)}`,
        bg: PALETTE.amberSoft,
        accent: PALETTE.amber,
        border: '#FDE68A',
      },
      {
        label: 'REFUNDS / REVERSALS',
        value: fmtMoney(roundMoney((ov.refundsTotal || 0) + (ov.totalReversedAmount || 0)), currency),
        sub: `Refunds: ${ov.refundsCount ?? 0}  ·  Reversed Tx: ${ov.reversedTransactionsCount ?? 0}`,
        bg: PALETTE.roseSoft,
        accent: PALETTE.rose,
        border: '#FECDD3',
      },
      {
        label: 'ACTIVE COLLECTORS',
        value: String(receptionists.length),
        sub:
          report.selectedReceptionist?.id === 'ALL'
            ? 'All Receptionists View'
            : 'Filtered Single Account',
        bg: PALETTE.indigoSoft,
        accent: PALETTE.indigo,
        border: '#C7D2FE',
      },
    ];

    kpiCards.forEach((card, i) => {
      const cx = marginX + i * (kpiW + kpiGap);
      drawRoundedRect(doc, cx, y, kpiW, kpiH, 6, card.bg, card.border, 0.75);
      // Left accent bar
      doc.rect(cx, y + 6, 3.2, kpiH - 12).fill(card.accent);
      doc.fillColor(PALETTE.muted).font('Helvetica-Bold').fontSize(6.6)
        .text(card.label, cx + 9, y + 8, { width: kpiW - 14, lineBreak: false });
      doc.fillColor(card.accent).font('Helvetica-Bold').fontSize(12.2)
        .text(card.value, cx + 9, y + 20, { width: kpiW - 14, lineBreak: false, ellipsis: true });
      doc.fillColor(PALETTE.slate).font('Helvetica').fontSize(6.7)
        .text(card.sub, cx + 9, y + 38, { width: kpiW - 14, lineBreak: false, ellipsis: true });
    });

    y += kpiH + 12;

    // ---------- HELPER: COMPACT BREAKDOWN TABLES ----------
    const drawMiniTable = (x, startY, width, title, headerColor, cols, dataRows, totalRow = null) => {
      doc.fillColor(PALETTE.navy).font('Helvetica-Bold').fontSize(8.6)
        .text(title, x, startY, { width, lineBreak: false });
      let ty = startY + 13;

      // Header bar
      drawRoundedRect(doc, x, ty, width, 16, 2, headerColor);
      let cx = x;
      doc.fillColor(PALETTE.white).font('Helvetica-Bold').fontSize(6.8);
      cols.forEach((c) => {
        doc.text(c.label, cx + 5, ty + 4.8, {
          width: c.w - 10,
          align: c.align || 'left',
          lineBreak: false,
          ellipsis: true,
        });
        cx += c.w;
      });
      ty += 16;

      if (!dataRows.length) {
        drawRoundedRect(doc, x, ty, width, 18, 0, PALETTE.zebra, PALETTE.border, 0.4);
        doc.fillColor(PALETTE.muted).font('Helvetica-Oblique').fontSize(7)
          .text('No records for selected filters.', x + 6, ty + 5, { width: width - 12 });
        return ty + 20;
      }

      dataRows.forEach((row, idx) => {
        const bg = idx % 2 === 0 ? PALETTE.white : PALETTE.zebra;
        doc.rect(x, ty, width, 15).fillAndStroke(bg, '#E2E8F0');
        cx = x;
        doc.fillColor(PALETTE.slate).font('Helvetica').fontSize(6.9);
        cols.forEach((c) => {
          const maxChars = c.maxChars || Math.floor((c.w - 8) / 3.7);
          doc.text(clipOneLine(row[c.key] ?? '', maxChars), cx + 4, ty + 4.2, {
            width: c.w - 8,
            height: 9,
            align: c.align || 'left',
            lineBreak: false,
          });
          cx += c.w;
        });
        ty += 15;
      });

      if (totalRow) {
        doc.rect(x, ty, width, 16).fillAndStroke('#E2E8F0', PALETTE.border);
        cx = x;
        doc.fillColor(PALETTE.navy).font('Helvetica-Bold').fontSize(6.9);
        cols.forEach((c) => {
          doc.text(String(totalRow[c.key] ?? ''), cx + 4, ty + 4.6, {
            width: c.w - 8,
            height: 9,
            align: c.align || 'left',
            lineBreak: false,
          });
          cx += c.w;
        });
        ty += 16;
      }
      return ty;
    };

    // ---------- SIDE-BY-SIDE BREAKDOWNS (Payment Method | Category | Receptionist) ----------
    const gap = 10;
    const methodW = 204;
    const catW = 228;
    const recW = usableW - methodW - catW - gap * 2; // ~325.89 pt

    const methodEnd = drawMiniTable(
      marginX,
      y,
      methodW,
      'Revenue by Payment Method',
      PALETTE.teal,
      [
        { key: 'method', label: 'Method', w: 68, maxChars: 14 },
        { key: 'txCount', label: 'Tx', w: 26, align: 'right', maxChars: 6 },
        { key: 'amount', label: `Amount (${currency})`, w: 68, align: 'right', maxChars: 15 },
        { key: 'share', label: '%', w: 42, align: 'right', maxChars: 8 },
      ],
      methods.map((m) => ({
        method: m.method,
        txCount: m.txCount,
        amount: fmtNum(m.amount),
        share: `${Number(m.sharePct || 0).toFixed(1)}%`,
      })),
      {
        method: 'TOTAL',
        txCount: methods.reduce((s, m) => s + m.txCount, 0),
        amount: fmtNum(ov.totalCollectedRevenue),
        share: methods.length ? '100.0%' : '0.0%',
      }
    );

    const catEnd = drawMiniTable(
      marginX + methodW + gap,
      y,
      catW,
      'Revenue by Department / Category',
      PALETTE.navyMid,
      [
        { key: 'category', label: 'Category', w: 92, maxChars: 18 },
        { key: 'txCount', label: 'Tx', w: 26, align: 'right', maxChars: 6 },
        { key: 'amount', label: `Amount (${currency})`, w: 66, align: 'right', maxChars: 15 },
        { key: 'share', label: '%', w: 44, align: 'right', maxChars: 8 },
      ],
      categories.map((c) => ({
        category: CATEGORY_SHORT[c.category] || c.category,
        txCount: c.txCount,
        amount: fmtNum(c.amount),
        share: `${Number(c.sharePct || 0).toFixed(1)}%`,
      })),
      {
        category: 'TOTAL',
        txCount: categories.reduce((s, c) => s + c.txCount, 0),
        amount: fmtNum(ov.totalCollectedRevenue),
        share: categories.length ? '100.0%' : '0.0%',
      }
    );

    const recEnd = drawMiniTable(
      marginX + methodW + catW + gap * 2,
      y,
      recW,
      'Revenue by Receptionist / Cashier',
      PALETTE.emerald,
      [
        { key: 'name', label: 'Receptionist', w: 106, maxChars: 22 },
        { key: 'account', label: 'Account', w: 76, maxChars: 16 },
        { key: 'tx', label: 'Tx', w: 26, align: 'right', maxChars: 6 },
        { key: 'amount', label: `Revenue (${currency})`, w: 72, align: 'right', maxChars: 15 },
        { key: 'share', label: '%', w: recW - 280, align: 'right', maxChars: 8 },
      ],
      receptionists.slice(0, 8).map((r) => ({
        name: r.receptionistName,
        account: `@${r.username || 'staff'}`,
        tx: r.totalTransactions,
        amount: fmtNum(r.totalRevenue),
        share: `${Number(r.sharePct || 0).toFixed(1)}%`,
      })),
      {
        name: 'TOTAL',
        account: `${receptionists.length} accts`,
        tx: receptionists.reduce((s, r) => s + r.totalTransactions, 0),
        amount: fmtNum(ov.totalCollectedRevenue),
        share: receptionists.length ? '100.0%' : '0.0%',
      }
    );

    y = Math.max(methodEnd, catEnd, recEnd) + 14;

    // ---------- DETAILED TRANSACTION TABLE (WITH REPEATING HEADER) ----------
    const txCols = [
      { key: 'idx', label: '#', w: 22, align: 'center' },
      { key: 'paymentNumber', label: 'Transaction ID', w: 80 },
      { key: 'invoiceNumber', label: 'Invoice #', w: 74 },
      { key: 'collectedAt', label: 'Date & Time', w: 94 },
      { key: 'patient', label: 'Patient Name', w: 100 },
      { key: 'patientCode', label: 'Patient ID', w: 60 },
      { key: 'category', label: 'Payment Type', w: 82 },
      { key: 'paymentMethod', label: 'Method', w: 50 },
      { key: 'receptionist', label: 'Receptionist', w: 96 },
      { key: 'status', label: 'Status', w: 54, align: 'center' },
      { key: 'amount', label: `Amount (${currency})`, w: usableW - 712, align: 'right' },
    ];

    const drawTxSectionTitle = (ty) => {
      doc.fillColor(PALETTE.navy).font('Helvetica-Bold').fontSize(9.5)
        .text(
          `Detailed Transaction Ledger (${transactions.length} record${transactions.length === 1 ? '' : 's'})`,
          marginX,
          ty,
          { width: 420, lineBreak: false }
        );
      doc.fillColor(PALETTE.muted).font('Helvetica').fontSize(7.2)
        .text(`Attributed strictly by backend processor account · ${receptionistLabel}`, marginX + 420, ty + 1.5, {
          width: usableW - 420,
          align: 'right',
          lineBreak: false,
          ellipsis: true,
        });
      return ty + 15;
    };

    const drawTxHeader = (ty) => {
      doc.rect(marginX, ty, usableW, 20).fill(PALETTE.navy);
      let cx = marginX;
      doc.fillColor(PALETTE.white).font('Helvetica-Bold').fontSize(6.8);
      txCols.forEach((c) => {
        doc.text(c.label, cx + 4, ty + 6.5, {
          width: c.w - 8,
          align: c.align || 'left',
          lineBreak: false,
          ellipsis: true,
        });
        cx += c.w;
      });
      return ty + 20;
    };

    const drawContinuationBanner = () => {
      doc.rect(marginX, 20, usableW, 20).fill(PALETTE.navy);
      doc.fillColor(PALETTE.white).font('Helvetica-Bold').fontSize(8.5)
        .text(`${clinicName} — Financial Report (continued)`, marginX + 10, 26, { width: 400, lineBreak: false });
      doc.fillColor('#93C5FD').font('Helvetica').fontSize(7.5)
        .text(`${periodStr}  ·  ${receptionistLabel}`, marginX + 410, 26.5, {
          width: usableW - 420,
          align: 'right',
          lineBreak: false,
        });
      return 48;
    };

    if (y > maxBodyY - 56) {
      doc.addPage();
      y = drawContinuationBanner();
    }

    y = drawTxSectionTitle(y);
    y = drawTxHeader(y);

    if (!transactions.length) {
      doc.rect(marginX, y, usableW, 24).fillAndStroke(PALETTE.zebra, PALETTE.border);
      doc.fillColor(PALETTE.muted).font('Helvetica-Oblique').fontSize(8)
        .text('No financial transactions match the selected date range and filters.', marginX + 10, y + 8, {
          width: usableW - 20,
          align: 'center',
        });
      y += 26;
    } else {
      transactions.forEach((tx, idx) => {
        const rowH = 18;
        if (y + rowH > maxBodyY) {
          doc.addPage();
          y = drawContinuationBanner();
          y = drawTxHeader(y);
        }

        const bg = idx % 2 === 0 ? PALETTE.white : PALETTE.zebra;
        doc.rect(marginX, y, usableW, rowH).fillAndStroke(bg, '#E2E8F0');

        const isReversed = tx.status === 'REVERSED';
        const rowValues = {
          idx: String(idx + 1),
          paymentNumber: tx.paymentNumber || '—',
          invoiceNumber: tx.invoiceNumber || '—',
          collectedAt: fmtDateTime(tx.collectedAt, tz),
          patient: tx.patient || '—',
          patientCode: tx.patientCode || '—',
          category: CATEGORY_SHORT[tx.category] || tx.category || '—',
          paymentMethod: tx.paymentMethod || '—',
          receptionist: tx.cashier ? `${tx.cashier}` : '—',
          status: tx.status || '—',
          amount: fmtNum(tx.amount),
        };

        let cx = marginX;
        txCols.forEach((c) => {
          let color = PALETTE.slate;
          let font = 'Helvetica';
          if (c.key === 'paymentNumber') {
            color = PALETTE.navy;
            font = 'Helvetica-Bold';
          } else if (c.key === 'amount') {
            color = isReversed ? PALETTE.rose : PALETTE.emerald;
            font = 'Helvetica-Bold';
          } else if (c.key === 'status') {
            color = isReversed ? PALETTE.rose : PALETTE.emerald;
            font = 'Helvetica-Bold';
          }
          const maxChars = Math.floor((c.w - 6) / 3.4);
          doc.fillColor(color).font(font).fontSize(6.5)
            .text(clipOneLine(rowValues[c.key], maxChars), cx + 4, y + 5.6, {
              width: c.w - 8,
              height: 10,
              align: c.align || 'left',
              lineBreak: false,
            });
          cx += c.w;
        });

        y += rowH;
      });

      // Highlighted Grand Total Row
      if (y + 22 > maxBodyY) {
        doc.addPage();
        y = drawContinuationBanner();
      }
      doc.rect(marginX, y, usableW, 22).fillAndStroke('#E0F2FE', PALETTE.teal);
      doc.fillColor(PALETTE.navy).font('Helvetica-Bold').fontSize(7.8)
        .text(
          `GRAND TOTAL COLLECTED REVENUE (${ov.paidTransactionsCount ?? 0} Paid · ${ov.reversedTransactionsCount ?? 0} Reversed Excluded)`,
          marginX + 8,
          y + 7,
          { width: usableW - 140, lineBreak: false }
        );
      doc.fillColor(PALETTE.emerald).font('Helvetica-Bold').fontSize(9.2)
        .text(fmtMoney(ov.totalCollectedRevenue, currency), marginX + usableW - 140, y + 6.5, {
          width: 134,
          align: 'right',
          lineBreak: false,
        });
      y += 28;
    }

    // ---------- SIGNATURE / AUDIT BAR ----------
    if (y + 38 < maxBodyY) {
      y += 8;
      doc.moveTo(marginX, y + 18).lineTo(marginX + 180, y + 18).lineWidth(0.6).stroke(PALETTE.border);
      doc.fillColor(PALETTE.muted).font('Helvetica').fontSize(6.8)
        .text('Prepared By (Finance / Admin)', marginX, y + 21, { width: 180 });

      doc.moveTo(marginX + usableW - 180, y + 18).lineTo(marginX + usableW, y + 18).lineWidth(0.6).stroke(PALETTE.border);
      doc.fillColor(PALETTE.muted).font('Helvetica').fontSize(6.8)
        .text('Verified & Approved By (Clinic Director)', marginX + usableW - 180, y + 21, {
          width: 180,
          align: 'right',
        });
    }

    // ---------- FOOTERS WITH PAGE X OF Y ON EVERY PAGE (no overflow blank pages!) ----------
    const range = doc.bufferedPageRange();
    for (let p = 0; p < range.count; p++) {
      doc.switchToPage(range.start + p);
      const savedBottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      const footerY = pageH - 24;
      doc.moveTo(marginX, footerY - 6).lineTo(marginX + usableW, footerY - 6)
        .lineWidth(0.5).stroke(PALETTE.border);
      doc.fillColor(PALETTE.muted).font('Helvetica').fontSize(6.8)
        .text(
          `${clinicName}  ·  Official Financial Report  ·  Generated ${generatedAtStr} (${tz})`,
          marginX,
          footerY,
          { width: usableW - 105, height: 10, lineBreak: false }
        );
      doc.fillColor(PALETTE.navy).font('Helvetica-Bold').fontSize(7)
        .text(`Page ${p + 1} of ${range.count}`, marginX + usableW - 95, footerY, {
          width: 95,
          height: 10,
          align: 'right',
          lineBreak: false,
        });
      doc.page.margins.bottom = savedBottom;
    }

    doc.end();
  });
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

  // Embed official logo cleanly preserving aspect ratio (717x515 ≈ 1.39:1)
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
