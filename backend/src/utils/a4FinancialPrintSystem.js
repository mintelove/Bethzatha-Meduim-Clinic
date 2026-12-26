/**
 * Shared A4 Financial & Profit Report PDF Printing Engine
 * Bethzatha Medium Clinic Management System
 *
 * Page-Size & Margin Specifications (ISO 216 A4):
 * - Portrait  (default): 210mm x 297mm (595.28 x 841.89 pt)
 *   Margins: top 34pt (12mm), bottom 46pt (16mm), left 34pt (12mm), right 34pt (12mm)
 *   Usable content width: 527.28 pt | Dedicated footer band: bottom 28pt
 * - Landscape (wide tables): 297mm x 210mm (841.89 x 595.28 pt)
 *   Margins: top 28pt (10mm), bottom 42pt (15mm), left 28pt (10mm), right 28pt (10mm)
 *   Usable content width: 785.89 pt | Dedicated footer band: bottom 26pt
 *
 * Accessible Ink-Saving Print Color Rules (WCAG AA >= 4.5:1 on white/soft pastel paper):
 * - Green  (#047857 on #ECFDF5): Income, revenue, profit gain, completed/paid transactions
 * - Red    (#B91C1C on #FEF2F2): Expenses, losses, refunds, reversed, overdue/liabilities
 * - Blue   (#1D4ED8 on #EFF6FF): General financial transactions, selling revenue, informational
 * - Orange (#C2410C on #FFF7ED): Pending payments, purchase cost / COGS, warnings, missing cost
 * - Purple (#6D28D9 on #F5F3FF): Profit summaries, gross margins, financial performance KPIs
 * - Gray   (#475569 on #F1F5F9): Cancelled, voided, inactive, break-even (0 ETB)
 */

import PDFDocument from 'pdfkit';
import { getOfficialClinicLogoPath } from './clinicLogo.js';

export const A4_PAGE_SPECS = Object.freeze({
  portrait: Object.freeze({
    layout: 'portrait',
    widthPt: 595.28,
    heightPt: 841.89,
    margins: Object.freeze({ top: 34, bottom: 46, left: 34, right: 34 }),
    footerOffsetPt: 26,
    headerCompact: false,
  }),
  landscape: Object.freeze({
    layout: 'landscape',
    widthPt: 841.89,
    heightPt: 595.28,
    margins: Object.freeze({ top: 28, bottom: 42, left: 28, right: 28 }),
    footerOffsetPt: 24,
    headerCompact: true,
  }),
});

export const A4_PRINT_COLORS = Object.freeze({
  // Ink-saving crisp light/white surfaces & charcoal text
  paper: '#FFFFFF',
  ink: '#0F172A',
  inkSecondary: '#334155',
  muted: '#64748B',
  navy: '#0F2744',
  border: '#CBD5E1',
  borderLight: '#E2E8F0',
  zebra: '#F8FAFC',
  tableHeaderBg: '#EFF6FF',
  tableHeaderBorder: '#1E3A5F',
  totalsBg: '#F1F5F9',

  // Semantic WCAG AA print tones (dark ink text on light pastel paper tint)
  tones: Object.freeze({
    green: Object.freeze({ text: '#047857', bg: '#ECFDF5', border: '#6EE7B7', bar: '#059669' }),
    red: Object.freeze({ text: '#B91C1C', bg: '#FEF2F2', border: '#FCA5A5', bar: '#DC2626' }),
    blue: Object.freeze({ text: '#1D4ED8', bg: '#EFF6FF', border: '#93C5FD', bar: '#2563EB' }),
    orange: Object.freeze({ text: '#C2410C', bg: '#FFF7ED', border: '#FDBA74', bar: '#EA580C' }),
    purple: Object.freeze({ text: '#6D28D9', bg: '#F5F3FF', border: '#C4B5FD', bar: '#7C3AED' }),
    gray: Object.freeze({ text: '#475569', bg: '#F1F5F9', border: '#CBD5E1', bar: '#64748B' }),
    navy: Object.freeze({ text: '#0F2744', bg: '#F8FAFC', border: '#94A3B8', bar: '#0F2744' }),
  }),
});

export const getPrintTone = (tone = 'blue') =>
  A4_PRINT_COLORS.tones[tone] || A4_PRINT_COLORS.tones.blue;

