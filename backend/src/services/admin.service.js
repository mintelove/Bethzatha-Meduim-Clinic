import mongoose from 'mongoose';
import PDFDocument from 'pdfkit';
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
  drawA4SectionTitle,
  drawA4TransactionTable,
  attachA4Footers,
  fmtPeriodWindow,
  resolveOrientation,
} from '../utils/a4FinancialPrintSystem.js';
import User from '../models/User.js';
import Patient from '../models/Patient.js';
import PatientVisit from '../models/PatientVisit.js';
import Consultation from '../models/Consultation.js';
import LaboratoryRequest from '../models/LaboratoryRequest.js';
import LaboratoryRequestItem from '../models/LaboratoryRequestItem.js';
import LaboratoryResult from '../models/LaboratoryResult.js';
import Invoice from '../models/Invoice.js';
import InvoiceItem from '../models/InvoiceItem.js';
import Payment from '../models/Payment.js';
import Refund from '../models/Refund.js';
import Medicine from '../models/Medicine.js';
import InventoryBatch from '../models/InventoryBatch.js';
import StockTransaction from '../models/StockTransaction.js';
import AuditLog from '../models/AuditLog.js';
import { getOrCreateGlobalSettings } from '../models/Setting.js';
import { VISIT_STATUSES, ROLES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';
import {
  resolveDateIntervals,
  buildDateIntervalsMongoClause,
} from '../utils/dateFilter.js';
import { recordAuditLog } from './audit.service.js';
import { getIO } from '../config/socket.js';
import {
  calcPctDelta,
  computePatientFlowStages,
  computeAppointmentsOverview,
  computeInventoryIntelligence,
  computeClinicalOperationsSummary,
  computeRecentTables,
  computeRecentNotifications,
} from './dashboardTelemetry.service.js';

const roundMoney = (val) => Math.round((Number(val) + Number.EPSILON) * 100) / 100;

/**
 * Computes timezone-consistent YYYY-MM-DD local date and UTC bounds using Intl.DateTimeFormat.
 */
const getTimezoneOffsetMs = (date, timeZone) => {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    const hh = map.hour === '24' ? '00' : map.hour;
    const asUtc = Date.UTC(
      Number(map.year),
      Number(map.month) - 1,
      Number(map.day),
      Number(hh),
      Number(map.minute),
      Number(map.second)
    );
    return asUtc - date.getTime();
  } catch {
    return 3 * 3600 * 1000;
  }
};

export const getLocalYmd = (date, timeZone) => {
  const offsetMs = getTimezoneOffsetMs(date, timeZone);
  return new Date(date.getTime() + offsetMs).toISOString().slice(0, 10);
};

export const dayBoundsUtc = (ymd, timeZone) => {
  const ref = new Date(`${ymd}T12:00:00.000Z`);
  const offsetMs = getTimezoneOffsetMs(ref, timeZone);
  const startUtc = new Date(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)), 0, 0, 0, 0) - offsetMs);
  const endUtc = new Date(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)), 23, 59, 59, 999) - offsetMs);
  return { startUtc, endUtc };
};

