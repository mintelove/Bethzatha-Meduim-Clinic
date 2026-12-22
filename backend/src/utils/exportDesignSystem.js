/**
 * Unified Bethzatha Medium Clinic Export Design System (PDFKit + ExcelJS)
 * Shared by ALL PDF and Excel exports across Admin, Laboratory, Radiology,
 * OPD, Reception/Cashier, Pharmacy/Store, Patient Cards, and Backup Reports.
 */

import { getOfficialClinicLogoPath } from './clinicLogo.js';

export const CLINIC_PDF_COLORS = Object.freeze({
  navy: '#0F2744',
  navyMid: '#1E3A5F',
  teal: '#0D9488',
  tealDark: '#0F766E',
  emerald: '#059669',
  emeraldBg: '#ECFDF5',
  softBlue: '#EFF6FF',
  softTeal: '#F0FDFA',
  lightGray: '#F8FAFC',
  border: '#CBD5E1',
  borderLight: '#E2E8F0',
  text: '#0F172A',
  textSecondary: '#334155',
  muted: '#64748B',
  amber: '#B45309',
  amberBg: '#FFFBEB',
  red: '#B91C1C',
  redBg: '#FEF2F2',
  white: '#FFFFFF',
});

export const CLINIC_EXCEL_COLORS = Object.freeze({
  navy: 'FF0F2744',
  teal: 'FF0D9488',
  amber: 'FFB45309',
  emerald: 'FF059669',
  slate: 'FF334155',
  zebra: 'FFF8FAFC',
  softBlue: 'FFEFF6FF',
  border: 'FFCBD5E1',
  white: 'FFFFFFFF',
  text: 'FF0F172A',
  muted: 'FF64748B',
});

export const getFlagPdfStyle = (flag) => {
  const f = String(flag || 'PENDING').toUpperCase();
  if (['NORMAL', 'NEGATIVE', 'NON_REACTIVE'].includes(f)) {
    return { color: CLINIC_PDF_COLORS.emerald, bg: CLINIC_PDF_COLORS.emeraldBg };
  }
  if (['LOW', 'INDETERMINATE', 'REFERENCE_RANGE_MISSING'].includes(f)) {
    return { color: CLINIC_PDF_COLORS.amber, bg: CLINIC_PDF_COLORS.amberBg };
  }
  if (['HIGH', 'CRITICAL', 'CRITICAL_HIGH', 'CRITICAL_LOW', 'ABNORMAL', 'POSITIVE', 'REACTIVE'].includes(f)) {
    return { color: CLINIC_PDF_COLORS.red, bg: CLINIC_PDF_COLORS.redBg };
  }
  return { color: CLINIC_PDF_COLORS.muted, bg: CLINIC_PDF_COLORS.lightGray };
};

export const ensurePdfSpace = (doc, neededHeight = 80, topY = 38) => {
  const bottomLimit = doc.page.height - doc.page.margins.bottom - 24;
  if (doc.y + neededHeight > bottomLimit) {
    doc.addPage();
    doc.y = topY;
    return true;
  }
  return false;
};

/**
 * Draws the official Bethzatha Medium Clinic header with high-resolution logo,
 * prominent deep-navy clinic name, teal report title, contact metadata, and accent bar.
 */