export const resolveOrientation = (requested, defaultLayout = 'portrait') => {
  const norm = String(requested || '').trim().toLowerCase();
  if (norm === 'portrait' || norm === 'landscape') return norm;
  return defaultLayout === 'landscape' ? 'landscape' : 'portrait';
};

export const fmtEtb = (val, currency = 'ETB') => {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  return `${Number(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
};

export const fmtNum = (val, decimals = 2) => {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  return Number(val).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

export const fmtSignedEtb = (val, currency = 'ETB') => {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const n = Number(val);
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
};

export const fmtClinicDateTime = (d, tz = 'Africa/Addis_Ababa') => {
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

export const fmtPeriodWindow = (dateWindow) => {
  if (!dateWindow) return 'All Time';
  if (!dateWindow.startDate && !dateWindow.endDate) return dateWindow.preset || 'All Time';
  if (dateWindow.startDate === dateWindow.endDate) return dateWindow.startDate;
  return `${dateWindow.startDate || 'Start'} to ${dateWindow.endDate || 'Present'}`;
};

export const getStatusTone = (status) => {
  const s = String(status || '').toUpperCase();
  if (['COMPLETED', 'PAID', 'PROFIT', 'ACTIVE', 'AVAILABLE', 'NORMAL'].includes(s)) return 'green';
  if (['REVERSED', 'REFUNDED', 'LOSS', 'OVERDUE', 'EXPIRED', 'CRITICAL', 'DAMAGED'].includes(s)) return 'red';
  if (['PENDING', 'PAYMENT_PENDING', 'PARTIALLY_PAID', 'PARTIALLY_REFUNDED', 'MISSING_COST', 'LOW_STOCK', 'NEAR_EXPIRY', 'UNPAID'].includes(s)) return 'orange';
  if (['CANCELLED', 'VOIDED', 'INACTIVE', 'DISCHARGED', 'ZERO_PROFIT', 'EXCLUDED', 'DEPLETED'].includes(s)) return 'gray';
  return 'blue';
};

const drawRoundedBox = (doc, x, y, w, h, r, fill, stroke = null, strokeWidth = 0.75) => {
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

export const getUsableBounds = (doc) => {
  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const top = doc.page.margins.top;
  const maxBodyY = doc.page.height - doc.page.margins.bottom - 10;
  return { left, right, top, usableW: right - left, maxBodyY };
};

export const ensureA4Space = (doc, neededH, onNewPage = null) => {
  const { maxBodyY, top } = getUsableBounds(doc);
  if (doc.y + neededH > maxBodyY) {
    doc.addPage();
    doc.y = top;
    if (typeof onNewPage === 'function') {
      onNewPage(doc);
    }
    return true;
  }
  return false;
};

/**
 * Creates a standardized ISO A4 PDFDocument and returns { doc, toBuffer, spec }.
 */
export const createA4PdfDocument = ({
  orientation = 'portrait',
  title = 'Financial Report',
  author = 'Bethzatha Medium Clinic',
  subject = 'Financial Report',
} = {}) => {
  const resolved = resolveOrientation(orientation, 'portrait');
  const spec = A4_PAGE_SPECS[resolved];

  const doc = new PDFDocument({
    size: 'A4',
    layout: spec.layout,
    margins: { ...spec.margins },
    bufferPages: true,
    info: { Title: title, Author: author, Subject: subject },
  });

  const chunks = [];
  const bufferPromise = new Promise((resolve, reject) => {
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  return {
    doc,
    spec,
    orientation: resolved,
    finalizeToBuffer: () => {
      doc.end();
      return bufferPromise;
    },
  };
};

/**
 * Draws the official ink-saving white-paper Bethzatha Medium Clinic A4 header.
 * Features the real clinic logo, clinic name, colored report title pill, period,
 * branch, filters, generation timestamp, and optional preparer.
 */
export const drawA4ClinicHeader = (
  doc,
  {
    clinicInfo = {},
    reportTitle = 'Financial Report',
    subtitle = '',
    dateWindow = null,
    branch = '',
    filtersSummary = '',
    generatedAt = new Date(),
    preparedBy = '',
    accentTone = 'green',
  } = {}
) => {
  const { left, right, usableW } = getUsableBounds(doc);
  const compact = doc.page.width > doc.page.height; // landscape uses compact vertical rhythm
  const clinicName = String(clinicInfo.clinicNameEn || 'Bethzatha Medium Clinic').trim();
  const tz = dateWindow?.timezone || clinicInfo.timezone || 'Africa/Addis_Ababa';
  const periodStr = fmtPeriodWindow(dateWindow);
  const generatedStr = fmtClinicDateTime(generatedAt, tz);
  const tone = getPrintTone(accentTone);

  const startY = doc.y;

  // Slim ink-saving top color bar (Navy + Semantic Accent)
  doc.rect(left, startY, usableW * 0.65, 3).fill(A4_PRINT_COLORS.navy);
  doc.rect(left + usableW * 0.65, startY, usableW * 0.35, 3).fill(tone.bar);

  const contentY = startY + 8;
  const logoPath = getOfficialClinicLogoPath();
  const logoW = compact ? 52 : 56;
  const logoH = compact ? 40 : 44;
  let textX = left;

  if (logoPath) {
    try {
      drawRoundedBox(doc, left, contentY, logoW + 6, logoH + 4, 4, A4_PRINT_COLORS.paper, A4_PRINT_COLORS.borderLight, 0.5);
      doc.image(logoPath, left + 3, contentY + 2, {
        fit: [logoW, logoH],
        align: 'center',
        valign: 'center',
      });
      textX = left + logoW + 14;
    } catch {
      textX = left;
    }
  }

  const metaW = compact ? Math.min(275, usableW * 0.36) : Math.min(205, usableW * 0.4);
  const titleW = Math.max(150, right - textX - metaW - 10);

  // Clinic Name
  doc
    .font('Helvetica-Bold')
    .fontSize(compact ? 13.5 : 14.5)
    .fillColor(A4_PRINT_COLORS.navy)
    .text(clinicName.toUpperCase(), textX, contentY, { width: titleW });

  // Report Title in semantic accent color
  doc
    .font('Helvetica-Bold')
    .fontSize(compact ? 9.8 : 10.5)
    .fillColor(tone.text)
    .text(reportTitle, textX, doc.y + 1, { width: titleW });

  // Clinic contact & subtitle
  const contactStr = [clinicInfo.address, clinicInfo.phone ? `Tel: ${clinicInfo.phone}` : '', clinicInfo.email]
    .filter(Boolean)
    .join('  ·  ');
  if (contactStr) {
    doc
      .font('Helvetica')
      .fontSize(7.4)
      .fillColor(A4_PRINT_COLORS.muted)
      .text(contactStr, textX, doc.y + 1.5, { width: titleW });
  }
  if (subtitle) {
    doc
      .font('Helvetica')
      .fontSize(7.6)
      .fillColor(A4_PRINT_COLORS.inkSecondary)
      .text(subtitle, textX, doc.y + 1, { width: titleW });
  }
  const leftEndY = Math.max(doc.y, contentY + logoH + 4);

  // Right-side ink-saving metadata card
  const metaRows = [
    ['Period', `${periodStr} (${tz})`],
    ...(branch ? [['Branch', branch]] : []),
    ...(filtersSummary ? [['Filters', filtersSummary]] : []),
    ['Generated', generatedStr],
    ...(preparedBy ? [['Prepared By', preparedBy]] : []),
  ];
  const metaX = right - metaW;
  const metaLineH = 10.2;
  const metaBoxH = Math.max(logoH + 4, metaRows.length * metaLineH + 10);
  drawRoundedBox(doc, metaX, contentY, metaW, metaBoxH, 5, A4_PRINT_COLORS.zebra, A4_PRINT_COLORS.border, 0.6);

  let my = contentY + 5;
  metaRows.forEach(([k, v], idx) => {
    doc
      .font('Helvetica-Bold')
      .fontSize(6.9)
      .fillColor(A4_PRINT_COLORS.muted)
      .text(`${k}: `, metaX + 7, my, { width: 48, lineBreak: false });
    doc
      .font(idx === 0 ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(7.1)
      .fillColor(idx === 0 ? A4_PRINT_COLORS.navy : A4_PRINT_COLORS.inkSecondary)
      .text(String(v), metaX + 54, my, { width: metaW - 60, lineBreak: false, ellipsis: true });
    my += metaLineH;
  });

  const dividerY = Math.max(leftEndY, contentY + metaBoxH) + 6;
  doc
    .moveTo(left, dividerY)
    .lineTo(right, dividerY)
    .lineWidth(0.9)
    .strokeColor(A4_PRINT_COLORS.border)
    .stroke();

  doc.font('Helvetica').fillColor(A4_PRINT_COLORS.ink);
  doc.y = dividerY + 9;
};

/**
 * Slim continuation header drawn automatically at the top of page 2+ during multi-page tables.
 */
export const drawA4ContinuationHeader = (doc, { clinicName = 'Bethzatha Medium Clinic', reportTitle = 'Financial Report', periodStr = '' } = {}) => {
  const { left, right, usableW } = getUsableBounds(doc);
  const y = doc.y;
  doc.rect(left, y, usableW, 2).fill(A4_PRINT_COLORS.navy);
  doc
    .font('Helvetica-Bold')
    .fontSize(7.8)
    .fillColor(A4_PRINT_COLORS.navy)
    .text(`${String(clinicName).toUpperCase()}  —  ${reportTitle} (Continued)`, left, y + 5, {
      width: usableW * 0.7,
      lineBreak: false,
      ellipsis: true,
    });
  if (periodStr) {
    doc
      .font('Helvetica')
      .fontSize(7.4)
      .fillColor(A4_PRINT_COLORS.muted)
      .text(`Period: ${periodStr}`, left + usableW * 0.7, y + 5, {
        width: usableW * 0.3,
        align: 'right',
        lineBreak: false,
      });
  }
  doc
    .moveTo(left, y + 17)
    .lineTo(right, y + 17)
    .lineWidth(0.5)
    .strokeColor(A4_PRINT_COLORS.border)
    .stroke();
  doc.y = y + 22;
};

/**
 * Draws a responsive ink-saving KPI summary grid that never clips or overflows
 * in either A4 Portrait or A4 Landscape.
 */
export const drawA4KpiSummaryGrid = (doc, cards = [], { maxPerRow } = {}) => {
  if (!Array.isArray(cards) || cards.length === 0) return;
  const { left, usableW } = getUsableBounds(doc);
  const isLandscape = doc.page.width > doc.page.height;
  const perRow = maxPerRow || (isLandscape ? Math.min(5, cards.length) : Math.min(3, cards.length));
  const gap = 7;
  const cardH = isLandscape ? 50 : 52;

  for (let start = 0; start < cards.length; start += perRow) {
    const rowCards = cards.slice(start, start + perRow);
    const cols = rowCards.length;
    const cardW = (usableW - gap * (cols - 1)) / cols;

    ensureA4Space(doc, cardH + 10);
    const y = doc.y;

    rowCards.forEach((card, i) => {
      const cx = left + i * (cardW + gap);
      const tone = getPrintTone(card.tone || 'blue');
      const isHighlight = Boolean(card.highlight);

      drawRoundedBox(
        doc,
        cx,
        y,
        cardW,
        cardH,
        5,
        tone.bg,
        tone.border,
        isHighlight ? 1.3 : 0.75
      );
      // Colored top accent bar inside card
      doc.rect(cx + 1, y + 1, cardW - 2, isHighlight ? 3.2 : 2.2).fill(tone.bar);

      doc
        .font('Helvetica-Bold')
        .fontSize(6.6)
        .fillColor(A4_PRINT_COLORS.muted)
        .text(String(card.label || '').toUpperCase(), cx + 7, y + 8, {
          width: cardW - 14,
          lineBreak: false,
          ellipsis: true,
        });

      const valStr = String(card.value ?? '—');
      const valFontSize =
        valStr.length > 20 ? 8.8 : valStr.length > 15 ? 9.8 : isHighlight ? 11.4 : 10.6;
      doc
        .font('Helvetica-Bold')
        .fontSize(valFontSize)
        .fillColor(tone.text)
        .text(valStr, cx + 7, y + 19, {
          width: cardW - 14,
          lineBreak: false,
          ellipsis: true,
        });

      if (card.sub) {
        doc
          .font('Helvetica')
          .fontSize(6.5)
          .fillColor(A4_PRINT_COLORS.inkSecondary)
          .text(String(card.sub), cx + 7, y + 36, {
            width: cardW - 14,
            lineBreak: false,
            ellipsis: true,
          });
      }
    });

    doc.y = y + cardH + 8;
  }
};

export const drawA4SectionTitle = (doc, title, { tone = 'blue', badge = '' } = {}) => {
  const { left, usableW } = getUsableBounds(doc);
  const t = getPrintTone(tone);
  ensureA4Space(doc, 48);
  const y = doc.y + 2;
  doc.rect(left, y, 3.5, 13).fill(t.bar);
  doc
    .font('Helvetica-Bold')
    .fontSize(9.5)
    .fillColor(A4_PRINT_COLORS.navy)
    .text(String(title), left + 9, y + 1, { width: usableW - (badge ? 120 : 12), lineBreak: false });

  if (badge) {
    doc
      .font('Helvetica-Bold')
      .fontSize(7.4)
      .fillColor(t.text)
      .text(String(badge), left + usableW - 115, y + 2.5, { width: 115, align: 'right', lineBreak: false });
  }

  doc
    .moveTo(left, y + 16)
    .lineTo(left + usableW, y + 16)
    .lineWidth(0.55)
    .strokeColor(A4_PRINT_COLORS.border)
    .stroke();
  doc.y = y + 21;
};

export const drawA4NoticeBanner = (doc, text, { tone = 'orange', boldPrefix = '' } = {}) => {
  const { left, usableW } = getUsableBounds(doc);
  const t = getPrintTone(tone);
  doc.font('Helvetica').fontSize(7.5);
  const fullText = boldPrefix ? `${boldPrefix} ${text}` : text;
  const textH = doc.heightOfString(fullText, { width: usableW - 18 });
  const boxH = Math.max(20, textH + 10);

  ensureA4Space(doc, boxH + 6);
  const y = doc.y;
  drawRoundedBox(doc, left, y, usableW, boxH, 4, t.bg, t.border, 0.75);
  doc.rect(left + 1, y + 1, 3, boxH - 2).fill(t.bar);

  if (boldPrefix) {
    doc
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .fillColor(t.text)
      .text(`${boldPrefix} `, left + 10, y + 5, { width: usableW - 18, continued: true })
      .font('Helvetica')
      .fillColor(A4_PRINT_COLORS.inkSecondary)
      .text(String(text));
  } else {
    doc
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .fillColor(t.text)
      .text(String(text), left + 10, y + 5, { width: usableW - 18 });
  }
  doc.y = y + boxH + 8;
};

/**
 * True multi-page, dynamic-height A4 financial table:
 * - Ink-saving light slate/blue header with bold deep-navy text & bottom border
 * - Automatically wraps long names/descriptions with zero clipping or overlap
 * - Repeats table header + slim continuation header on every new page
 * - Supports per-cell semantic tones (green/red/blue/orange/purple/gray) & badge styling
 * - Optional bold Grand Totals footer row
 */
export const drawA4TransactionTable = (
  doc,
  {
    columns = [],
    rows = [],
    emptyMessage = 'No records match the selected reporting criteria.',
    totalsRow = null,
    continuation = null,
    fontSize,
  } = {}
) => {
  const { left, usableW, maxBodyY, top } = getUsableBounds(doc);
  const isLandscape = doc.page.width > doc.page.height;
  const bodyFontSize = fontSize || (columns.length >= 10 ? (isLandscape ? 6.9 : 5.9) : isLandscape ? 7.6 : 7.2);
  const headerFontSize = Math.min(7.8, bodyFontSize + 0.35);

  const totalFlex = columns.reduce((s, c) => s + (Number(c.flex) || 1), 0) || 1;
  const colWidths = columns.map((c) => ((Number(c.flex) || 1) / totalFlex) * usableW);

  const drawHeader = () => {
    const headerH = 22;
    doc.rect(left, doc.y, usableW, headerH).fill(A4_PRINT_COLORS.tableHeaderBg);
    doc
      .moveTo(left, doc.y)
      .lineTo(left + usableW, doc.y)
      .lineWidth(0.75)
      .strokeColor(A4_PRINT_COLORS.border)
      .stroke();
    doc
      .moveTo(left, doc.y + headerH)
      .lineTo(left + usableW, doc.y + headerH)
      .lineWidth(1.3)
      .strokeColor(A4_PRINT_COLORS.tableHeaderBorder)
      .stroke();

    let x = left;
    doc.font('Helvetica-Bold').fontSize(headerFontSize).fillColor(A4_PRINT_COLORS.navy);
    columns.forEach((col, i) => {
      doc.text(String(col.label || ''), x + 4, doc.y + 6.5, {
        width: Math.max(12, colWidths[i] - 8),
        align: col.align || 'left',
        lineBreak: false,
        ellipsis: true,
      });
      x += colWidths[i];
    });
    doc.y += headerH;
  };

  const triggerPageBreak = () => {
    doc.addPage();
    doc.y = top;
    if (continuation) {
      drawA4ContinuationHeader(doc, continuation);
    }
    drawHeader();
  };

  // Ensure header + at least one row fit on current page
  if (doc.y + 44 > maxBodyY) {
    doc.addPage();
    doc.y = top;
    if (continuation) drawA4ContinuationHeader(doc, continuation);
  }
  drawHeader();

  if (!rows || rows.length === 0) {
    const emptyH = 28;
    doc.rect(left, doc.y, usableW, emptyH).fill(A4_PRINT_COLORS.zebra);
    doc
      .moveTo(left, doc.y + emptyH)
      .lineTo(left + usableW, doc.y + emptyH)
      .lineWidth(0.5)
      .strokeColor(A4_PRINT_COLORS.border)
      .stroke();
    doc
      .font('Helvetica-Oblique')
      .fontSize(8.2)
      .fillColor(A4_PRINT_COLORS.muted)
      .text(emptyMessage, left + 8, doc.y + 9, { width: usableW - 16, align: 'center' });
    doc.y += emptyH + 8;
    return;
  }

  rows.forEach((row, rIdx) => {
    // Measure wrapped height across all columns so long patient/drug names NEVER clip or overlap
    let maxTextH = bodyFontSize + 3;
    const resolvedCells = columns.map((col, cIdx) => {
      const rawVal = typeof col.render === 'function' ? col.render(row) : row[col.key];
      const cellObj =
        rawVal && typeof rawVal === 'object' && !Array.isArray(rawVal)
          ? rawVal
          : { text: rawVal ?? '—' };
      const text = String(cellObj.text ?? '—');
      const bold = Boolean(cellObj.bold ?? col.bold);
      const tone = cellObj.tone || (typeof col.getTone === 'function' ? col.getTone(row) : null);
      const isBadge = Boolean(cellObj.badge ?? col.badge);

      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bodyFontSize);
      const w = Math.max(12, colWidths[cIdx] - (isBadge ? 10 : 8));
      const h = doc.heightOfString(text, { width: w, lineGap: 1 });
      if (h > maxTextH) maxTextH = h;
      return { text, bold, tone, isBadge, w };
    });

    const rowH = Math.min(52, Math.max(19, Math.ceil(maxTextH) + 8));

    if (doc.y + rowH > maxBodyY) {
      triggerPageBreak();
    }

    const rowY = doc.y;
    const rowBg = row._rowTone
      ? getPrintTone(row._rowTone).bg
      : rIdx % 2 === 1
        ? A4_PRINT_COLORS.zebra
        : A4_PRINT_COLORS.paper;

    doc.rect(left, rowY, usableW, rowH).fill(rowBg);
    doc
      .moveTo(left, rowY + rowH)
      .lineTo(left + usableW, rowY + rowH)
      .lineWidth(0.45)
      .strokeColor(A4_PRINT_COLORS.borderLight)
      .stroke();

    let x = left;
    resolvedCells.forEach((cell, cIdx) => {
      const col = columns[cIdx];
      const toneStyle = cell.tone ? getPrintTone(cell.tone) : null;
      const textColor = toneStyle ? toneStyle.text : A4_PRINT_COLORS.ink;

      if (cell.isBadge && toneStyle) {
        const badgeH = Math.min(rowH - 5, 13.5);
        const badgeY = rowY + (rowH - badgeH) / 2;
        const badgeW = Math.max(14, colWidths[cIdx] - 6);
        drawRoundedBox(doc, x + 3, badgeY, badgeW, badgeH, 3, toneStyle.bg, toneStyle.border, 0.55);
        doc
          .font('Helvetica-Bold')
          .fontSize(Math.max(5.8, bodyFontSize - 0.35))
          .fillColor(toneStyle.text)
          .text(cell.text, x + 5, badgeY + 2.4, {
            width: badgeW - 4,
            align: 'center',
            lineBreak: false,
            ellipsis: true,
          });
      } else {
        doc
          .font(cell.bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(bodyFontSize)
          .fillColor(textColor)
          .text(cell.text, x + 4, rowY + 4.5, {
            width: cell.w,
            align: col.align || 'left',
            lineGap: 1,
            height: rowH - 6,
            ellipsis: true,
          });
      }
      x += colWidths[cIdx];
    });

    doc.y = rowY + rowH;
  });

  // Optional Bold Grand Totals Footer Row
  if (totalsRow) {
    const totalsH = 23;
    if (doc.y + totalsH + 4 > maxBodyY) {
      triggerPageBreak();
    }
    const ty = doc.y + 2;
    doc.rect(left, ty, usableW, totalsH).fill(A4_PRINT_COLORS.totalsBg);
    doc
      .moveTo(left, ty)
      .lineTo(left + usableW, ty)
      .lineWidth(1.2)
      .strokeColor(A4_PRINT_COLORS.navy)
      .stroke();
    doc
      .moveTo(left, ty + totalsH)
      .lineTo(left + usableW, ty + totalsH)
      .lineWidth(1.2)
      .strokeColor(A4_PRINT_COLORS.navy)
      .stroke();

    let x = left;
    columns.forEach((col, cIdx) => {
      const val = totalsRow[col.key];
      if (val !== undefined && val !== null && val !== '') {
        const obj = typeof val === 'object' ? val : { text: String(val) };
        const tStyle = obj.tone ? getPrintTone(obj.tone) : null;
        doc
          .font('Helvetica-Bold')
          .fontSize(Math.min(8, bodyFontSize + 0.45))
          .fillColor(tStyle ? tStyle.text : A4_PRINT_COLORS.navy)
          .text(String(obj.text ?? ''), x + 4, ty + 7, {
            width: Math.max(12, colWidths[cIdx] - 8),
            align: col.align || 'left',
            lineBreak: false,
            ellipsis: true,
          });
      }
      x += colWidths[cIdx];
    });
    doc.y = ty + totalsH + 8;
  } else {
    doc.y += 8;
  }
};

/**
 * Stamps standardized non-overlapping A4 footer with Page X of Y on every page.
 * Example: "Bethzatha Medium Clinic  |  Profit Gain from Drug Stock  |  Page 1 of 3"
 */
export const attachA4Footers = (
  doc,
  {
    clinicName = 'Bethzatha Medium Clinic',
    reportTitle = 'Financial Report',
    generatedAt = new Date(),
    timezone = 'Africa/Addis_Ababa',
    preparedBy = '',
  } = {}
) => {
  const range = doc.bufferedPageRange();
  const totalPages = range.count;
  const genStr = fmtClinicDateTime(generatedAt, timezone);

  for (let i = 0; i < totalPages; i += 1) {
    doc.switchToPage(range.start + i);
    const savedBottom = doc.page.margins.bottom;
    const left = doc.page.margins.left;
    const right = doc.page.width - doc.page.margins.right;
    const usableW = right - left;
    const footerLineY = doc.page.height - savedBottom + 8;
    const footerTextY = footerLineY + 5;

    // Temporarily zero bottom margin so PDFKit never spawns blank overflow pages while stamping footers
    doc.page.margins.bottom = 0;

    doc
      .moveTo(left, footerLineY)
      .lineTo(right, footerLineY)
      .lineWidth(0.6)
      .strokeColor(A4_PRINT_COLORS.border)
      .stroke();

    const leftParts = [clinicName, reportTitle, `Generated: ${genStr}`];
    if (preparedBy) leftParts.push(`Prepared by: ${preparedBy}`);

    doc
      .font('Helvetica')
      .fontSize(6.9)
      .fillColor(A4_PRINT_COLORS.muted)
      .text(leftParts.join('  |  '), left, footerTextY, {
        width: usableW - 82,
        height: 10,
        lineBreak: false,
        ellipsis: true,
      });

    doc
      .font('Helvetica-Bold')
      .fontSize(7.2)
      .fillColor(A4_PRINT_COLORS.navy)
      .text(`Page ${i + 1} of ${totalPages}`, right - 78, footerTextY, {
        width: 78,
        height: 10,
        align: 'right',
        lineBreak: false,
      });

    doc.page.margins.bottom = savedBottom;
  }
};
