/**
 * A4 Clinic Admission Financial Report PDF Export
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
  fmtClinicDateTime,
  getStatusTone,
  resolveOrientation,
} from '../utils/a4FinancialPrintSystem.js';

const roundMoney = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;

export const generateAdmissionFinancialPdfBuffer = async (dashboardData, options = {}) => {
  const settings = await getOrCreateGlobalSettings();
  const clinicName = settings.clinicNameEn || 'Bethzatha Medium Clinic';
  const tz = settings.timezone || 'Africa/Addis_Ababa';
  const s = dashboardData?.summary || {};
  const currency = s.currency || settings.currency || 'ETB';
  const rows = dashboardData?.admissions || [];
  const orientation = resolveOrientation(options.orientation, 'landscape');
  const preparedBy = options.preparedBy || '';
  const statusFilter = options.status || 'ALL';
  const searchQ = options.q || '';
  const generatedAt = new Date();
  const reportTitle = 'Clinic Admission Financial Report';

  const totalBilled = roundMoney(rows.reduce((sum, r) => sum + Number(r.totalAdmissionFee || 0), 0));
  const totalCollected = roundMoney(rows.reduce((sum, r) => sum + Number(r.amountPaid || 0), 0));
  const totalPending = roundMoney(rows.reduce((sum, r) => sum + Number(r.remainingBalance || 0), 0));
  const collectionRate = totalBilled > 0 ? roundMoney((totalCollected / totalBilled) * 100) : 0;

  const { doc, finalizeToBuffer } = createA4PdfDocument({
    orientation,
    title: `${clinicName} — ${reportTitle}`,
    author: clinicName,
    subject: 'Inpatient Admission & Bed Billing Financial Summary',
  });

  const filtersParts = [`Filter: ${statusFilter}`];
  if (searchQ) filtersParts.push(`Search: "${searchQ}"`);

  drawA4ClinicHeader(doc, {
    clinicInfo: settings,
    reportTitle,
    subtitle: 'Inpatient Bed Occupancy, Stay Billing, Collected Payments & Pending Balances',
    dateWindow: { preset: 'LIVE_LEDGER', timezone: tz },
    branch: 'Main Clinic',
    filtersSummary: filtersParts.join(' · '),
    generatedAt,
    preparedBy,
    accentTone: 'blue',
  });

  drawA4KpiSummaryGrid(doc, [
    {
      label: 'Total Billed Bed Fees',
      value: fmtEtb(totalBilled, currency),
      sub: `${rows.length} admission record(s) in view`,
      tone: 'blue',
    },
    {
      label: 'Collected Bed Revenue',
      value: fmtEtb(totalCollected, currency),
      sub: `Collection rate: ${collectionRate.toFixed(1)}%`,
      tone: 'green',
      highlight: true,
    },
    {
      label: 'Pending Bed Balance',
      value: fmtEtb(totalPending, currency),
      sub: `${s.pendingPaymentCount ?? 0} unpaid admission(s) overall`,
      tone: totalPending > 0 ? 'orange' : 'green',
    },
    {
      label: 'Currently Admitted / Overdue',
      value: `${s.currentlyAdmittedCount ?? 0} / ${s.overdueDischargeCount ?? 0}`,
      sub: `Beds free: ${s.availableBedsCount ?? 0} of ${s.totalBedsCount ?? 0}`,
      tone: (s.overdueDischargeCount || 0) > 0 ? 'red' : 'blue',
    },
    {
      label: 'Bed Collection Performance',
      value: `${collectionRate.toFixed(1)}%`,
      sub: `Default rate: ${Number(s.dailyBedPrice ?? 400).toFixed(0)} ${currency}/day`,
      tone: 'purple',
    },
  ]);

  drawA4SectionTitle(doc, 'Admission Billing & Payment Ledger', {
    tone: 'blue',
    badge: `${rows.length} Admission(s)`,
  });

  drawA4TransactionTable(doc, {
    columns: [
      {
        key: 'admissionNumber',
        label: 'Admission #',
        flex: 1.25,
        bold: true,
        render: (r) => ({
          text: r.isOverdue ? `${r.admissionNumber} (OVERDUE)` : r.admissionNumber,
          tone: r.isOverdue ? 'red' : 'navy',
          bold: true,
        }),
      },
      {
        key: 'patient',
        label: 'Patient',
        flex: 1.65,
        bold: true,
        render: (r) =>
          `${r.patientId?.fullName || '—'}${r.patientId?.patientCode ? ` (${r.patientId.patientCode})` : ''}`,
      },
      {
        key: 'roomBed',
        label: 'Room / Bed',
        flex: 0.95,
        render: (r) => ({ text: `${r.roomNumberSnapshot} / ${r.bedNumberSnapshot}`, tone: 'blue', bold: true }),
      },
      {
        key: 'admittedAt',
        label: 'Admitted',
        flex: 1.15,
        render: (r) => fmtClinicDateTime(r.admittedAt, tz),
      },
      {
        key: 'dischargeAt',
        label: 'Exp. / Actual Out',
        flex: 1.15,
        render: (r) => fmtClinicDateTime(r.actualDischargeAt || r.expectedDischargeAt, tz),
      },
      {
        key: 'daysRate',
        label: 'Days × Rate',
        flex: 0.95,
        align: 'right',
        render: (r) => `${r.billableDays || 1}d × ${Number(r.dailyRateSnapshot || 0).toFixed(0)}`,
      },
      {
        key: 'totalAdmissionFee',
        label: `Total (${currency})`,
        flex: 1.05,
        align: 'right',
        render: (r) => ({ text: fmtNum(r.totalAdmissionFee), tone: 'blue', bold: true }),
      },
      {
        key: 'amountPaid',
        label: `Paid (${currency})`,
        flex: 1.0,
        align: 'right',
        render: (r) => ({ text: fmtNum(r.amountPaid), tone: 'green', bold: true }),
      },
      {
        key: 'remainingBalance',
        label: `Balance (${currency})`,
        flex: 1.05,
        align: 'right',
        render: (r) => {
          const bal = Number(r.remainingBalance || 0);
          return { text: fmtNum(bal), tone: bal > 0 ? 'orange' : 'green', bold: true };
        },
      },
      {
        key: 'status',
        label: 'Pay Status',
        flex: 1.05,
        badge: true,
        render: (r) => ({
          text: `${r.paymentStatus || 'PENDING'}`,
          tone: getStatusTone(r.paymentStatus),
          badge: true,
        }),
      },
    ],
    rows,
    emptyMessage: 'No clinic admission billing records match the selected filter.',
    continuation: { clinicName, reportTitle, periodStr: `Filter: ${statusFilter}` },
    totalsRow: {
      admissionNumber: 'TOTALS',
      patient: `${rows.length} Admission(s)`,
      totalAdmissionFee: { text: fmtNum(totalBilled), tone: 'blue' },
      amountPaid: { text: fmtNum(totalCollected), tone: 'green' },
      remainingBalance: { text: fmtEtb(totalPending, currency), tone: totalPending > 0 ? 'orange' : 'green' },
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