export const drawClinicPdfHeader = (
  doc,
  {
    clinicName = 'BETHZATHA MEDIUM CLINIC',
    address = '',
    phone = '',
    email = '',
    title = 'CLINIC REPORT',
    subtitle = '',
    metaRight = [],
    compact = false,
  } = {}
) => {
  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const usableW = right - left;
  const startY = doc.y;

  // Top accent strip
  doc.rect(left, startY, usableW, compact ? 3 : 4).fill(CLINIC_PDF_COLORS.navy);
  doc.rect(left + usableW * 0.65, startY, usableW * 0.35, compact ? 3 : 4).fill(CLINIC_PDF_COLORS.teal);

  const contentY = startY + (compact ? 8 : 11);
  const logoPath = getOfficialClinicLogoPath();
  let textX = left;
  const logoMaxW = compact ? 42 : 54;
  const logoMaxH = compact ? 34 : 44;

  if (logoPath) {
    try {
      doc.image(logoPath, left, contentY, { fit: [logoMaxW, logoMaxH] });
      textX = left + logoMaxW + 10;
    } catch {
      textX = left;
    }
  }

  const rightMetaW = metaRight.length > 0 ? Math.min(200, usableW * 0.36) : 0;
  const titleW = Math.max(120, right - textX - rightMetaW - (rightMetaW ? 8 : 0));

  doc
    .font('Helvetica-Bold')
    .fontSize(compact ? 12.5 : 15.5)
    .fillColor(CLINIC_PDF_COLORS.navy)
    .text(String(clinicName).toUpperCase(), textX, contentY, { width: titleW, lineBreak: false });

  doc
    .font('Helvetica-Bold')
    .fontSize(compact ? 8.5 : 10)
    .fillColor(CLINIC_PDF_COLORS.teal)
    .text(title, textX, contentY + (compact ? 15 : 19), { width: titleW });

  const contactLine = [address, phone ? `Tel: ${phone}` : '', email].filter(Boolean).join('  |  ');
  let leftBottomY = doc.y;
  if (contactLine) {
    doc
      .font('Helvetica')
      .fontSize(compact ? 6.8 : 7.8)
      .fillColor(CLINIC_PDF_COLORS.muted)
      .text(contactLine, textX, leftBottomY + 1, { width: titleW });
    leftBottomY = doc.y;
  }
  if (subtitle) {
    doc
      .font('Helvetica')
      .fontSize(compact ? 7.2 : 8)
      .fillColor(CLINIC_PDF_COLORS.textSecondary)
      .text(subtitle, textX, leftBottomY + 1, { width: titleW });
    leftBottomY = doc.y;
  }

  let rightBottomY = contentY;
  if (metaRight.length > 0) {
    const metaX = right - rightMetaW;
    doc.font('Helvetica').fontSize(compact ? 6.8 : 7.8);
    metaRight.forEach((line, i) => {
      doc
        .fillColor(i === 0 ? CLINIC_PDF_COLORS.navy : CLINIC_PDF_COLORS.textSecondary)
        .font(i === 0 ? 'Helvetica-Bold' : 'Helvetica')
        .text(String(line), metaX, rightBottomY, { width: rightMetaW, align: 'right' });
      rightBottomY = doc.y + 1;
    });
  }

  const nextY = Math.max(contentY + logoMaxH + 4, leftBottomY, rightBottomY) + (compact ? 4 : 6);
  doc
    .moveTo(left, nextY)
    .lineTo(right, nextY)
    .lineWidth(0.75)
    .strokeColor(CLINIC_PDF_COLORS.border)
    .stroke();
  doc.font('Helvetica').fillColor(CLINIC_PDF_COLORS.text);
  doc.y = nextY + (compact ? 6 : 10);
};

export const drawPdfSectionHeading = (doc, label, { accent = CLINIC_PDF_COLORS.teal, compact = false } = {}) => {
  const left = doc.page.margins.left;
  const usableW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  ensurePdfSpace(doc, compact ? 28 : 38);
  const y = doc.y;
  doc.rect(left, y + 1, 3.5, compact ? 11 : 13).fill(accent);
  doc
    .font('Helvetica-Bold')
    .fontSize(compact ? 9 : 10.5)
    .fillColor(CLINIC_PDF_COLORS.navy)
    .text(label, left + 9, y, { width: usableW - 9 });
  doc
    .moveTo(left, doc.y + 2)
    .lineTo(left + usableW, doc.y + 2)
    .lineWidth(0.5)
    .strokeColor(CLINIC_PDF_COLORS.borderLight)
    .stroke();
  doc.font('Helvetica').fillColor(CLINIC_PDF_COLORS.text);
  doc.y += compact ? 5 : 7;
};

