import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { ROLES } from '../config/constants.js';
import {
  CLINIC_EXCEL_COLORS,
  CLINIC_PDF_COLORS,
  addClinicExcelBanner,
  attachPdfFooters,
  drawClinicPdfHeader,
  drawPdfInfoCard,
  drawPdfSectionHeading,
  sanitizeSheetName,
  styleExcelDataRow,
  styleExcelHeaderAndFreeze,
} from '../utils/exportDesignSystem.js';
import { getOrCreateGlobalSettings } from '../models/Setting.js';
import User from '../models/User.js';
import Patient from '../models/Patient.js';
import Consultation from '../models/Consultation.js';
import Payment from '../models/Payment.js';
import Invoice from '../models/Invoice.js';
import LaboratoryRequest from '../models/LaboratoryRequest.js';
import UltrasoundRequest from '../models/UltrasoundRequest.js';
import UltrasoundReport from '../models/UltrasoundReport.js';
import Medicine from '../models/Medicine.js';
import InventoryBatch from '../models/InventoryBatch.js';
import Purchase from '../models/Purchase.js';
import Appointment from '../models/Appointment.js';
import AuditLog from '../models/AuditLog.js';

const addSheetWithRows = (
  wb,
  { name, title, subtitle, clinicName, columns, rows, color = CLINIC_EXCEL_COLORS.teal, includeLogo = false }
) => {
  const sheet = wb.addWorksheet(sanitizeSheetName(name, 'Sheet'), {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  sheet.columns = columns.map((c) => ({ width: c.width || 16 }));

  addClinicExcelBanner(sheet, {
    clinicName,
    title: title || name,
    subtitle,
    colCount: columns.length,
    workbook: wb,
    includeLogo,
  });

  const headerRow = sheet.addRow(columns.map((c) => c.header));
  styleExcelHeaderAndFreeze(sheet, headerRow, columns.length, color);

  rows.forEach((r, idx) => {
    const vals = columns.map((c) => r[c.key] ?? '');
    const er = sheet.addRow(vals);
    er.height = 19;
    styleExcelDataRow(er, idx, columns);
  });

  sheet.autoFilter = {
    from: { row: headerRow.number, column: 1 },
    to: { row: Math.max(headerRow.number, headerRow.number + rows.length), column: Math.max(1, columns.length) },
  };
  return sheet;
};

export const generateExcelBackupBuffer = async ({ viewerRole = ROLES.SYSTEM_ADMIN } = {}) => {
  const exportedAt = new Date().toISOString();
  const viewerIsDev = viewerRole === ROLES.DEVELOPER;
  const userQuery = viewerIsDev ? {} : { role: { $ne: ROLES.DEVELOPER } };
  const auditQuery = viewerIsDev ? {} : { actorRole: { $ne: ROLES.DEVELOPER } };
  const [
    settings,
    users,
    patients,
    consultations,
    payments,
    invoices,
    labReqs,
    usReqs,
    usReports,
    medicines,
    batches,
    purchases,
    appointments,
    auditCount,
  ] = await Promise.all([
    getOrCreateGlobalSettings(),
    User.find(userQuery).select('username displayName role department isActive mustChangePassword lastLoginAt createdAt').lean(),
    Patient.find({}).lean(),
    Consultation.find({}).populate('patientId', 'patientCode fullName').lean(),
    Payment.find({}).populate('patientId', 'patientCode fullName').populate('invoiceId', 'invoiceNumber invoiceCategory').lean(),
    Invoice.find({}).lean(),
    LaboratoryRequest.find({}).populate('patientId', 'patientCode fullName').lean(),
    UltrasoundRequest.find({}).populate('patientId', 'patientCode fullName').lean(),
    UltrasoundReport.find({}).populate('patientId', 'patientCode fullName').lean(),
    Medicine.find({}).populate('categoryId', 'nameEn').lean(),
    InventoryBatch.find({}).populate('medicineId', 'medicineName genericName').lean(),
    Purchase.find({}).populate('supplierId', 'name').lean(),
    Appointment.find({}).populate('patientId', 'patientCode fullName').lean(),
    AuditLog.countDocuments(auditQuery),
  ]);

  const clinicName = settings.clinicNameEn || 'Bethzatha Medium Clinic';
  const subtitle = `Database Backup Workbook (Read-Only Export)  |  Exported (UTC): ${exportedAt}`;
  const wb = new ExcelJS.Workbook();
  wb.creator = clinicName;
  wb.created = new Date();

  addSheetWithRows(wb, {
    name: 'Summary',
    title: 'Database Backup Summary',
    subtitle,
    clinicName,
    includeLogo: true,
    color: CLINIC_EXCEL_COLORS.navy,
    columns: [
      { header: 'Metric / Collection', key: 'metric', width: 36 },
      { header: 'Count / Value', key: 'value', width: 28 },
      { header: 'Exported At (UTC)', key: 'exportedAt', width: 28 },
    ],
    rows: [
      { metric: 'Clinic Name', value: clinicName, exportedAt },
      { metric: 'Users (password hashes excluded)', value: users.length, exportedAt },
      { metric: 'Patients', value: patients.length, exportedAt },
      { metric: 'Consultations (Patient History)', value: consultations.length, exportedAt },
      { metric: 'Invoices', value: invoices.length, exportedAt },
      { metric: 'Payments (Financial Transactions)', value: payments.length, exportedAt },
      { metric: 'Laboratory Requests', value: labReqs.length, exportedAt },
      { metric: 'Ultrasound Requests / Reports', value: `${usReqs.length} / ${usReports.length}`, exportedAt },
      { metric: 'Medicines / Stock Batches', value: `${medicines.length} / ${batches.length}`, exportedAt },
      { metric: 'Purchases / Expenses', value: purchases.length, exportedAt },
      { metric: 'Appointments', value: appointments.length, exportedAt },
      { metric: 'Immutable Audit Entries', value: auditCount, exportedAt },
    ],
  });

  addSheetWithRows(wb, {
    name: 'Users',
    title: 'Staff & User Accounts (Passwords Excluded)',
    subtitle,
    clinicName,
    columns: [
      { header: 'User ID', key: 'id', width: 26 },
      { header: 'Username', key: 'username', width: 20 },
      { header: 'Display Name', key: 'displayName', width: 24 },
      { header: 'Role', key: 'role', width: 18 },
      { header: 'Department', key: 'department', width: 20 },
      { header: 'Active', key: 'isActive', width: 10 },
      { header: 'Last Login', key: 'lastLoginAt', width: 24 },
      { header: 'Created At', key: 'createdAt', width: 24 },
    ],
    rows: users.map((u) => ({
      id: String(u._id),
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      department: u.department || '',
      isActive: u.isActive ? 'YES' : 'NO',
      lastLoginAt: u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : '',
      createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : '',
    })),
  });

  addSheetWithRows(wb, {
    name: 'Patients',
    title: 'Registered Patients',
    subtitle,
    clinicName,
    columns: [
      { header: 'Patient ObjectId', key: 'id', width: 26 },
      { header: 'Patient Code', key: 'code', width: 18 },
      { header: 'Full Name', key: 'fullName', width: 26 },
      { header: 'Sex', key: 'sex', width: 10 },
      { header: 'Age (Yrs)', key: 'ageYears', width: 10, numFmt: '#,##0' },
      { header: 'Phone', key: 'phone', width: 18 },
      { header: 'Address', key: 'address', width: 22 },
      { header: 'Registered At', key: 'createdAt', width: 24 },
    ],
    rows: patients.map((p) => ({
      id: String(p._id),
      code: p.patientCode || '',
      fullName: p.fullName || '',
      sex: p.sex || '',
      ageYears: p.ageYears ?? '',
      phone: p.phone || '',
      address: p.address || '',
      createdAt: p.createdAt ? new Date(p.createdAt).toISOString() : '',
    })),
  });

  addSheetWithRows(wb, {
    name: 'Patient History',
    title: 'OPD Consultations & Clinical History',
    subtitle,
    clinicName,
    columns: [
      { header: 'Consultation ID', key: 'id', width: 26 },
      { header: 'Patient Code', key: 'patientCode', width: 18 },
      { header: 'Patient Name', key: 'patientName', width: 24 },
      { header: 'Visit ID', key: 'visitId', width: 26 },
      { header: 'Chief Complaint', key: 'complaint', width: 32, wrap: true },
      { header: 'Assessment', key: 'assessment', width: 32, wrap: true },
      { header: 'Status', key: 'status', width: 14 },
      { header: 'Created At', key: 'createdAt', width: 24 },
    ],
    rows: consultations.map((c) => ({
      id: String(c._id),
      patientCode: c.patientId?.patientCode || '',
      patientName: c.patientId?.fullName || '',
      visitId: String(c.visitId || ''),
      complaint: c.chiefComplaint || '',
      assessment: c.assessment || c.plan || '',
      status: c.status || '',
      createdAt: c.createdAt ? new Date(c.createdAt).toISOString() : '',
    })),
  });

  addSheetWithRows(wb, {
    name: 'Financial Transactions',
    title: 'Financial Transactions & Payments',
    subtitle,
    clinicName,
    color: CLINIC_EXCEL_COLORS.amber,
    columns: [
      { header: 'Payment ID', key: 'id', width: 26 },
      { header: 'Payment #', key: 'paymentNumber', width: 20 },
      { header: 'Invoice #', key: 'invoiceNumber', width: 20 },
      { header: 'Category', key: 'category', width: 24 },
      { header: 'Patient Code', key: 'patientCode', width: 18 },
      { header: 'Method', key: 'method', width: 14 },
      { header: `Amount (${settings.currency || 'ETB'})`, key: 'amount', width: 16, numFmt: '#,##0.00' },
      { header: 'Status', key: 'status', width: 14 },
      { header: 'Collected At', key: 'collectedAt', width: 24 },
    ],
    rows: payments.map((p) => ({
      id: String(p._id),
      paymentNumber: p.paymentNumber || '',
      invoiceNumber: p.invoiceId?.invoiceNumber || '',
      category: p.invoiceId?.invoiceCategory || '',
      patientCode: p.patientId?.patientCode || 'WALK-IN',
      method: p.paymentMethod || '',
      amount: Number(p.amount || 0),
      status: p.status || '',
      collectedAt: p.collectedAt ? new Date(p.collectedAt).toISOString() : '',
    })),
  });

  addSheetWithRows(wb, {
    name: 'Laboratory Records',
    title: 'Laboratory Investigation Requests',
    subtitle,
    clinicName,
    columns: [
      { header: 'Request ID', key: 'id', width: 26 },
      { header: 'Request #', key: 'requestNumber', width: 20 },
      { header: 'Patient Code', key: 'patientCode', width: 18 },
      { header: 'Patient Name', key: 'patientName', width: 24 },
      { header: 'Payment Status', key: 'paymentStatus', width: 16 },
      { header: 'Workflow Status', key: 'workflowStatus', width: 18 },
      { header: 'Created At', key: 'createdAt', width: 24 },
    ],
    rows: labReqs.map((r) => ({
      id: String(r._id),
      requestNumber: r.requestNumber || '',
      patientCode: r.patientId?.patientCode || '',
      patientName: r.patientId?.fullName || '',
      paymentStatus: r.paymentStatus || '',
      workflowStatus: r.workflowStatus || '',
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : '',
    })),
  });

  addSheetWithRows(wb, {
    name: 'Radiology Records',
    title: 'Ultrasound & Radiology Records',
    subtitle,
    clinicName,
    columns: [
      { header: 'Record ID', key: 'id', width: 26 },
      { header: 'Type', key: 'type', width: 16 },
      { header: 'Request / Exam', key: 'exam', width: 28 },
      { header: 'Patient Code', key: 'patientCode', width: 18 },
      { header: 'Status', key: 'status', width: 18 },
      { header: 'Date', key: 'date', width: 24 },
    ],
    rows: [
      ...usReqs.map((u) => ({
        id: String(u._id),
        type: 'US_REQUEST',
        exam: `${u.requestNumber || ''} · ${u.examinationType || ''}`,
        patientCode: u.patientId?.patientCode || '',
        status: u.status || '',
        date: u.createdAt ? new Date(u.createdAt).toISOString() : '',
      })),
      ...usReports.map((r) => ({
        id: String(r._id),
        type: 'US_REPORT',
        exam: r.examinationType || '',
        patientCode: r.patientId?.patientCode || '',
        status: r.status || 'FINALIZED',
        date: r.createdAt ? new Date(r.createdAt).toISOString() : '',
      })),
    ],
  });

  addSheetWithRows(wb, {
    name: 'Medical Stock',
    title: 'Pharmacy Inventory Batches',
    subtitle,
    clinicName,
    columns: [
      { header: 'Batch ID', key: 'id', width: 26 },
      { header: 'Medicine', key: 'medicine', width: 28 },
      { header: 'Batch #', key: 'batchNumber', width: 18 },
      { header: 'Initial Qty', key: 'initialQty', width: 12, numFmt: '#,##0' },
      { header: 'Remaining Qty', key: 'remainingQty', width: 14, numFmt: '#,##0' },
      { header: `Unit Cost (${settings.currency || 'ETB'})`, key: 'unitCost', width: 16, numFmt: '#,##0.00' },
      { header: 'Expiry Date', key: 'expiryDate', width: 16 },
      { header: 'Status', key: 'status', width: 14 },
    ],
    rows: batches.map((b) => ({
      id: String(b._id),
      medicine: b.medicineId?.medicineName || b.medicineId?.genericName || '',
      batchNumber: b.batchNumber || '',
      initialQty: Number(b.initialQuantity || 0),
      remainingQty: Number(b.remainingQuantity || 0),
      unitCost: Number(b.unitCost || 0),
      expiryDate: b.expiryDate ? new Date(b.expiryDate).toISOString().slice(0, 10) : 'UNVERIFIED',
      status: b.status || '',
    })),
  });

  addSheetWithRows(wb, {
    name: 'Expenses & Purchases',
    title: 'Stock Purchases & Expenses',
    subtitle,
    clinicName,
    color: CLINIC_EXCEL_COLORS.amber,
    columns: [
      { header: 'Purchase ID', key: 'id', width: 26 },
      { header: 'Purchase #', key: 'purchaseNumber', width: 20 },
      { header: 'Supplier', key: 'supplier', width: 26 },
      { header: `Total Cost (${settings.currency || 'ETB'})`, key: 'totalCost', width: 16, numFmt: '#,##0.00' },
      { header: 'Date', key: 'date', width: 24 },
    ],
    rows: purchases.map((p) => ({
      id: String(p._id),
      purchaseNumber: p.purchaseNumber || '',
      supplier: p.supplierId?.name || '',
      totalCost: Number(p.totalAmount ?? p.totalCost ?? 0),
      date: p.purchaseDate ? new Date(p.purchaseDate).toISOString() : (p.createdAt ? new Date(p.createdAt).toISOString() : ''),
    })),
  });

  addSheetWithRows(wb, {
    name: 'Appointments',
    title: 'Patient Appointments',
    subtitle,
    clinicName,
    columns: [
      { header: 'Appointment ID', key: 'id', width: 26 },
      { header: 'Patient Code', key: 'patientCode', width: 18 },
      { header: 'Patient Name', key: 'patientName', width: 24 },
      { header: 'Scheduled Date', key: 'date', width: 20 },
      { header: 'Status', key: 'status', width: 16 },
      { header: 'Reason', key: 'reason', width: 32, wrap: true },
    ],
    rows: appointments.map((a) => ({
      id: String(a._id),
      patientCode: a.patientId?.patientCode || '',
      patientName: a.patientId?.fullName || '',
      date: a.appointmentDate ? new Date(a.appointmentDate).toISOString().slice(0, 10) : '',
      status: a.status || '',
      reason: a.reason || a.notes || '',
    })),
  });

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
};

export const generatePdfBackupReportBuffer = async ({ viewerRole = ROLES.SYSTEM_ADMIN } = {}) => {
  const settings = await getOrCreateGlobalSettings();
  const viewerIsDev = viewerRole === ROLES.DEVELOPER;
  const userQuery = viewerIsDev ? {} : { role: { $ne: ROLES.DEVELOPER } };
  const auditQuery = viewerIsDev ? {} : { actorRole: { $ne: ROLES.DEVELOPER } };
  const [
    usersCount,
    patientsCount,
    consultationsCount,
    payments,
    invoicesCount,
    labCount,
    usCount,
    medsCount,
    batches,
    purchasesCount,
    apptsCount,
    auditCount,
  ] = await Promise.all([
    User.countDocuments(userQuery),
    Patient.countDocuments(),
    Consultation.countDocuments(),
    Payment.find({ status: 'COMPLETED' }).select('amount paymentMethod collectedAt').lean(),
    Invoice.countDocuments(),
    LaboratoryRequest.countDocuments(),
    UltrasoundRequest.countDocuments(),
    Medicine.countDocuments(),
    InventoryBatch.find({}).select('remainingQuantity').lean(),
    Purchase.countDocuments(),
    Appointment.countDocuments(),
    AuditLog.countDocuments(auditQuery),
  ]);

  const totalCollected = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const totalStockUnits = batches.reduce((sum, b) => sum + Number(b.remainingQuantity || 0), 0);
  const exportedAt = new Date().toLocaleString();

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 40,
      bufferPages: true,
      info: {
        Title: `${settings.clinicNameEn || 'Bethzatha Medium Clinic'} — Backup Summary Report`,
        Author: settings.clinicNameEn || 'Bethzatha Medium Clinic',
      },
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    drawClinicPdfHeader(doc, {
      clinicName: settings.clinicNameEn || 'BETHZATHA MEDIUM CLINIC',
      address: settings.address || '',
      phone: settings.phone || '',
      email: settings.email || '',
      title: 'DATABASE BACKUP SUMMARY REPORT',
      subtitle: 'Human-readable system snapshot export (use .json.gz EJSON for restore)',
      metaRight: [
        `Exported: ${exportedAt}`,
        `Currency: ${settings.currency || 'ETB'}`,
        `Scope: ${viewerIsDev ? 'Full System' : 'Clinic Admin'}`,
      ],
    });

    const left = doc.page.margins.left;
    const usableW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const noteY = doc.y;
    doc.roundedRect(left, noteY, usableW, 30, 5).fillAndStroke(CLINIC_PDF_COLORS.amberBg, CLINIC_PDF_COLORS.amber);
    doc
      .font('Helvetica-Bold')
      .fontSize(8.2)
      .fillColor(CLINIC_PDF_COLORS.amber)
      .text(
        'IMPORTANT: This PDF is a summary report only. Use the encrypted/structured MongoDB EJSON (.json.gz) archive for complete database restoration.',
        left + 10,
        noteY + 8,
        { width: usableW - 20 }
      );
    doc.y = noteY + 42;

    drawPdfSectionHeading(doc, '1. Accounts & Security', { accent: CLINIC_PDF_COLORS.navy });
    drawPdfInfoCard(
      doc,
      [
        ['User Accounts (Passwords Excluded)', usersCount.toLocaleString('en-US')],
        ['Immutable Audit Log Entries', auditCount.toLocaleString('en-US')],
      ],
      { columns: 2, bg: CLINIC_PDF_COLORS.lightGray }
    );

    drawPdfSectionHeading(doc, '2. Patients & Clinical Records', { accent: CLINIC_PDF_COLORS.teal });
    drawPdfInfoCard(
      doc,
      [
        ['Registered Patients', patientsCount.toLocaleString('en-US')],
        ['Consultations (Medical History)', consultationsCount.toLocaleString('en-US')],
        ['Laboratory Investigation Requests', labCount.toLocaleString('en-US')],
        ['Ultrasound Requests', usCount.toLocaleString('en-US')],
        ['Appointments', apptsCount.toLocaleString('en-US')],
      ],
      { columns: 2, bg: CLINIC_PDF_COLORS.softBlue }
    );

    drawPdfSectionHeading(doc, '3. Financial Overview', { accent: CLINIC_PDF_COLORS.emerald });
    drawPdfInfoCard(
      doc,
      [
        ['Total Invoices', invoicesCount.toLocaleString('en-US')],
        ['Completed Payments', payments.length.toLocaleString('en-US')],
        [
          'Total Completed Revenue',
          `${totalCollected.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${settings.currency || 'ETB'}`,
        ],
        ['Purchases / Stock Expenses', purchasesCount.toLocaleString('en-US')],
      ],
      { columns: 2, bg: CLINIC_PDF_COLORS.emeraldBg, border: CLINIC_PDF_COLORS.emerald }
    );

    drawPdfSectionHeading(doc, '4. Pharmacy & Inventory', { accent: CLINIC_PDF_COLORS.tealDark });
    drawPdfInfoCard(
      doc,
      [
        ['Total Medicine Items', medsCount.toLocaleString('en-US')],
        ['Total Stock Batches', batches.length.toLocaleString('en-US')],
        ['Total Remaining Units', totalStockUnits.toLocaleString('en-US')],
      ],
      { columns: 2, bg: CLINIC_PDF_COLORS.softTeal }
    );

    attachPdfFooters(doc, {
      clinicName: settings.clinicNameEn || 'Bethzatha Medium Clinic',
      label: 'Database Backup Summary Report',
    });
    doc.end();
  });
};