export const shiftYmd = (ymd, deltaDays) => {
  const d = new Date(`${ymd}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
};

export const resolveDateWindow = (
  { preset = 'THIS_MONTH', datePreset, date, singleDate, startDate, endDate, dateRanges, timezone } = {},
  defaultTimezone = 'Africa/Addis_Ababa'
) => {
  const tz = timezone || defaultTimezone || 'Africa/Addis_Ababa';
  const effectivePreset = String(datePreset || preset || 'THIS_MONTH').toUpperCase();
  const resolved = resolveDateIntervals(
    { preset: effectivePreset, date, singleDate: singleDate || date, startDate, endDate, dateRanges, timezone: tz },
    { defaultPreset: null, defaultTimezone: tz }
  );
  if (!resolved || !resolved.utcRanges?.length) {
    return { preset: effectivePreset, timezone: tz, startDate: null, endDate: null, startUtc: null, endUtc: null, utcRanges: [] };
  }
  const first = resolved.utcRanges[0];
  const last = resolved.utcRanges[resolved.utcRanges.length - 1];
  return {
    preset: resolved.preset,
    timezone: tz,
    startDate: first.startDate,
    endDate: last.endDate,
    startUtc: first.startUtc,
    endUtc: last.endUtc,
    utcRanges: resolved.utcRanges,
    intervals: resolved.intervals,
  };
};

export const mongoRange = (win) =>
  win?.startUtc && win?.endUtc ? { $gte: win.startUtc, $lte: win.endUtc } : null;

export const buildWindowDateClause = (win, fieldNames = ['createdAt']) =>
  buildDateIntervalsMongoClause(win, fieldNames);

const sumCollectedPaymentsInWindow = async (win, categoryFilter = null) => {
  const match = { status: 'COMPLETED' };
  const range = mongoRange(win);
  if (range) match.collectedAt = range;

  const payments = await Payment.find(match)
    .populate('invoiceId', 'invoiceCategory totalAmount')
    .lean();

  let total = 0;
  for (const p of payments) {
    if (!categoryFilter || p.invoiceId?.invoiceCategory === categoryFilter) {
      total = roundMoney(total + p.amount);
    }
  }
  return total;
};

/* -------------------------------------------------------------------------- */
/* 1 & 2. COMPREHENSIVE ADMIN DASHBOARD & 7 LIVE CHARTS                       */
/* -------------------------------------------------------------------------- */

export const getAdminComprehensiveDashboard = async (query = {}) => {
  const settings = await getOrCreateGlobalSettings();
  const tz = query.timezone || settings.timezone || 'Africa/Addis_Ababa';
  const activeWin = resolveDateWindow(query, tz);
  const todayWin = resolveDateWindow({ preset: 'TODAY' }, tz);
  const yesterdayWin = resolveDateWindow({ preset: 'YESTERDAY' }, tz);
  const weekWin = resolveDateWindow({ preset: 'THIS_WEEK' }, tz);
  const lastWeekWin = resolveDateWindow({ preset: 'LAST_WEEK' }, tz);
  const monthWin = resolveDateWindow({ preset: 'THIS_MONTH' }, tz);
  const lastMonthWin = resolveDateWindow({ preset: 'LAST_MONTH' }, tz);

  const now = new Date();
  const todayYmd = getLocalYmd(now, tz);
  const nearExpiryThreshold = new Date(
    now.getTime() + settings.expiryAlertDays * 24 * 60 * 60 * 1000
  );
  const activeRange = mongoRange(activeWin);

  const [
    totalPatients,
    todaysRegistrations,
    yesterdayPatients,
    thisWeekPatients,
    thisMonthPatients,
    totalVisits,
    waitingPatients,
    inConsultationCount,
    completedVisits,
    newPatientsPeriod,
    returningVisitsPeriod,
    totalConsultations,
    todaysConsultations,
    pendingConsultations,
    investigationRequests,
    totalTests,
    pendingTests,
    completedTests,
    testsAwaitingPayment,
    testsAwaitingResults,
    todaysCollectedRevenue,
    yesterdayCollectedRevenue,
    weeklyCollectedRevenue,
    lastWeekCollectedRevenue,
    monthlyCollectedRevenue,
    lastMonthCollectedRevenue,
    rangeCollectedRevenue,
    periodInvoices,
    refundsInWindow,
    outstandingInvoices,
    activeMedicines,
    batches,
  ] = await Promise.all([
    Patient.countDocuments({}),
    Patient.countDocuments({ createdAt: mongoRange(todayWin) }),
    Patient.countDocuments({ createdAt: mongoRange(yesterdayWin) }),
    Patient.countDocuments({ createdAt: mongoRange(weekWin) }),
    Patient.countDocuments({ createdAt: mongoRange(monthWin) }),
    PatientVisit.countDocuments({}),
    PatientVisit.countDocuments({ status: VISIT_STATUSES.OPD_WAITING }),
    PatientVisit.countDocuments({ status: VISIT_STATUSES.IN_CONSULTATION }),
    PatientVisit.countDocuments({ status: VISIT_STATUSES.COMPLETED }),
    Patient.countDocuments(activeRange ? { createdAt: activeRange } : {}),
    PatientVisit.countDocuments({
      ...(activeRange ? { createdAt: activeRange } : {}),
      visitType: { $ne: 'NEW' },
      status: { $ne: VISIT_STATUSES.CANCELLED },
    }),
    Consultation.countDocuments({ clinicalStatus: 'FINALIZED' }),
    Consultation.countDocuments({
      clinicalStatus: 'FINALIZED',
      finalizedAt: mongoRange(todayWin),
    }),
    PatientVisit.countDocuments({
      status: { $in: [VISIT_STATUSES.OPD_WAITING, VISIT_STATUSES.IN_CONSULTATION] },
    }),
    LaboratoryRequest.countDocuments({}),
    LaboratoryRequestItem.countDocuments({}),
    LaboratoryRequestItem.countDocuments({
      itemStatus: { $in: ['PENDING_PAYMENT', 'READY_FOR_SAMPLE', 'SAMPLE_COLLECTED', 'IN_TESTING'] },
    }),
    LaboratoryRequestItem.countDocuments({ itemStatus: 'COMPLETED' }),
    LaboratoryRequest.countDocuments({ paymentStatus: 'UNPAID', workflowStatus: { $ne: 'CANCELLED' } }),
    LaboratoryRequest.countDocuments({
      paymentStatus: 'PAID',
      workflowStatus: { $in: ['PAYMENT_CONFIRMED', 'SAMPLE_COLLECTED', 'IN_TESTING'] },
    }),
    sumCollectedPaymentsInWindow(todayWin),
    sumCollectedPaymentsInWindow(yesterdayWin),
    sumCollectedPaymentsInWindow(weekWin),
    sumCollectedPaymentsInWindow(lastWeekWin),
    sumCollectedPaymentsInWindow(monthWin),
    sumCollectedPaymentsInWindow(lastMonthWin),
    sumCollectedPaymentsInWindow(activeWin),
    Invoice.find(activeRange ? { createdAt: activeRange } : {})
      .select('totalAmount status')
      .lean(),
    Refund.find(activeRange ? { refundedAt: activeRange } : {})
      .select('amount')
      .lean(),
    Invoice.find({ status: { $in: ['UNPAID', 'PARTIALLY_PAID'] } })
      .select('balanceAmount')
      .lean(),
    Medicine.find({ isActive: true }).select('_id reorderLevel').lean(),
    InventoryBatch.find({ remainingQuantity: { $gt: 0 } })
      .select('medicineId status expiryDate remainingQuantity')
      .lean(),
  ]);

  // Inventory KPIs
  const availByMed = new Map();
  let expiringMedicines = 0;
  let expiredMedicines = 0;
  for (const b of batches) {
    if (!b.expiryDate || b.status === 'UNVERIFIED') continue;
    const exp = new Date(b.expiryDate);
    if (Number.isNaN(exp.getTime())) continue;
    if (b.status === 'EXPIRED' || (b.status === 'ACTIVE' && exp <= now)) {
      expiredMedicines += 1;
    } else if (b.status === 'ACTIVE') {
      const k = b.medicineId.toString();
      availByMed.set(k, (availByMed.get(k) || 0) + b.remainingQuantity);
      if (settings?.expiryAlertsEnabled !== false && exp <= nearExpiryThreshold) {
        expiringMedicines += 1;
      }
    }
  }
  const lowStockItems = activeMedicines.filter(
    (m) => (availByMed.get(m._id.toString()) || 0) <= m.reorderLevel
  ).length;

  // Department revenue attribution from COMPLETED payments ONLY inside activeWin
  const payMatch = { status: 'COMPLETED' };
  const payDateClause = buildWindowDateClause(activeWin, ['collectedAt']);
  if (payDateClause) Object.assign(payMatch, payDateClause);
  const completedPayments = await Payment.find(payMatch)
    .populate('invoiceId', 'invoiceCategory totalAmount')
    .lean();

  let laboratoryRevenue = 0;
  let medicineRevenue = 0;
  let clinicPrescriptionRevenue = 0;
  let walkInPharmacyRevenue = 0;
  const categoryTotals = {
    LABORATORY: 0,
    PHARMACY: 0,
    PHARMACY_WALK_IN: 0,
    REGISTRATION_CONSULTATION: 0,
    MIXED: 0,
  };

  for (const p of completedPayments) {
    const cat = p.invoiceId?.invoiceCategory || 'REGISTRATION_CONSULTATION';
    categoryTotals[cat] = roundMoney((categoryTotals[cat] || 0) + p.amount);
    if (cat === 'LABORATORY') laboratoryRevenue = roundMoney(laboratoryRevenue + p.amount);
    if (cat === 'PHARMACY') {
      clinicPrescriptionRevenue = roundMoney(clinicPrescriptionRevenue + p.amount);
      medicineRevenue = roundMoney(medicineRevenue + p.amount);
    }
    if (cat === 'PHARMACY_WALK_IN') {
      walkInPharmacyRevenue = roundMoney(walkInPharmacyRevenue + p.amount);
      medicineRevenue = roundMoney(medicineRevenue + p.amount);
    }
  }

  // ---- REAL DATABASE CHARTS + COMMAND CENTER TELEMETRY ----
  const chartDates = [];
  if (activeWin.startDate && activeWin.endDate) {
    const startMs = new Date(`${activeWin.startDate}T12:00:00.000Z`).getTime();
    const endMs = new Date(`${activeWin.endDate}T12:00:00.000Z`).getTime();
    const totalDays = Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);
    const spanDays = Math.min(Math.max(totalDays, 14), 31);
    for (let i = spanDays - 1; i >= 0; i--) {
      chartDates.push(shiftYmd(activeWin.endDate, -i));
    }
  } else {
    for (let i = 13; i >= 0; i--) {
      chartDates.push(shiftYmd(todayYmd, -i));
    }
  }
  const chartUtcFilter = {
    $gte: dayBoundsUtc(chartDates[0], tz).startUtc,
    $lte: dayBoundsUtc(chartDates[chartDates.length - 1], tz).endUtc,
  };
  const fiveYearsStart = new Date(Date.UTC(now.getUTCFullYear() - 4, 0, 1));
  const [
    recentCompletedPayments,
    recentMonthlyPayments,
    yearlyPayments,
    recentPatients,
    recentVisits,
    testPopularityAgg,
    dispenseTrends,
    patientFlowStages,
    appointmentsSummary,
    clinicalOperations,
    inventoryIntelligence,
    recentTables,
    recentNotifications,
  ] = await Promise.all([
    Payment.find({ status: 'COMPLETED', collectedAt: chartUtcFilter })
      .select('amount collectedAt')
      .lean(),
    Payment.find({
      status: 'COMPLETED',
      collectedAt: { $gte: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1)) },
    })
      .select('amount collectedAt')
      .lean(),
    Payment.find({
      status: 'COMPLETED',
      collectedAt: { $gte: fiveYearsStart },
    })
      .select('amount collectedAt')
      .lean(),
    Patient.find({ createdAt: chartUtcFilter }).select('createdAt').lean(),
    PatientVisit.find({
      createdAt: chartUtcFilter,
      status: { $ne: VISIT_STATUSES.CANCELLED },
    })
      .select('visitType createdAt')
      .lean(),
    LaboratoryRequestItem.aggregate([
      ...(activeRange ? [{ $match: { createdAt: activeRange } }] : []),
      { $group: { _id: '$testNameSnapshotEn', count: { $sum: 1 }, billed: { $sum: '$unitPriceSnapshot' } } },
      { $sort: { count: -1 } },
      { $limit: 8 },
    ]),
    StockTransaction.find({ transactionType: 'DISPENSING', occurredAt: chartUtcFilter })
      .select('quantityChange occurredAt')
      .lean(),
    computePatientFlowStages({ range: activeRange }),
    computeAppointmentsOverview(todayYmd, {
      startDate: activeWin.startDate,
      endDate: activeWin.endDate,
    }),
    computeClinicalOperationsSummary(todayYmd),
    computeInventoryIntelligence(settings, { includeMovements: true }),
    computeRecentTables({
      includeTransactions: true,
      includePatientActivity: true,
      includeRegistrations: true,
      limit: 8,
      paymentRange: activeRange,
      visitRange: activeRange,
      registrationRange: activeRange,
    }),
    computeRecentNotifications({ role: ROLES.SYSTEM_ADMIN, limit: 6 }),
  ]);

  const dailyBuckets = new Map();
  const dailyTxCounts = new Map();
  for (const k of chartDates) {
    dailyBuckets.set(k, 0);
    dailyTxCounts.set(k, 0);
  }
  for (const p of recentCompletedPayments) {
    const d = getLocalYmd(new Date(p.collectedAt), tz);
    if (dailyBuckets.has(d)) {
      dailyBuckets.set(d, roundMoney(dailyBuckets.get(d) + p.amount));
      dailyTxCounts.set(d, (dailyTxCounts.get(d) || 0) + 1);
    }
  }
  const dailyRevenue = Array.from(dailyBuckets.entries()).map(([date, amount]) => ({
    label: date.slice(5),
    date,
    value: amount,
    txCount: dailyTxCounts.get(date) || 0,
  }));

  // Chart 2: Weekly Revenue (last 8 weeks)
  const weeklyRevenue = [];
  for (let w = 7; w >= 0; w--) {
    const dow = new Date(`${todayYmd}T12:00:00.000Z`).getUTCDay();
    const thisMon = shiftYmd(todayYmd, -((dow + 6) % 7));
    const wStart = shiftYmd(thisMon, -w * 7);
    const wEnd = shiftYmd(wStart, 6);
    const { startUtc } = dayBoundsUtc(wStart, tz);
    const { endUtc } = dayBoundsUtc(wEnd, tz);
    const matched = recentMonthlyPayments.filter((p) => p.collectedAt >= startUtc && p.collectedAt <= endUtc);
    const sum = matched.reduce((s, p) => s + p.amount, 0);
    weeklyRevenue.push({
      label: wStart.slice(5),
      startDate: wStart,
      value: roundMoney(sum),
      txCount: matched.length,
    });
  }

  // Chart 3: Monthly Revenue (last 12 months)
  const monthBuckets = new Map();
  const monthTxCounts = new Map();
  for (let m = 11; m >= 0; m--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - m, 1));
    const k = d.toISOString().slice(0, 7);
    monthBuckets.set(k, 0);
    monthTxCounts.set(k, 0);
  }
  for (const p of recentMonthlyPayments) {
    const ym = getLocalYmd(new Date(p.collectedAt), tz).slice(0, 7);
    if (monthBuckets.has(ym)) {
      monthBuckets.set(ym, roundMoney(monthBuckets.get(ym) + p.amount));
      monthTxCounts.set(ym, (monthTxCounts.get(ym) || 0) + 1);
    }
  }
  const monthlyRevenue = Array.from(monthBuckets.entries()).map(([month, amount]) => ({
    label: month,
    value: amount,
    txCount: monthTxCounts.get(month) || 0,
  }));

  // Yearly Revenue (last 5 years)
  const yearBuckets = new Map();
  const yearTxCounts = new Map();
  for (let y = now.getUTCFullYear() - 4; y <= now.getUTCFullYear(); y++) {
    yearBuckets.set(String(y), 0);
    yearTxCounts.set(String(y), 0);
  }
  for (const p of yearlyPayments) {
    const yStr = getLocalYmd(new Date(p.collectedAt), tz).slice(0, 4);
    if (yearBuckets.has(yStr)) {
      yearBuckets.set(yStr, roundMoney(yearBuckets.get(yStr) + p.amount));
      yearTxCounts.set(yStr, (yearTxCounts.get(yStr) || 0) + 1);
    }
  }
  const yearlyRevenue = Array.from(yearBuckets.entries()).map(([year, amount]) => ({
    label: year,
    value: amount,
    txCount: yearTxCounts.get(year) || 0,
  }));

  // Chart 4: Patient Registration & Visit Activity Trends
  const regBuckets = new Map();
  const retBuckets = new Map();
  const visitBuckets = new Map();
  for (const k of chartDates) {
    regBuckets.set(k, 0);
    retBuckets.set(k, 0);
    visitBuckets.set(k, 0);
  }
  for (const pt of recentPatients) {
    const d = getLocalYmd(new Date(pt.createdAt), tz);
    if (regBuckets.has(d)) regBuckets.set(d, regBuckets.get(d) + 1);
  }
  for (const v of recentVisits) {
    const d = getLocalYmd(new Date(v.createdAt), tz);
    if (visitBuckets.has(d)) {
      visitBuckets.set(d, visitBuckets.get(d) + 1);
      if (v.visitType !== 'NEW') {
        retBuckets.set(d, (retBuckets.get(d) || 0) + 1);
      }
    }
  }
  const patientRegistrationTrends = Array.from(regBuckets.entries()).map(([date, count]) => ({
    label: date.slice(5),
    date,
    value: count,
    newPatients: count,
    returningPatients: retBuckets.get(date) || 0,
    totalVisits: visitBuckets.get(date) || 0,
  }));

  // Chart 5: Laboratory Test Popularity
  const laboratoryTestPopularity = testPopularityAgg.map((t) => ({
    label: t._id || 'Unknown',
    value: t.count,
  }));

  // Chart 6: Medicine Dispensing Trends
  const dispBuckets = new Map();
  for (const k of chartDates) {
    dispBuckets.set(k, 0);
  }
  for (const tx of dispenseTrends) {
    const d = getLocalYmd(new Date(tx.occurredAt), tz);
    if (dispBuckets.has(d)) dispBuckets.set(d, dispBuckets.get(d) + Math.abs(tx.quantityChange));
  }
  const medicineDispensingTrends = Array.from(dispBuckets.entries()).map(([date, qty]) => ({
    label: date.slice(5),
    date,
    value: qty,
  }));

  // Chart 7: Revenue by Category
  const revenueByCategory = Object.entries(categoryTotals).map(([category, value]) => ({
    label: category,
    value,
  }));

  const refundsTotal = roundMoney(refundsInWindow.reduce((s, r) => s + (r.amount || 0), 0));
  const totalInvoicedPeriod = roundMoney(
    periodInvoices.filter((i) => i.status !== 'VOIDED').reduce((s, i) => s + (i.totalAmount || 0), 0)
  );

  return {
    dateWindow: activeWin,
    currency: settings.currency,
    patientStats: {
      totalPatients,
      todaysRegistrations,
      yesterdayPatients,
      thisWeekPatients,
      thisMonthPatients,
      newPatientsPeriod,
      returningPatientsPeriod: returningVisitsPeriod,
      totalVisits,
      waitingPatients,
      inConsultationCount,
      completedVisits,
    },
    opdStats: {
      totalConsultations,
      todaysConsultations,
      pendingConsultations,
      investigationRequests,
    },
    labStats: {
      totalTests,
      pendingTests,
      completedTests,
      testsAwaitingPayment,
      testsAwaitingResults,
    },
    financialStats: {
      todaysCollectedRevenue,
      yesterdayCollectedRevenue,
      weeklyCollectedRevenue,
      lastWeekCollectedRevenue,
      monthlyCollectedRevenue,
      lastMonthCollectedRevenue,
      rangeCollectedRevenue,
      totalInvoicedPeriod,
      transactionCountPeriod: completedPayments.length,
      refundsCount: refundsInWindow.length,
      refundsTotal,
      comparisons: {
        dailyPct: calcPctDelta(todaysCollectedRevenue, yesterdayCollectedRevenue),
        weeklyPct: calcPctDelta(weeklyCollectedRevenue, lastWeekCollectedRevenue),
        monthlyPct: calcPctDelta(monthlyCollectedRevenue, lastMonthCollectedRevenue),
      },
      laboratoryRevenue,
      medicineRevenue,
      outstandingInvoicesCount: outstandingInvoices.length,
      outstandingInvoicesBalance: roundMoney(
        outstandingInvoices.reduce((s, inv) => s + (inv.balanceAmount || 0), 0)
      ),
    },
    inventoryStats: {
      totalMedicineTypes: activeMedicines.length,
      lowStockItems,
      expiringMedicines,
      expiredMedicines,
    },
    charts: {
      dailyRevenue,
      weeklyRevenue,
      monthlyRevenue,
      yearlyRevenue,
      patientRegistrationTrends,
      laboratoryTestPopularity,
      medicineDispensingTrends,
      revenueByCategory,
    },
    patientFlowStages,
    appointmentsSummary,
    clinicalOperations,
    inventoryIntelligence,
    recentTransactions: recentTables.recentTransactions,
    recentPatientActivity: recentTables.recentPatientActivity,
    recentRegistrations: recentTables.recentRegistrations,
    recentNotifications,
  };
};

/* -------------------------------------------------------------------------- */
/* 4. FINANCIAL REPORTS (LAB, MEDICINE, OVERALL)                              */
/* -------------------------------------------------------------------------- */

export const getFinancialReport = async (query = {}) => {
  const settings = await getOrCreateGlobalSettings();
  const tz = query.timezone || settings.timezone || 'Africa/Addis_Ababa';
  const win = resolveDateWindow(query, tz);
  const section = String(query.section || 'ALL').toUpperCase();
  const rawReceptionistId = String(query.receptionistId || '').trim();
  const isSpecificReceptionist =
    Boolean(rawReceptionistId) && rawReceptionistId.toUpperCase() !== 'ALL';
  if (isSpecificReceptionist && !mongoose.Types.ObjectId.isValid(rawReceptionistId)) {
    throw new ApiError(400, 'Invalid receptionist filter identifier.');
  }

  const rawPaymentMethod = String(query.paymentMethod || 'ALL').trim().toUpperCase();
  const isSpecificMethod = Boolean(rawPaymentMethod) && rawPaymentMethod !== 'ALL';
  const rawStatus = String(query.status || 'ALL').trim().toUpperCase();
  const isSpecificStatus = rawStatus === 'COMPLETED' || rawStatus === 'REVERSED';

  // Build list of all selectable Receptionist/Cashier accounts (+ anyone who ever collected a payment)
  const [receptionistUsers, distinctCollectorIds] = await Promise.all([
    User.find({ role: ROLES.RECEPTIONIST })
      .select('username displayName role isActive')
      .sort({ displayName: 1, username: 1 })
      .lean(),
    Payment.distinct('collectedBy'),
  ]);

  const knownUserIds = new Set(receptionistUsers.map((u) => u._id.toString()));
  const extraCollectorIds = (distinctCollectorIds || [])
    .filter((id) => id && !knownUserIds.has(id.toString()));
  const extraCollectors = extraCollectorIds.length
    ? await User.find({ _id: { $in: extraCollectorIds } })
        .select('username displayName role isActive')
        .sort({ displayName: 1, username: 1 })
        .lean()
    : [];

  const allAccountUsers = [...receptionistUsers, ...extraCollectors];
  const accountMap = new Map(allAccountUsers.map((u) => [u._id.toString(), u]));

  let selectedReceptionist = {
    id: 'ALL',
    name: 'All Receptionists',
    username: '',
    role: '',
    label: 'All Receptionists',
  };
  if (isSpecificReceptionist) {
    let found = accountMap.get(rawReceptionistId);
    if (!found) {
      found = await User.findById(rawReceptionistId)
        .select('username displayName role isActive')
        .lean();
      if (!found) {
        throw new ApiError(404, 'Selected receptionist account not found.');
      }
      allAccountUsers.push(found);
      accountMap.set(found._id.toString(), found);
    }
    selectedReceptionist = {
      id: found._id.toString(),
      name: found.displayName || found.username,
      username: found.username,
      role: found.role,
      label: `${found.displayName || found.username} (@${found.username})`,
    };
  }

  const invoiceDateFilter = buildWindowDateClause(win, ['createdAt']) || {};
  const paymentDateFilter = buildWindowDateClause(win, ['collectedAt']) || {};
  const refundDateFilter = buildWindowDateClause(win, ['processedAt']) || {};

  // Build strict Payment query attributing strictly by actual `collectedBy` processor
  const paymentFilter = { ...paymentDateFilter };
  if (isSpecificReceptionist) {
    paymentFilter.collectedBy = new mongoose.Types.ObjectId(rawReceptionistId);
  }
  if (isSpecificMethod) {
    paymentFilter.paymentMethod = rawPaymentMethod;
  }
  if (isSpecificStatus) {
    paymentFilter.status = rawStatus;
  }

  // Also load period payment counts per collector (unfiltered by receptionistId so dropdown stays informative)
  const periodCountMatch = { ...paymentDateFilter };
  if (isSpecificMethod) periodCountMatch.paymentMethod = rawPaymentMethod;
  if (isSpecificStatus) periodCountMatch.status = rawStatus;

  const [windowInvoices, filteredPaymentsRaw, collectorCountsAgg, periodRefundsRaw] =
    await Promise.all([
      Invoice.find(invoiceDateFilter)
        .sort({ createdAt: -1 })
        .populate('patientId', 'patientCode fullName')
        .lean(),
      Payment.find(paymentFilter)
        .sort({ collectedAt: -1 })
        .populate('invoiceId', 'invoiceNumber invoiceCategory status totalAmount balanceAmount customerType walkInCustomerName')
        .populate('patientId', 'patientCode fullName')
        .populate('collectedBy', 'username displayName role')
        .lean(),
      Payment.aggregate([
        ...(Object.keys(periodCountMatch).length ? [{ $match: periodCountMatch }] : []),
        {
          $group: {
            _id: '$collectedBy',
            txCount: { $sum: 1 },
            completedAmount: {
              $sum: { $cond: [{ $eq: ['$status', 'COMPLETED'] }, '$amount', 0] },
            },
          },
        },
      ]),
      Refund.find(refundDateFilter)
        .sort({ processedAt: -1 })
        .populate('invoiceId', 'invoiceNumber invoiceCategory')
        .populate('paymentId', 'collectedBy paymentMethod status')
        .populate('approvedBy', 'username displayName')
        .populate('processedBy', 'username displayName')
        .lean(),
    ]);

  // Apply section category filter consistently to payments & invoices
  const matchesSectionCategory = (cat) => {
    if (section === 'ALL' || section === 'OVERALL') return true;
    if (section === 'LABORATORY') return cat === 'LABORATORY';
    if (section === 'ULTRASOUND') return cat === 'ULTRASOUND';
    if (section === 'MEDICINE') return cat === 'PHARMACY' || cat === 'PHARMACY_WALK_IN';
    return true;
  };

  const allPaymentsInWindow = filteredPaymentsRaw.filter((p) =>
    matchesSectionCategory(p.invoiceId?.invoiceCategory || '')
  );
  const completedPayments = allPaymentsInWindow.filter((p) => p.status === 'COMPLETED');
  const reversedPayments = allPaymentsInWindow.filter((p) => p.status === 'REVERSED');

  // Filter refunds strictly to match selected receptionist, method, and section
  const refunds = periodRefundsRaw.filter((r) => {
    if (!matchesSectionCategory(r.invoiceId?.invoiceCategory || '')) return false;
    if (isSpecificReceptionist) {
      const payCollector = r.paymentId?.collectedBy?.toString();
      if (payCollector !== rawReceptionistId) return false;
    }
    if (isSpecificMethod) {
      const payMethod = String(r.paymentId?.paymentMethod || '').toUpperCase();
      if (payMethod !== rawPaymentMethod) return false;
    }
    return true;
  });

  // Synchronize invoice set:
  // - All Receptionists: all period invoices matching section (so unpaid/pending are counted accurately)
  // - Specific Receptionist: only invoices touched by this receptionist's filtered payments
  const touchedInvoiceIds = new Set(
    allPaymentsInWindow.map((p) => p.invoiceId?._id?.toString()).filter(Boolean)
  );
  const invoices = isSpecificReceptionist
    ? windowInvoices.filter((inv) => touchedInvoiceIds.has(inv._id.toString()))
    : windowInvoices.filter((inv) => matchesSectionCategory(inv.invoiceCategory));

  // Ensure every completed payment's invoice total is available even if invoice was created before date window
  const paidInvoiceIds = [
    ...new Set(completedPayments.map((p) => p.invoiceId?._id?.toString()).filter(Boolean)),
  ];
  const [invoiceItems, paidInvoiceDocs] = paidInvoiceIds.length
    ? await Promise.all([
        InvoiceItem.find({ invoiceId: { $in: paidInvoiceIds } }).lean(),
        Invoice.find({ _id: { $in: paidInvoiceIds } })
          .select('totalAmount invoiceCategory status balanceAmount')
          .lean(),
      ])
    : [[], []];
  const paidInvoiceTotalMap = new Map(
    paidInvoiceDocs.map((d) => [d._id.toString(), Number(d.totalAmount || 0)])
  );

  const collectedByInvoice = new Map();
  for (const p of completedPayments) {
    const id = p.invoiceId?._id?.toString();
    if (id) collectedByInvoice.set(id, roundMoney((collectedByInvoice.get(id) || 0) + p.amount));
  }

  const revenueByTestMap = new Map();
  const revenueByMedicineMap = new Map();

  for (const item of invoiceItems) {
    const invCollected = collectedByInvoice.get(item.invoiceId.toString()) || 0;
    if (invCollected <= 0) continue;
    const invTotal = paidInvoiceTotalMap.get(item.invoiceId.toString()) || invCollected;
    const ratio = invTotal > 0 ? Math.min(1, invCollected / invTotal) : 1;
    const attributed = roundMoney(item.lineTotal * ratio);

    if (item.itemType === 'LAB_TEST' || item.itemType === 'LABORATORY') {
      const k = item.descriptionEn;
      const cur = revenueByTestMap.get(k) || { testName: k, quantity: 0, collectedRevenue: 0 };
      cur.quantity += item.quantity;
      cur.collectedRevenue = roundMoney(cur.collectedRevenue + attributed);
      revenueByTestMap.set(k, cur);
    } else if (item.itemType === 'MEDICINE') {
      const k = item.descriptionEn;
      const cur = revenueByMedicineMap.get(k) || { medicineName: k, quantity: 0, collectedRevenue: 0 };
      cur.quantity += item.quantity;
      cur.collectedRevenue = roundMoney(cur.collectedRevenue + attributed);
      revenueByMedicineMap.set(k, cur);
    }
  }

  const labInvoices = invoices.filter((i) => i.invoiceCategory === 'LABORATORY');
  const labPayments = completedPayments.filter((p) => p.invoiceId?.invoiceCategory === 'LABORATORY');
  const ultrasoundInvoices = invoices.filter((i) => i.invoiceCategory === 'ULTRASOUND');
  const ultrasoundPayments = completedPayments.filter((p) => p.invoiceId?.invoiceCategory === 'ULTRASOUND');
  const medInvoices = invoices.filter((i) => ['PHARMACY', 'PHARMACY_WALK_IN'].includes(i.invoiceCategory));
  const medPayments = completedPayments.filter((p) => ['PHARMACY', 'PHARMACY_WALK_IN'].includes(p.invoiceId?.invoiceCategory));
  const walkInMedInvoices = invoices.filter((i) => i.invoiceCategory === 'PHARMACY_WALK_IN');
  const walkInMedPayments = completedPayments.filter((p) => p.invoiceId?.invoiceCategory === 'PHARMACY_WALK_IN');
  const prescriptionMedPayments = completedPayments.filter((p) => p.invoiceId?.invoiceCategory === 'PHARMACY');
  const registrationPayments = completedPayments.filter((p) => p.invoiceId?.invoiceCategory === 'REGISTRATION_CONSULTATION');

  const totalCollectedRevenue = roundMoney(completedPayments.reduce((s, p) => s + p.amount, 0));
  const totalReversedAmount = roundMoney(reversedPayments.reduce((s, p) => s + p.amount, 0));
  const totalInvoicedAmount = roundMoney(invoices.reduce((s, i) => s + i.totalAmount, 0));
  const pendingInvoices = invoices.filter((i) => ['UNPAID', 'PARTIALLY_PAID'].includes(i.status));
  const pendingBalanceAmount = roundMoney(
    pendingInvoices.reduce((s, i) => s + (i.balanceAmount || 0), 0)
  );
  const refundsTotal = roundMoney(refunds.reduce((s, r) => s + r.amount, 0));

  // Payment method breakdown (count + amount + share)
  const byMethodMap = new Map();
  for (const p of completedPayments) {
    const method = String(p.paymentMethod || 'UNKNOWN').toUpperCase();
    const cur = byMethodMap.get(method) || { method, txCount: 0, amount: 0 };
    cur.txCount += 1;
    cur.amount = roundMoney(cur.amount + p.amount);
    byMethodMap.set(method, cur);
  }
  const summaryByMethod = Array.from(byMethodMap.values())
    .map((m) => ({
      ...m,
      sharePct: totalCollectedRevenue > 0 ? roundMoney((m.amount / totalCollectedRevenue) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  // Category breakdown (count + amount + share)
  const byCategoryMap = new Map();
  for (const p of completedPayments) {
    const category = p.invoiceId?.invoiceCategory || 'OTHER';
    const cur = byCategoryMap.get(category) || { category, txCount: 0, amount: 0 };
    cur.txCount += 1;
    cur.amount = roundMoney(cur.amount + p.amount);
    byCategoryMap.set(category, cur);
  }
  const revenueByCategory = Array.from(byCategoryMap.values())
    .map((c) => ({
      ...c,
      sharePct: totalCollectedRevenue > 0 ? roundMoney((c.amount / totalCollectedRevenue) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  // Strict Receptionist/Cashier breakdown (grouped by actual `Payment.collectedBy`)
  const byReceptionistMap = new Map();
  for (const p of allPaymentsInWindow) {
    const colId = p.collectedBy?._id?.toString() || 'UNKNOWN';
    const colName = p.collectedBy?.displayName || p.collectedBy?.username || 'Unknown Staff';
    const colUsername = p.collectedBy?.username || '';
    const colRole = p.collectedBy?.role || '';
    const cur = byReceptionistMap.get(colId) || {
      receptionistId: colId,
      receptionistName: colName,
      username: colUsername,
      role: colRole,
      totalTransactions: 0,
      completedCount: 0,
      reversedCount: 0,
      totalRevenue: 0,
      byMethod: {},
    };
    cur.totalTransactions += 1;
    if (p.status === 'COMPLETED') {
      cur.completedCount += 1;
      cur.totalRevenue = roundMoney(cur.totalRevenue + p.amount);
      const methodKey = String(p.paymentMethod || 'OTHER').toUpperCase();
      cur.byMethod[methodKey] = roundMoney((cur.byMethod[methodKey] || 0) + p.amount);
    } else if (p.status === 'REVERSED') {
      cur.reversedCount += 1;
    }
    byReceptionistMap.set(colId, cur);
  }

  const breakdownByReceptionist = Array.from(byReceptionistMap.values())
    .map((r) => ({
      ...r,
      sharePct:
        totalCollectedRevenue > 0 ? roundMoney((r.totalRevenue / totalCollectedRevenue) * 100) : 0,
    }))
    .sort((a, b) => b.totalRevenue - a.totalRevenue);

  // Daily revenue trend synced strictly to filtered completed payments
  const dailyMap = new Map();
  for (const p of completedPayments) {
    const ymd = getLocalYmd(new Date(p.collectedAt), tz);
    const cur = dailyMap.get(ymd) || { date: ymd, label: ymd.slice(5), value: 0, txCount: 0 };
    cur.value = roundMoney(cur.value + p.amount);
    cur.txCount += 1;
    dailyMap.set(ymd, cur);
  }
  const dailyTrend = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

  // Build dropdown options with real transaction counts in current period
  const countByCollectorMap = new Map(
    (collectorCountsAgg || [])
      .filter((x) => x._id)
      .map((x) => [x._id.toString(), { txCount: x.txCount, completedAmount: roundMoney(x.completedAmount) }])
  );
  const receptionistOptions = allAccountUsers.map((u) => {
    const id = u._id.toString();
    const stats = countByCollectorMap.get(id) || { txCount: 0, completedAmount: 0 };
    return {
      id,
      username: u.username,
      displayName: u.displayName || u.username,
      role: u.role,
      isActive: Boolean(u.isActive),
      shortId: id.slice(-6).toUpperCase(),
      txCount: stats.txCount,
      completedAmount: stats.completedAmount,
    };
  });

  const availableMethodsSet = new Set([
    ...(settings.enabledPaymentMethods || []),
    'CASH',
    'TELEBIRR',
    'CBE_BIRR',
    'BANK_TRANSFER',
    'POS_CARD',
    'INSURANCE',
    ...summaryByMethod.map((m) => m.method),
  ]);

  const formattedTransactions = allPaymentsInWindow.map((p) => {
    const isWalkIn = p.invoiceId?.customerType === 'WALK_IN' || !p.patientId;
    const patientName = isWalkIn
      ? p.invoiceId?.walkInCustomerName || 'Walk-In Customer'
      : p.patientId?.fullName || '';
    const patientCode = isWalkIn ? 'WALK-IN' : p.patientId?.patientCode || '';
    const receptionistId = p.collectedBy?._id?.toString() || '';
    const receptionistUsername = p.collectedBy?.username || '';
    const receptionistName = p.collectedBy?.displayName || receptionistUsername || 'Unknown';
    return {
      paymentNumber: p.paymentNumber,
      invoiceNumber: p.invoiceId?.invoiceNumber || '',
      category: p.invoiceId?.invoiceCategory || '',
      patient: patientName,
      patientCode,
      amount: roundMoney(p.amount),
      paymentMethod: p.paymentMethod,
      externalTransactionRef: p.externalTransactionRef || '',
      status: p.status,
      collectedAt: p.collectedAt,
      cashier: receptionistName,
      receptionistId,
      receptionistUsername,
      receptionistRole: p.collectedBy?.role || '',
    };
  });

  return {
    dateWindow: win,
    currency: settings.currency,
    section,
    filters: {
      receptionistId: isSpecificReceptionist ? rawReceptionistId : 'ALL',
      paymentMethod: isSpecificMethod ? rawPaymentMethod : 'ALL',
      status: isSpecificStatus ? rawStatus : 'ALL',
      section,
    },
    selectedReceptionist,
    receptionistOptions,
    availablePaymentMethods: Array.from(availableMethodsSet).sort(),
    clinicInfo: {
      clinicNameEn: settings.clinicNameEn || 'Bethzatha Medium Clinic',
      clinicNameAm: settings.clinicNameAm || 'ቤተዛታ መካከለኛ ክሊኒክ',
      address: settings.address || '',
      phone: settings.phone || '',
      email: settings.email || '',
      timezone: tz,
      currency: settings.currency || 'ETB',
    },
    overall: {
      totalCollectedRevenue,
      totalReversedAmount,
      totalInvoicedAmount,
      totalTransactions: allPaymentsInWindow.length,
      paidTransactionsCount: completedPayments.length,
      reversedTransactionsCount: reversedPayments.length,
      pendingTransactionsCount: pendingInvoices.length,
      pendingBalanceAmount,
      ultrasoundRevenue: roundMoney(ultrasoundPayments.reduce((s, p) => s + p.amount, 0)),
      totalInvoices: invoices.length,
      paidInvoicesCount: invoices.filter((i) => i.status === 'PAID').length,
      unpaidInvoicesCount: invoices.filter((i) => i.status === 'UNPAID').length,
      partiallyPaidInvoicesCount: invoices.filter((i) => i.status === 'PARTIALLY_PAID').length,
      refundsCount: refunds.length,
      refundsTotal,
      summaryByMethod,
      revenueByCategory,
      breakdownByReceptionist,
      dailyTrend,
      cashierTransactions: formattedTransactions,
      refunds: refunds.map((r) => ({
        refundNumber: r.refundNumber,
        invoiceNumber: r.invoiceId?.invoiceNumber || '',
        amount: r.amount,
        reason: r.reason,
        approvedBy: r.approvedBy?.displayName || r.approvedBy?.username || '',
        processedBy: r.processedBy?.displayName || r.processedBy?.username || '',
        processedAt: r.processedAt,
      })),
    },
    laboratory: {
      collectedRevenue: roundMoney(labPayments.reduce((s, p) => s + p.amount, 0)),
      invoicedAmount: roundMoney(labInvoices.reduce((s, i) => s + i.totalAmount, 0)),
      outstandingBalance: roundMoney(
        labInvoices
          .filter((i) => ['UNPAID', 'PARTIALLY_PAID'].includes(i.status))
          .reduce((s, i) => s + i.balanceAmount, 0)
      ),
      revenueByTestType: Array.from(revenueByTestMap.values()).sort(
        (a, b) => b.collectedRevenue - a.collectedRevenue
      ),
      invoices: labInvoices,
      paymentsReceived: labPayments,
    },
    ultrasound: {
      collectedRevenue: roundMoney(ultrasoundPayments.reduce((s, p) => s + p.amount, 0)),
      invoicedAmount: roundMoney(ultrasoundInvoices.reduce((s, i) => s + i.totalAmount, 0)),
      outstandingBalance: roundMoney(
        ultrasoundInvoices
          .filter((i) => ['UNPAID', 'PARTIALLY_PAID'].includes(i.status))
          .reduce((s, i) => s + i.balanceAmount, 0)
      ),
      invoices: ultrasoundInvoices,
      paymentsReceived: ultrasoundPayments,
    },
    medicine: {
      collectedRevenue: roundMoney(medPayments.reduce((s, p) => s + p.amount, 0)),
      clinicPrescriptionRevenue: roundMoney(prescriptionMedPayments.reduce((s, p) => s + p.amount, 0)),
      walkInPharmacyRevenue: roundMoney(walkInMedPayments.reduce((s, p) => s + p.amount, 0)),
      walkInSalesCount: walkInMedInvoices.length,
      registrationConsultationRevenue: roundMoney(registrationPayments.reduce((s, p) => s + p.amount, 0)),
      invoicedAmount: roundMoney(medInvoices.reduce((s, i) => s + i.totalAmount, 0)),
      outstandingBalance: roundMoney(
        medInvoices
          .filter((i) => ['UNPAID', 'PARTIALLY_PAID'].includes(i.status))
          .reduce((s, i) => s + i.balanceAmount, 0)
      ),
      revenueByMedicine: Array.from(revenueByMedicineMap.values()).sort(
        (a, b) => b.collectedRevenue - a.collectedRevenue
      ),
      invoices: medInvoices,
      paymentsReceived: medPayments,
    },
  };
};

export const formatFinancialExportPayload = (report, section = 'ALL') => {
  const currency = report.currency || 'ETB';
  if (section === 'LABORATORY') {
    return {
      title: 'Laboratory Financial Report',
      dateWindow: report.dateWindow,
      columns: [
        { key: 'testName', label: 'Laboratory Test', width: 30 },
        { key: 'quantity', label: 'Orders', width: 12 },
        { key: 'collectedRevenue', label: `Collected Revenue (${currency})`, width: 22 },
      ],
      rows: report.laboratory.revenueByTestType,
      summary: {
        CollectedRevenue: `${report.laboratory.collectedRevenue} ${currency}`,
        InvoicedAmount: `${report.laboratory.invoicedAmount} ${currency}`,
        OutstandingUnpaid: `${report.laboratory.outstandingBalance} ${currency}`,
      },
    };
  }
  if (section === 'MEDICINE') {
    return {
      title: 'Medicine Financial Report',
      dateWindow: report.dateWindow,
      columns: [
        { key: 'medicineName', label: 'Medicine', width: 30 },
        { key: 'quantity', label: 'Units Paid', width: 12 },
        { key: 'collectedRevenue', label: `Collected Revenue (${currency})`, width: 22 },
      ],
      rows: report.medicine.revenueByMedicine,
      summary: {
        CollectedRevenue: `${report.medicine.collectedRevenue} ${currency}`,
        InvoicedAmount: `${report.medicine.invoicedAmount} ${currency}`,
        OutstandingUnpaid: `${report.medicine.outstandingBalance} ${currency}`,
      },
    };
  }
  return {
    title: 'Overall Financial & Cashier Transaction Report',
    dateWindow: report.dateWindow,
    columns: [
      { key: 'paymentNumber', label: 'Payment #', width: 18 },
      { key: 'invoiceNumber', label: 'Invoice #', width: 18 },
      { key: 'category', label: 'Department', width: 22 },
      { key: 'patient', label: 'Patient', width: 22 },
      { key: 'paymentMethod', label: 'Method', width: 12 },
      { key: 'status', label: 'Status', width: 12 },
      { key: 'amount', label: `Amount (${currency})`, width: 14 },
      { key: 'cashier', label: 'Cashier', width: 18 },
    ],
    rows: report.overall.cashierTransactions,
    summary: {
      CollectedRevenue: `${report.overall.totalCollectedRevenue} ${currency}`,
      InvoicedTotal: `${report.overall.totalInvoicedAmount} ${currency}`,
      PaidInvoices: report.overall.paidInvoicesCount,
      UnpaidInvoices: report.overall.unpaidInvoicesCount,
      Refunds: `${report.overall.refundsTotal} ${currency}`,
    },
  };
};

/* -------------------------------------------------------------------------- */
/* 5. 8 OPERATIONAL REPORTS                                                   */
/* -------------------------------------------------------------------------- */

export const getOperationalReport = async (query = {}, viewerRole = ROLES.SYSTEM_ADMIN) => {
  const settings = await getOrCreateGlobalSettings();
  const win = resolveDateWindow(query, settings.timezone);
  const range = mongoRange(win);
  const type = query.type || 'PATIENT_REGISTRATION';

  let title = '';
  let columns = [];
  let rows = [];
  let summary = {};

  if (type === 'PATIENT_REGISTRATION') {
    title = 'Patient Registration Report';
    const docs = await Patient.find(buildWindowDateClause(win, ['createdAt']) || {})
      .sort({ createdAt: -1 })
      .populate('registeredBy', 'username displayName')
      .lean();
    columns = [
      { key: 'patientCode', label: 'Patient ID', width: 14 },
      { key: 'fullName', label: 'Full Name', width: 24 },
      { key: 'sex', label: 'Sex', width: 10 },
      { key: 'ageYears', label: 'Age', width: 8 },
      { key: 'phone', label: 'Phone', width: 16 },
      { key: 'address', label: 'Address', width: 20 },
      { key: 'createdAt', label: 'Registered', width: 20 },
    ];
    rows = docs.map((d) => ({
      patientCode: d.patientCode,
      fullName: d.fullName,
      sex: d.sex,
      ageYears: d.ageYears ?? '',
      phone: d.phone,
      address: d.address || '',
      createdAt: new Date(d.createdAt).toLocaleString(),
    }));
    summary = { totalRegistrations: rows.length };
  } else if (type === 'PATIENT_VISIT') {
    title = 'Patient Visit Report';
    const docs = await PatientVisit.find(buildWindowDateClause(win, ['createdAt']) || {})
      .sort({ createdAt: -1 })
      .populate('patientId', 'patientCode fullName')
      .populate('assignedDoctorId', 'username displayName')
      .lean();
    columns = [
      { key: 'visitNumber', label: 'Visit #', width: 18 },
      { key: 'patientCode', label: 'Patient ID', width: 14 },
      { key: 'patientName', label: 'Patient', width: 22 },
      { key: 'tokenNumber', label: 'Token', width: 10 },
      { key: 'status', label: 'Workflow Status', width: 22 },
      { key: 'doctor', label: 'Doctor', width: 18 },
      { key: 'createdAt', label: 'Date', width: 20 },
    ];
    rows = docs.map((d) => ({
      visitNumber: d.visitNumber,
      patientCode: d.patientId?.patientCode || '',
      patientName: d.patientId?.fullName || '',
      tokenNumber: d.tokenNumber,
      status: d.status,
      doctor: d.assignedDoctorId?.displayName || d.assignedDoctorId?.username || '—',
      createdAt: new Date(d.createdAt).toLocaleString(),
    }));
    summary = { totalVisits: rows.length };
  } else if (type === 'OPD_CONSULTATION') {
    title = 'OPD Consultation Report';
    const docs = await Consultation.find(buildWindowDateClause(win, ['createdAt']) || {})
      .sort({ createdAt: -1 })
      .populate('patientId', 'patientCode fullName')
      .populate('visitId', 'visitNumber')
      .populate('doctorId', 'username displayName')
      .lean();
    columns = [
      { key: 'visitNumber', label: 'Visit #', width: 18 },
      { key: 'patient', label: 'Patient', width: 22 },
      { key: 'chiefComplaint', label: 'Chief Complaint', width: 26 },
      { key: 'assessment', label: 'Assessment', width: 26 },
      { key: 'clinicalStatus', label: 'Status', width: 14 },
      { key: 'doctor', label: 'Doctor', width: 18 },
    ];
    rows = docs.map((d) => ({
      visitNumber: d.visitId?.visitNumber || '',
      patient: d.patientId?.fullName || '',
      chiefComplaint: d.chiefComplaint || '',
      assessment: d.assessment || '',
      clinicalStatus: d.clinicalStatus,
      doctor: d.doctorId?.displayName || d.doctorId?.username || '',
    }));
    summary = { totalConsultations: rows.length };
  } else if (type === 'LABORATORY' || type === 'RADIOLOGY') {
    const dept = type === 'RADIOLOGY' ? 'RADIOLOGY' : 'LABORATORY';
    title = dept === 'RADIOLOGY' ? 'Radiology Investigation Report' : 'Laboratory Test Report';
    const items = await LaboratoryRequestItem.find({
      departmentTypeSnapshot: dept,
      ...(buildWindowDateClause(win, ['createdAt']) || {}),
    })
      .sort({ createdAt: -1 })
      .populate({
        path: 'labRequestId',
        populate: [
          { path: 'patientId', select: 'patientCode fullName' },
          { path: 'orderedByDoctorId', select: 'username displayName' },
        ],
      })
      .lean();
    const results = await LaboratoryResult.find({
      labRequestItemId: { $in: items.map((i) => i._id) },
    })
      .populate('verifiedBy', 'username displayName')
      .lean();
    const resMap = new Map(results.map((r) => [r.labRequestItemId.toString(), r]));

    columns = [
      { key: 'requestNumber', label: 'Request #', width: 18 },
      { key: 'patient', label: 'Patient', width: 22 },
      { key: 'testName', label: 'Test / Exam', width: 24 },
      { key: 'itemStatus', label: 'Item Status', width: 16 },
      { key: 'resultStatus', label: 'Report Status', width: 16 },
      { key: 'summaryText', label: dept === 'RADIOLOGY' ? 'Impression' : 'Interpretation', width: 28 },
    ];
    rows = items.map((i) => {
      const r = resMap.get(i._id.toString());
      return {
        requestNumber: i.labRequestId?.requestNumber || '',
        patient: i.labRequestId?.patientId?.fullName || '',
        testName: i.testNameSnapshotEn,
        itemStatus: i.itemStatus,
        resultStatus: r?.resultStatus || 'PENDING',
        summaryText: dept === 'RADIOLOGY' ? r?.impression || '—' : r?.interpretation || '—',
      };
    });
    summary = { totalRecords: rows.length };
  } else if (type === 'MEDICINE_DISPENSING') {
    title = 'Medicine Dispensing Report';
    const txs = await StockTransaction.find({
      transactionType: 'DISPENSING',
      ...(buildWindowDateClause(win, ['occurredAt']) || {}),
    })
      .sort({ occurredAt: -1 })
      .populate('medicineId', 'sku genericName unit')
      .populate('batchId', 'batchNumber expiryDate')
      .populate('responsibleUserId', 'username displayName')
      .lean();
    columns = [
      { key: 'transactionNumber', label: 'Tx #', width: 18 },
      { key: 'medicine', label: 'Medicine', width: 24 },
      { key: 'batchNumber', label: 'Batch #', width: 16 },
      { key: 'quantity', label: 'Dispensed Qty', width: 14 },
      { key: 'referenceNumber', label: 'Rx #', width: 18 },
      { key: 'user', label: 'Dispenser', width: 18 },
      { key: 'occurredAt', label: 'Date', width: 20 },
    ];
    rows = txs.map((tx) => ({
      transactionNumber: tx.transactionNumber,
      medicine: tx.medicineId?.genericName || '',
      batchNumber: tx.batchId?.batchNumber || '',
      quantity: Math.abs(tx.quantityChange),
      referenceNumber: tx.referenceNumber || '',
      user: tx.responsibleUserId?.displayName || tx.responsibleUserId?.username || '',
      occurredAt: new Date(tx.occurredAt).toLocaleString(),
    }));
    summary = {
      totalDispensings: rows.length,
      totalUnitsDispensed: rows.reduce((s, r) => s + r.quantity, 0),
    };
  } else if (type === 'INVENTORY') {
    title = 'Current Inventory Batch Report';
    const batches = await InventoryBatch.find({})
      .sort({ expiryDate: 1 })
      .populate('medicineId', 'sku genericName unit sellingPrice')
      .lean();
    columns = [
      { key: 'sku', label: 'SKU', width: 14 },
      { key: 'medicine', label: 'Medicine', width: 24 },
      { key: 'batchNumber', label: 'Batch #', width: 16 },
      { key: 'remainingQuantity', label: 'Remaining', width: 12 },
      { key: 'expiryDate', label: 'Expiry Date', width: 14 },
      { key: 'status', label: 'Status', width: 14 },
    ];
    rows = batches.map((b) => ({
      sku: b.medicineId?.sku || '',
      medicine: b.medicineId?.genericName || '',
      batchNumber: b.batchNumber,
      remainingQuantity: b.remainingQuantity,
      expiryDate: b.expiryDate ? new Date(b.expiryDate).toISOString().slice(0, 10) : 'UNVERIFIED',
      status: b.status,
    }));
    summary = { totalBatches: rows.length };
  } else {
    // USER_ACTIVITY
    title = 'User Activity Audit Report';
    const auditFilter = {
      ...(range ? { timestamp: range } : {}),
      ...(viewerRole === ROLES.DEVELOPER
        ? {}
        : {
            actorRole: { $ne: ROLES.DEVELOPER },
            action: {
              $nin: [
                'DEVELOPER_ACCOUNT_PROVISIONED',
                'DEVELOPER_ACCESS_UPDATED',
                'DEVELOPER_STATUS_VIEWED',
              ],
            },
          }),
    };
    const logs = await AuditLog.find(auditFilter)
      .sort({ timestamp: -1 })
      .limit(200)
      .lean();
    columns = [
      { key: 'timestamp', label: 'Timestamp', width: 20 },
      { key: 'actor', label: 'User', width: 18 },
      { key: 'actorRole', label: 'Role', width: 16 },
      { key: 'action', label: 'Action', width: 26 },
      { key: 'entityType', label: 'Module', width: 18 },
      { key: 'status', label: 'Outcome', width: 12 },
    ];
    rows = logs.map((l) => ({
      timestamp: new Date(l.timestamp).toLocaleString(),
      actor: l.actorUsernameSnapshot,
      actorRole: l.actorRole,
      action: l.action,
      entityType: l.entityType,
      status: l.status,
    }));
    summary = { totalEvents: rows.length };
  }

  return { type, title, dateWindow: win, columns, rows, summary };
};

/* -------------------------------------------------------------------------- */
/* 6. GENERIC TABLE -> PDF & EXCEL EXPORTERS                                  */
/* -------------------------------------------------------------------------- */

const inferOperationalColFmt = (col) => {
  const k = String(col?.key || '').toLowerCase();
  if (/(amount|price|cost|revenue|subtotal|discount|totalvalue)/.test(k)) return '#,##0.00';
  if (/(quantity|remaining|ageyears|tokennumber)/.test(k)) return '#,##0';
  return null;
};

export const generateTablePdfBuffer = async (
  { title, dateWindow, columns = [], rows = [], summary = {} },
  options = {}
) => {
  const settings = await getOrCreateGlobalSettings();
  const clinicName = settings.clinicNameEn || 'Bethzatha Medium Clinic';
  const tz = dateWindow?.timezone || settings.timezone || 'Africa/Addis_Ababa';
  const defaultLayout = columns.length > 7 ? 'landscape' : 'portrait';
  const orientation = resolveOrientation(options.orientation, defaultLayout);
  const preparedBy = options.preparedBy || '';
  const reportTitle = title || 'Operational Report';
  const generatedAt = new Date();
  const periodStr = fmtPeriodWindow(dateWindow);

  const { doc, finalizeToBuffer } = createA4PdfDocument({
    orientation,
    title: `${clinicName} — ${reportTitle}`,
    author: clinicName,
    subject: 'Operational Analytics Report',
  });

  drawA4ClinicHeader(doc, {
    clinicInfo: settings,
    reportTitle,
    subtitle: `Operational Analytics Export · ${rows.length} record(s)`,
    dateWindow,
    branch: 'Main Clinic',
    generatedAt,
    preparedBy,
    accentTone: 'blue',
  });

  const kpiCards = Object.entries(summary || {}).map(([k, v]) => ({
    label: k
      .replace(/([A-Z])/g, ' $1')
      .replace(/^./, (s) => s.toUpperCase())
      .trim(),
    value: typeof v === 'number' ? v.toLocaleString('en-US') : String(v ?? '—'),
    tone: 'blue',
  }));
  if (kpiCards.length > 0) {
    drawA4KpiSummaryGrid(doc, kpiCards);
  }

  drawA4SectionTitle(doc, `${reportTitle} — Records`, {
    tone: 'blue',
    badge: `${rows.length} Record(s)`,
  });

  drawA4TransactionTable(doc, {
    columns: columns.map((c) => {
      const isNum = Boolean(inferOperationalColFmt(c));
      return {
        key: c.key,
        label: c.label,
        flex: Math.max(0.75, (Number(c.width) || 16) / 14),
        align: isNum ? 'right' : 'left',
      };
    }),
    rows,
    emptyMessage: 'No operational records match the selected date range.',
    continuation: { clinicName, reportTitle, periodStr },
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

export const generateTableExcelBuffer = async ({ title, dateWindow, columns = [], rows = [], summary = {} }) => {
  const settings = await getOrCreateGlobalSettings();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.clinicNameEn || 'Bethzatha Medium Clinic';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sanitizeSheetName(title, 'Operational Report'), {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  const colDefs = columns.map((c) => ({
    ...c,
    numFmt: inferOperationalColFmt(c),
    wrap: /(complaint|assessment|summary|interpretation|impression|address|notes)/i.test(String(c.key || '')),
  }));

  sheet.columns = colDefs.map((c) => ({ width: Math.max(12, Number(c.width) || 16) }));

  addClinicExcelBanner(sheet, {
    clinicName: settings.clinicNameEn || 'BETHZATHA MEDIUM CLINIC',
    title: title || 'Operational Report',
    subtitle: `Period: ${dateWindow?.startDate || 'All'} to ${dateWindow?.endDate || 'Present'} (${dateWindow?.timezone || settings.timezone || 'Africa/Addis_Ababa'})  |  Records: ${rows.length}  |  Generated: ${new Date().toLocaleString()}`,
    colCount: colDefs.length,
    workbook,
    includeLogo: true,
  });

  const headerRow = sheet.addRow(colDefs.map((c) => c.label));
  styleExcelHeaderAndFreeze(sheet, headerRow, colDefs.length, CLINIC_EXCEL_COLORS.navy);

  rows.forEach((r, idx) => {
    const vals = colDefs.map((c) => {
      const v = r[c.key];
      if (c.numFmt && v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))) {
        return Number(v);
      }
      return v ?? '';
    });
    const row = sheet.addRow(vals);
    row.height = 19;
    styleExcelDataRow(row, idx, colDefs);
  });

  // Auto-filter spans header row through last data row (no merged data rows)
  sheet.autoFilter = {
    from: { row: headerRow.number, column: 1 },
    to: { row: Math.max(headerRow.number, headerRow.number + rows.length), column: Math.max(1, colDefs.length) },
  };

  const summaryEntries = Object.entries(summary || {});
  if (summaryEntries.length > 0) {
    sheet.addRow([]);
    const sumHdr = sheet.addRow(['Report Summary Metric', 'Value']);
    sumHdr.font = { bold: true, color: { argb: CLINIC_EXCEL_COLORS.white }, size: 9.5 };
    [1, 2].forEach((c) => {
      sumHdr.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: CLINIC_EXCEL_COLORS.teal } };
    });
    summaryEntries.forEach(([k, v], i) => {
      const sr = sheet.addRow([
        k.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase()).trim(),
        typeof v === 'number' ? v : String(v ?? ''),
      ]);
      styleExcelDataRow(sr, i, [{}, typeof v === 'number' ? { numFmt: Number.isInteger(v) ? '#,##0' : '#,##0.00' } : {}]);
      sr.getCell(1).font = { bold: true, size: 9.5, color: { argb: CLINIC_EXCEL_COLORS.text } };
    });
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
};

/* -------------------------------------------------------------------------- */
/* 8. CLINIC SETTINGS                                                         */
/* -------------------------------------------------------------------------- */

export const getClinicSettings = async () => {
  const doc = await getOrCreateGlobalSettings();
  await doc.populate([
    { path: 'updatedBy', select: 'username displayName' },
    { path: 'registrationFeeUpdatedBy', select: 'username displayName' },
    { path: 'receptionMaxReportDaysUpdatedBy', select: 'username displayName' },
    { path: 'bedAdmissionFeeUpdatedBy', select: 'username displayName' },
  ]);
  return doc.toObject();
};

export const updateClinicSettings = async (payload, actor, reqMeta = {}) => {
  const settings = await getOrCreateGlobalSettings();
  const prevRegFee = Number(settings.registrationFee ?? 100);
  const prevMaxDays = Number(settings.receptionMaxReportDays ?? 7);
  const prevBedFee = Number(settings.bedAdmissionDailyFee ?? 400);
  const prevUsFee = Number(settings.ultrasoundFee ?? 500);
  const prevUsServicesJson = JSON.stringify(settings.ultrasoundServices || []);
  const now = new Date();

  for (const [k, v] of Object.entries(payload)) {
    if (v !== undefined) settings[k] = v;
  }

  if (Array.isArray(payload.ultrasoundServices)) {
    const seen = new Set();
    const cleaned = [];
    for (const s of payload.ultrasoundServices) {
      const name = String(s?.examinationType || '').trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      cleaned.push({
        examinationType: name,
        price: Number(s.price),
        isActive: s.isActive !== false,
      });
    }
    settings.ultrasoundServices = cleaned;
    settings.ultrasoundExamTypes = cleaned.filter((s) => s.isActive).map((s) => s.examinationType);
  } else if (Array.isArray(payload.ultrasoundExamTypes)) {
    const existingMap = new Map(
      (settings.ultrasoundServices || []).map((s) => [String(s.examinationType || '').trim().toLowerCase(), s])
    );
    const defaultPrice = Number(settings.ultrasoundFee ?? 500);
    settings.ultrasoundServices = payload.ultrasoundExamTypes
      .map((raw) => String(raw || '').trim())
      .filter(Boolean)
      .map((name) => {
        const prev = existingMap.get(name.toLowerCase());
        return {
          examinationType: name,
          price: prev ? Number(prev.price) : defaultPrice,
          isActive: true,
        };
      });
  }

  if (
    (payload.ultrasoundFee !== undefined && Number(payload.ultrasoundFee) !== prevUsFee) ||
    JSON.stringify(settings.ultrasoundServices || []) !== prevUsServicesJson
  ) {
    settings.ultrasoundFeeUpdatedAt = now;
    settings.ultrasoundFeeUpdatedBy = actor._id;
  }

  if (payload.registrationFee !== undefined && Number(payload.registrationFee) !== prevRegFee) {
    settings.registrationFeeUpdatedAt = now;
    settings.registrationFeeUpdatedBy = actor._id;
  }
  if (payload.receptionMaxReportDays !== undefined && Number(payload.receptionMaxReportDays) !== prevMaxDays) {
    settings.receptionMaxReportDaysUpdatedAt = now;
    settings.receptionMaxReportDaysUpdatedBy = actor._id;
  }
  if (payload.bedAdmissionDailyFee !== undefined && Number(payload.bedAdmissionDailyFee) !== prevBedFee) {
    settings.bedAdmissionFeeUpdatedAt = now;
    settings.bedAdmissionFeeUpdatedBy = actor._id;
  }

  settings.updatedBy = actor._id;
  await settings.save();

  await recordAuditLog({
    actor,
    action: 'CLINIC_SETTINGS_UPDATED',
    entityType: 'Setting',
    entityId: settings._id,
    metadata: {
      updatedFields: Object.keys(payload),
      previousRegistrationFee: prevRegFee,
      newRegistrationFee: settings.registrationFee,
      previousReceptionMaxReportDays: prevMaxDays,
      newReceptionMaxReportDays: settings.receptionMaxReportDays,
      previousBedAdmissionDailyFee: prevBedFee,
      newBedAdmissionDailyFee: settings.bedAdmissionDailyFee,
      previousUltrasoundFee: prevUsFee,
      newUltrasoundFee: settings.ultrasoundFee,
      ultrasoundServicesCount: (settings.ultrasoundServices || []).length,
    },
    reqMeta,
  });

  const io = getIO();
  if (io) {
    io.emit('settings:updated', {
      clinicNameEn: settings.clinicNameEn,
      currency: settings.currency,
      bedAdmissionDailyFee: settings.bedAdmissionDailyFee,
      ultrasoundFee: settings.ultrasoundFee,
      ultrasoundServices: settings.ultrasoundServices || [],
    });
  }

  await settings.populate([
    { path: 'updatedBy', select: 'username displayName' },
    { path: 'registrationFeeUpdatedBy', select: 'username displayName' },
    { path: 'receptionMaxReportDaysUpdatedBy', select: 'username displayName' },
    { path: 'bedAdmissionFeeUpdatedBy', select: 'username displayName' },
    { path: 'ultrasoundFeeUpdatedBy', select: 'username displayName' },
  ]);

  return settings.toObject();
};