/**
 * Draws a crisp multi-column rounded info box for patient/report/receipt metadata.
 */
export const drawPdfInfoCard = (
  doc,
  pairs = [],
  { columns = 2, bg = CLINIC_PDF_COLORS.softBlue, border = CLINIC_PDF_COLORS.border, fontSize = 8.4 } = {}
) => {
  const valid = pairs.filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '');
  if (valid.length === 0) return;

  const left = doc.page.margins.left;
  const usableW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const colW = (usableW - 18) / columns;
  const rowCount = Math.ceil(valid.length / columns);
  const rowH = fontSize + 7;
  const cardH = rowCount * rowH + 12;

  ensurePdfSpace(doc, cardH + 8);
  const startY = doc.y;
  doc
    .roundedRect(left, startY, usableW, cardH, 5)
    .fillAndStroke(bg, border);

  valid.forEach(([k, v], idx) => {
    const col = idx % columns;
    const row = Math.floor(idx / columns);
    const x = left + 9 + col * colW;
    const y = startY + 7 + row * rowH;
    doc
      .font('Helvetica-Bold')
      .fontSize(fontSize)
      .fillColor(CLINIC_PDF_COLORS.muted)
      .text(`${k}: `, x, y, { continued: true, width: colW - 8, lineBreak: false })
      .font('Helvetica-Bold')
      .fillColor(CLINIC_PDF_COLORS.text)
      .text(String(v), { width: colW - 8, ellipsis: true, lineBreak: false });
  });

  doc.font('Helvetica').fillColor(CLINIC_PDF_COLORS.text);
  doc.y = startY + cardH + 9;
};

/**
 * True proportional multi-page table with automatic page breaks, repeated header rows,
 * zebra striping, dynamic wrapped row heights, and optional per-row/per-cell styling.
 */
export const drawPdfTable = (
  doc,
  {
    columns = [],
    rows = [],
    headerBg = CLINIC_PDF_COLORS.navy,
    fontSize = 8,
    headerFontSize = 8,
    emptyMessage = 'No records found for the selected criteria.',
    getRowStyle = null,
    subRowRenderer = null,
  } = {}
) => {
  const left = doc.page.margins.left;
  const usableW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const totalRatio = columns.reduce((s, c) => s + (Number(c.flex) || 1), 0) || 1;
  const colWidths = columns.map((c) => ((Number(c.flex) || 1) / totalRatio) * usableW);

  const drawHeaderRow = (yPos) => {
    const headerH = 22;
    doc.rect(left, yPos, usableW, headerH).fill(headerBg);
    let x = left;
    doc.font('Helvetica-Bold').fontSize(headerFontSize).fillColor(CLINIC_PDF_COLORS.white);
    columns.forEach((col, i) => {
      doc.text(col.label, x + 5, yPos + 6.5, {
        width: Math.max(12, colWidths[i] - 10),
        align: col.align || 'left',
        ellipsis: true,
        lineBreak: false,
      });
      x += colWidths[i];
    });
    return yPos + headerH;
  };

  if (rows.length === 0) {
    ensurePdfSpace(doc, 46);
    let y = drawHeaderRow(doc.y);
    doc
      .rect(left, y, usableW, 24)
      .fillAndStroke(CLINIC_PDF_COLORS.lightGray, CLINIC_PDF_COLORS.borderLight);
    doc
      .font('Helvetica-Oblique')
      .fontSize(8.5)
      .fillColor(CLINIC_PDF_COLORS.muted)
      .text(emptyMessage, left + 8, y + 7, { width: usableW - 16, align: 'center' });
    doc.font('Helvetica').fillColor(CLINIC_PDF_COLORS.text);
    doc.y = y + 32;
    return;
  }

  ensurePdfSpace(doc, 48);
  let y = drawHeaderRow(doc.y);
  const bottomLimit = doc.page.height - doc.page.margins.bottom - 28;

  rows.forEach((row, rIdx) => {
    doc.font('Helvetica').fontSize(fontSize);
    let maxH = 14;
    columns.forEach((col, i) => {
      const txt = String(row[col.key] ?? '—');
      const h = doc.heightOfString(txt, { width: Math.max(12, colWidths[i] - 10) });
      if (h > maxH) maxH = h;
    });
    const rowH = Math.max(19, Math.ceil(maxH) + 8);

    if (y + rowH > bottomLimit) {
      doc.addPage();
      y = drawHeaderRow(doc.page.margins.top);
    }

    const customStyle = getRowStyle ? getRowStyle(row, rIdx) : null;
    const bg = customStyle?.bg || (rIdx % 2 === 1 ? CLINIC_PDF_COLORS.lightGray : CLINIC_PDF_COLORS.white);
    doc.rect(left, y, usableW, rowH).fill(bg);
    doc
      .moveTo(left, y + rowH)
      .lineTo(left + usableW, y + rowH)
      .lineWidth(0.45)
      .strokeColor(CLINIC_PDF_COLORS.borderLight)
      .stroke();

    let x = left;
    columns.forEach((col, i) => {
      const raw = row[col.key] ?? '—';
      const cellColor =
        (col.getColor && col.getColor(raw, row)) ||
        customStyle?.textColor ||
        CLINIC_PDF_COLORS.text;
      doc
        .font(col.bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(fontSize)
        .fillColor(cellColor)
        .text(String(raw), x + 5, y + 4.5, {
          width: Math.max(12, colWidths[i] - 10),
          align: col.align || 'left',
        });
      x += colWidths[i];
    });

    y += rowH;

    if (subRowRenderer) {
      doc.y = y;
      const nextY = subRowRenderer(row, y, { left, usableW, bottomLimit, redrawHeader: () => drawHeaderRow(doc.page.margins.top) });
      if (typeof nextY === 'number') {
        y = nextY;
      } else {
        y = doc.y;
      }
    }
  });

  doc.font('Helvetica').fillColor(CLINIC_PDF_COLORS.text);
  doc.y = y + 8;
};

/**
 * Attaches consistent branded footer + "Page X of Y" numbering to EVERY buffered page.
 * PDFDocument must be created with `{ bufferPages: true }`.
 */
export const attachPdfFooters = (
  doc,
  {
    clinicName = 'Bethzatha Medium Clinic',
    label = 'Official Clinic Report',
    showConfidential = false,
  } = {}
) => {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    doc.switchToPage(range.start + i);
    const left = doc.page.margins.left;
    const right = doc.page.width - doc.page.margins.right;
    const usableW = right - left;
    const footerY = doc.page.height - Math.max(22, doc.page.margins.bottom - 10);

    const prevBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;

    doc
      .moveTo(left, footerY - 5)
      .lineTo(right, footerY - 5)
      .lineWidth(0.5)
      .strokeColor(CLINIC_PDF_COLORS.border)
      .stroke();

    const parts = [clinicName, showConfidential ? 'Confidential Medical Record' : label, `Page ${i + 1} of ${range.count}`];
    doc
      .font('Helvetica')
      .fontSize(7.4)
      .fillColor(CLINIC_PDF_COLORS.muted)
      .text(parts.join('  |  '), left, footerY, {
        width: usableW,
        align: 'center',
        lineBreak: false,
      });

    doc.page.margins.bottom = prevBottom;
  }
};

/* -------------------------------------------------------------------------- */
/* EXCELJS SHARED STYLING HELPERS                                             */
/* -------------------------------------------------------------------------- */

export const sanitizeSheetName = (name, fallback = 'Report') =>
  String(name || fallback)
    .replace(/[*?:\\/[\]]/g, '-')
    .trim()
    .slice(0, 31) || fallback;

export const addClinicExcelBanner = (
  sheet,
  {
    clinicName = 'BETHZATHA MEDIUM CLINIC',
    title = 'Clinic Report',
    subtitle = '',
    colCount = 6,
    workbook = null,
    includeLogo = true,
  } = {}
) => {
  const safeCols = Math.max(3, colCount);
  const titleRow = sheet.addRow([String(clinicName).toUpperCase()]);
  titleRow.height = 28;
  titleRow.font = { bold: true, size: 14, color: { argb: CLINIC_EXCEL_COLORS.white } };
  titleRow.alignment = { vertical: 'middle', horizontal: 'left', indent: includeLogo ? 6 : 1 };
  sheet.mergeCells(titleRow.number, 1, titleRow.number, safeCols);
  for (let c = 1; c <= safeCols; c += 1) {
    sheet.getCell(titleRow.number, c).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: CLINIC_EXCEL_COLORS.navy },
    };
  }

  const subRow = sheet.addRow([title]);
  subRow.height = 20;
  subRow.font = { bold: true, size: 10.5, color: { argb: CLINIC_EXCEL_COLORS.white } };
  subRow.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sheet.mergeCells(subRow.number, 1, subRow.number, safeCols);
  for (let c = 1; c <= safeCols; c += 1) {
    sheet.getCell(subRow.number, c).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: CLINIC_EXCEL_COLORS.teal },
    };
  }

  if (subtitle) {
    const metaRow = sheet.addRow([subtitle]);
    metaRow.height = 17;
    metaRow.font = { italic: true, size: 9, color: { argb: CLINIC_EXCEL_COLORS.muted } };
    sheet.mergeCells(metaRow.number, 1, metaRow.number, safeCols);
  }

  if (includeLogo && workbook) {
    const logoPath = getOfficialClinicLogoPath();
    if (logoPath) {
      try {
        const imgId = workbook.addImage({ filename: logoPath, extension: 'png' });
        sheet.addImage(imgId, {
          tl: { col: 0.12, row: titleRow.number - 0.92 },
          ext: { width: 32, height: 26 },
        });
      } catch {
        // Skip logo gracefully if unsupported
      }
    }
  }

  sheet.addRow([]);
};

export const styleExcelHeaderAndFreeze = (sheet, headerRow, colCount, fillArgb = CLINIC_EXCEL_COLORS.navy) => {
  headerRow.height = 22;
  headerRow.font = { bold: true, size: 10, color: { argb: CLINIC_EXCEL_COLORS.white } };
  headerRow.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  for (let c = 1; c <= colCount; c += 1) {
    const cell = headerRow.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
    cell.border = {
      top: { style: 'thin', color: { argb: fillArgb } },
      bottom: { style: 'medium', color: { argb: CLINIC_EXCEL_COLORS.teal } },
      left: { style: 'thin', color: { argb: 'FF475569' } },
      right: { style: 'thin', color: { argb: 'FF475569' } },
    };
  }
  sheet.views = [{ state: 'frozen', ySplit: headerRow.number }];
  if (colCount > 0) {
    sheet.autoFilter = {
      from: { row: headerRow.number, column: 1 },
      to: { row: headerRow.number, column: colCount },
    };
  }
};

export const styleExcelDataRow = (row, rowIdx, columns = []) => {
  const isEven = rowIdx % 2 === 1;
  row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    const colDef = columns[colNumber - 1] || {};
    if (isEven) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: CLINIC_EXCEL_COLORS.zebra } };
    }
    cell.border = {
      top: { style: 'hair', color: { argb: CLINIC_EXCEL_COLORS.border } },
      bottom: { style: 'thin', color: { argb: CLINIC_EXCEL_COLORS.border } },
      left: { style: 'hair', color: { argb: CLINIC_EXCEL_COLORS.border } },
      right: { style: 'hair', color: { argb: CLINIC_EXCEL_COLORS.border } },
    };
    cell.font = { size: 9.5, color: { argb: CLINIC_EXCEL_COLORS.text } };
    if (colDef.numFmt) {
      cell.numFmt = colDef.numFmt;
      cell.alignment = { horizontal: 'right', vertical: 'middle' };
    } else {
      cell.alignment = { vertical: 'middle', wrapText: Boolean(colDef.wrap) };
    }
  });
};
