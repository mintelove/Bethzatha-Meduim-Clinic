import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Search, CreditCard, Printer, Download, Send, Lock } from 'lucide-react';
import {
  GlassPanel,
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassButton,
  GlassModal,
  GlassNotification,
  GlassDateFilterBar,
} from '../../components/glass';
import {
  buildDateFilterQueryParams,
  parseDateFilterFromSearchParams,
  applyDateFilterToSearchParams,
} from '../../utils/dateFilter';
import { BetezataLogo } from '../../components/common/BetezataLogo';
import TransferReasonHighlight from '../../components/common/TransferReasonHighlight';
import { formatExactCurrency } from '../../utils/transferHighlight';
import { receptionService } from '../../services/reception.service';
import {
  useOpdDoctors,
  buildOpdDoctorSelectOptions,
} from '../../hooks/useOpdDoctors';
import { useSocket } from '../../context/SocketContext';
import { useTransferSuccess } from '../../context/TransferSuccessContext';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';

const createIdempotencyKey = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pay_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
};

export default function CashierPage() {
  const { t } = useTranslation();
  const socketCtx = useSocket();
  const [searchParams, setSearchParams] = useSearchParams();
  const { showTransferSuccess } = useTransferSuccess();

  const [tab, setTab] = useState(() => searchParams.get('tab') || 'invoices');
  const [policy, setPolicy] = useState({
    currency: 'ETB',
    allowPartialPayments: false,
    enabledPaymentMethods: ['CASH'],
  });

  const [invoices, setInvoices] = useState([]);
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState(null);

  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [statusFilter, setStatusFilter] = useState(() => searchParams.get('status') || 'ALL');
  const [categoryFilter, setCategoryFilter] = useState(() => searchParams.get('category') || 'ALL');
  const [dateFilter, setDateFilter] = useState(() =>
    parseDateFilterFromSearchParams(searchParams, 'ALL')
  );
  const loadSeqRef = useRef(0);

  const handleDateFilterChange = (nextFilter) => {
    setDateFilter(nextFilter);
    const params = new URLSearchParams(searchParams);
    ['preset', 'datePreset', 'date', 'singleDate', 'startDate', 'endDate', 'dateRanges'].forEach((k) =>
      params.delete(k)
    );
    applyDateFilterToSearchParams(params, nextFilter, 'ALL');
    setSearchParams(params, { replace: true });
  };

  // Collect payment modal
  const [selectedInvoiceDetails, setSelectedInvoiceDetails] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [externalRef, setExternalRef] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Receipt & optional post-payment OPD dispatch
  const [receipt, setReceipt] = useState(null);
  const [pendingOpdDispatch, setPendingOpdDispatch] = useState(null);
  const [opdDoctorSearch, setOpdDoctorSearch] = useState('');
  const [selectedDoctorId, setSelectedDoctorId] = useState('');
  const [sendingOpd, setSendingOpd] = useState(false);
  const {
    doctors: opdDoctors,
    loading: opdDoctorsLoading,
    error: opdDoctorsError,
  } = useOpdDoctors();

  useEffect(() => {
    const nextTab = searchParams.get('tab');
    const nextStatus = searchParams.get('status');
    const nextCategory = searchParams.get('category');
    const nextQ = searchParams.get('q');
    if (nextTab) setTab(nextTab);
    if (nextStatus) setStatusFilter(nextStatus);
    if (nextCategory) setCategoryFilter(nextCategory);
    if (nextQ !== null) setQ(nextQ);
  }, [searchParams]);

  const loadData = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const dateQuery = buildDateFilterQueryParams(dateFilter);
      const isAllDates = dateFilter.preset === 'ALL';
      const [pol, invData, payData] = await Promise.all([
        receptionService.getBillingPolicy(),
        receptionService.listInvoices({
          q: q.trim() || undefined,
          status: statusFilter,
          category: categoryFilter,
          limit: 50,
          ...dateQuery,
        }),
        receptionService.listPayments({
          q: q.trim() || undefined,
          limit: 50,
          ...(isAllDates ? {} : dateQuery),
        }),
      ]);
      if (seq !== loadSeqRef.current) return;
      setPolicy(pol);
      setInvoices(invData.invoices || []);
      setPayments(payData.payments || []);
      if (pol.enabledPaymentMethods?.length && !pol.enabledPaymentMethods.includes(paymentMethod)) {
        setPaymentMethod(pol.enabledPaymentMethods[0]);
      }
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load cashier data.',
      });
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [q, statusFilter, categoryFilter, paymentMethod, dateFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const refresh = () => loadData();
    socket.on('payment:confirmed', refresh);
    socket.on('ultrasound:requested', refresh);
    return () => {
      socket.off('payment:confirmed', refresh);
      socket.off('ultrasound:requested', refresh);
    };
  }, [socketCtx?.socket, loadData]);

  const openCollectModal = useCallback(async (inv) => {
    try {
      const details = await receptionService.getInvoiceDetails(inv._id);
      setSelectedInvoiceDetails(details);
      const lockedAmt =
        details.authoritativeAmount != null
          ? details.authoritativeAmount
          : details.invoice.balanceAmount;
      setPaymentAmount(String(lockedAmt));
      setExternalRef('');
      setIdempotencyKey(createIdempotencyKey());
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load invoice details.',
      });
    }
  }, []);

  useEffect(() => {
    const deepInvoiceId = searchParams.get('invoiceId');
    if (deepInvoiceId) {
      openCollectModal({ _id: deepInvoiceId });
    }
  }, [searchParams, openCollectModal]);

  const handleConfirmPayment = async (e) => {
    e.preventDefault();
    if (!selectedInvoiceDetails?.invoice) return;
    const isLocked = Boolean(
      selectedInvoiceDetails.isAmountLocked ||
        selectedInvoiceDetails.paymentTransfer?.isPaymentLocked ||
        !policy.allowPartialPayments
    );
    const submitAmount = isLocked
      ? Number(
          selectedInvoiceDetails.authoritativeAmount ??
            selectedInvoiceDetails.invoice.balanceAmount
        )
      : Number(paymentAmount);
    setSubmitting(true);
    try {
      const res = await receptionService.confirmPayment(
        {
          invoiceId: selectedInvoiceDetails.invoice._id,
          amount: submitAmount,
          paymentMethod,
          externalTransactionRef: externalRef.trim(),
        },
        idempotencyKey
      );
      const invSnapshot = selectedInvoiceDetails.invoice;
      setSelectedInvoiceDetails(null);
      setReceipt(res.receipt);
      if (
        invSnapshot.invoiceCategory === 'REGISTRATION_CONSULTATION' &&
        invSnapshot.visitId?._id &&
        invSnapshot.visitId?.status === 'AWAITING_REGISTRATION_PAYMENT'
      ) {
        setPendingOpdDispatch({
          visitId: invSnapshot.visitId._id,
          visitNumber: invSnapshot.visitId.visitNumber,
          patientName: invSnapshot.patientId?.fullName || 'Patient',
          patientCode: invSnapshot.patientId?.patientCode || '',
        });
      } else {
        setPendingOpdDispatch(null);
      }
      setFeedback({
        type: 'success',
        message: `Payment ${res.payment.paymentNumber} confirmed. Receipt ${res.receipt.receiptNumber} issued.`,
      });
      const categoryDescMap = {
        LABORATORY: 'Payment confirmed and paid request sent to Laboratory/Radiology.',
        ULTRASOUND: 'Payment confirmed. OPD Doctor notified and paid request unlocked for Ultrasound Examination.',
        MEDICINE: 'Payment confirmed and prescription unlocked for Pharmacy dispensing.',
      };
      showTransferSuccess({
        title: 'PAYMENT CONFIRMED SUCCESSFULLY!',
        description:
          categoryDescMap[invSnapshot.invoiceCategory] ||
          'Payment confirmed and receipt issued cleanly.',
        meta: [
          ...(res.receipt?.receiptNumber
            ? [{ label: 'Receipt', value: res.receipt.receiptNumber }]
            : []),
          {
            label: 'Amount',
            value: `${Number(res.payment?.amount ?? paymentAmount).toFixed(2)} ${policy.currency || 'ETB'}`,
          },
        ],
        dedupeKey: `cashier-pay:${res.payment?._id || invSnapshot._id}`,
      });
      loadData();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Payment confirmation failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const openReceipt = async (receiptId) => {
    try {
      const rcp = await receptionService.getReceipt(receiptId);
      setReceipt(rcp);
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load receipt.',
      });
    }
  };

  const handleDownloadPdf = async (receiptId, receiptNumber) => {
    const blob = await receptionService.downloadReceiptPdf(receiptId);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${receiptNumber || 'receipt'}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const invoiceColumns = [
    {
      key: 'invoiceNumber',
      header: t('cashier.invoiceNumber'),
      render: (row) => <code>{row.invoiceNumber}</code>,
    },
    {
      key: 'patient',
      header: t('patients.fullName'),
      render: (row) => (
        <div>
          <div style={{ fontWeight: 700 }}>
            {row.patientId?.fullName || row.walkInCustomerName || 'Walk-in Customer'}
          </div>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            {row.patientId?.patientCode || (row.customerType === 'WALK_IN' ? 'WALK-IN POS' : '')}
          </div>
        </div>
      ),
    },
    {
      key: 'invoiceCategory',
      header: t('cashier.category'),
      render: (row) => (
        <div>
          <span className="glass-sidebar__badge">{row.invoiceCategory}</span>
          {row.ultrasoundRequest?.examinationType && (
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.18rem' }}>
              {row.ultrasoundRequest.examinationType} · <code>{row.ultrasoundRequest.requestNumber}</code>
            </div>
          )}
          {row.visitId?.visitNumber && (
            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
              Visit: <code>{row.visitId.visitNumber}</code> · {row.createdAt ? new Date(row.createdAt).toLocaleString() : ''}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'totalAmount',
      header: t('cashier.total'),
      render: (row) => `${Number(row.totalAmount).toFixed(2)} ${policy.currency}`,
    },
    {
      key: 'balanceAmount',
      header: t('cashier.balance'),
      render: (row) => (
        <span style={{ fontWeight: 700 }}>
          {Number(row.balanceAmount).toFixed(2)} {policy.currency}
        </span>
      ),
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (row) => <span className="glass-sidebar__badge">{row.status}</span>,
    },
    {
      key: 'actions',
      header: t('common.actions'),
      render: (row) =>
        ['UNPAID', 'PARTIALLY_PAID'].includes(row.status) ? (
          <GlassButton
            size="sm"
            leftIcon={<CreditCard size={14} />}
            onClick={() => openCollectModal(row)}
          >
            {t('cashier.collectPayment')}
          </GlassButton>
        ) : (
          <GlassButton
            size="sm"
            variant="secondary"
            onClick={() => openCollectModal(row)}
          >
            {t('users.viewDetails')}
          </GlassButton>
        ),
    },
  ];

  const paymentColumns = [
    {
      key: 'paymentNumber',
      header: 'Payment #',
      render: (row) => <code>{row.paymentNumber}</code>,
    },
    {
      key: 'patient',
      header: t('patients.fullName'),
      render: (row) =>
        row.patientId?.fullName
          ? `${row.patientId.fullName} (${row.patientId.patientCode || ''})`
          : row.invoiceId?.invoiceCategory === 'PHARMACY_WALK_IN'
          ? 'Walk-in Pharmacy Customer'
          : '—',
    },
    {
      key: 'invoice',
      header: t('cashier.invoiceNumber'),
      render: (row) => row.invoiceId?.invoiceNumber || '—',
    },
    { key: 'paymentMethod', header: t('cashier.paymentMethod') },
    {
      key: 'amount',
      header: t('cashier.paidAmount'),
      render: (row) => `${Number(row.amount).toFixed(2)} ${policy.currency}`,
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (row) => <span className="glass-sidebar__badge">{row.status}</span>,
    },
    {
      key: 'receipt',
      header: t('cashier.viewReceipt'),
      render: (row) =>
        row.receiptId?._id ? (
          <GlassButton
            size="sm"
            variant="secondary"
            leftIcon={<Printer size={14} />}
            onClick={() => openReceipt(row.receiptId._id)}
          >
            {row.receiptId.receiptNumber}
          </GlassButton>
        ) : (
          '—'
        ),
    },
  ];

  const s = receipt?.snapshotData;

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.RECEPTIONIST'), t('nav.cashier')]}
        title={t('cashier.title')}
        description={t('cashier.subtitle')}
        actions={
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <GlassButton
              variant={tab === 'invoices' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setTab('invoices')}
            >
              {t('cashier.invoicesTab')}
            </GlassButton>
            <GlassButton
              variant={tab === 'payments' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setTab('payments')}
            >
              {t('cashier.paymentsTab')}
            </GlassButton>
          </div>
        }
      />

      {feedback && (
        <GlassNotification
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {tab === 'invoices' &&
        invoices.some(
          (inv) =>
            inv.invoiceCategory === 'ULTRASOUND' &&
            ['UNPAID', 'PARTIALLY_PAID'].includes(inv.status)
        ) && (
          <GlassPanel>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.7rem' }}>
              <div>
                <h3 style={{ fontSize: '0.98rem', fontWeight: 800 }}>
                  Ultrasound Payment Queue
                </h3>
                <p style={{ fontSize: '0.79rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                  Collect the configured ultrasound fee shown on each invoice to issue the official receipt, notify the requesting OPD Doctor, and unlock the examination.
                </p>
              </div>
              <span className="glass-sidebar__badge" style={{ background: 'var(--wf-pending-bg)', color: 'var(--wf-pending)' }}>
                {
                  invoices.filter(
                    (inv) =>
                      inv.invoiceCategory === 'ULTRASOUND' &&
                      ['UNPAID', 'PARTIALLY_PAID'].includes(inv.status)
                  ).length
                }{' '}
                Awaiting Payment
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap: '0.65rem' }}>
              {invoices
                .filter(
                  (inv) =>
                    inv.invoiceCategory === 'ULTRASOUND' &&
                    ['UNPAID', 'PARTIALLY_PAID'].includes(inv.status)
                )
                .map((inv) => (
                  <div
                    key={inv._id}
                    className="glass-surface"
                    style={{
                      padding: '0.8rem',
                      borderRadius: '12px',
                      border: '1px solid var(--wf-pending-border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.45rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                      <div>
                        <div style={{ fontWeight: 800, fontSize: '0.9rem' }}>
                          {inv.patientId?.fullName || 'Patient'} <code>{inv.patientId?.patientCode || ''}</code>
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                          {inv.ultrasoundRequest?.examinationType || 'Ultrasound Examination'} · Visit:{' '}
                          <code>{inv.visitId?.visitNumber || '—'}</code>
                        </div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          Referring Doctor:{' '}
                          <strong>
                            {inv.ultrasoundRequest?.requestedBy?.displayName ||
                              inv.ultrasoundRequest?.requestedBy?.username ||
                              'OPD Doctor'}
                          </strong>
                          {inv.ultrasoundRequest?.clinicalIndication
                            ? ` · Indication: ${inv.ultrasoundRequest.clinicalIndication}`
                            : ''}
                        </div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          {inv.ultrasoundRequest?.requestNumber ? `${inv.ultrasoundRequest.requestNumber} · ` : ''}
                          {new Date(inv.ultrasoundRequest?.createdAt || inv.createdAt).toLocaleString()}
                        </div>
                      </div>
                      <span className="glass-sidebar__badge" style={{ background: 'var(--wf-pending-bg)', color: 'var(--wf-pending)' }}>
                        AWAITING_PAYMENT
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.2rem' }}>
                      <strong
                        className="transfer-payment-required tabular-nums"
                        style={{ fontSize: '0.9rem' }}
                      >
                        PAYMENT REQUIRED: {formatExactCurrency(inv.balanceAmount ?? inv.totalAmount, policy.currency)}
                      </strong>
                      <GlassButton
                        size="sm"
                        leftIcon={<CreditCard size={14} />}
                        onClick={() => openCollectModal(inv)}
                      >
                        Collect Payment
                      </GlassButton>
                    </div>
                  </div>
                ))}
            </div>
          </GlassPanel>
        )}

      {tab === 'invoices' &&
        invoices.some(
          (inv) =>
            inv.invoiceCategory === 'BED_ADMISSION' &&
            ['UNPAID', 'PARTIALLY_PAID'].includes(inv.status)
        ) && (
          <GlassPanel>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.65rem' }}>
              <div>
                <h3 style={{ fontSize: '0.98rem', fontWeight: 800 }}>
                  Pending Clinic Bed Admission Payments (Before Discharge)
                </h3>
                <p style={{ fontSize: '0.79rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                  Separate inpatient bed admission charges. Collect the remaining balance to issue an official receipt and unlock patient discharge &amp; bed release.
                </p>
              </div>
              <span className="glass-sidebar__badge" style={{ background: 'var(--wf-pending-bg)', color: 'var(--wf-pending)' }}>
                {
                  invoices.filter(
                    (inv) =>
                      inv.invoiceCategory === 'BED_ADMISSION' &&
                      ['UNPAID', 'PARTIALLY_PAID'].includes(inv.status)
                  ).length
                }{' '}
                Pending Bed Admission
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(290px, 100%), 1fr))', gap: '0.65rem' }}>
              {invoices
                .filter(
                  (inv) =>
                    inv.invoiceCategory === 'BED_ADMISSION' &&
                    ['UNPAID', 'PARTIALLY_PAID'].includes(inv.status)
                )
                .map((inv) => {
                  const adm = inv.admission;
                  return (
                    <div
                      key={inv._id}
                      className="glass-surface"
                      style={{
                        padding: '0.78rem',
                        borderRadius: '12px',
                        border: '1px solid var(--wf-pending-border)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.4rem',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                        <div>
                          <div style={{ fontWeight: 800, fontSize: '0.9rem' }}>
                            {inv.patientId?.fullName || 'Patient'} <code>{inv.patientId?.patientCode || ''}</code>
                          </div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                            {adm?.admissionNumber ? <code>{adm.admissionNumber}</code> : <code>{inv.invoiceNumber}</code>}
                            {adm ? ` · Room ${adm.roomNumberSnapshot}, Bed ${adm.bedNumberSnapshot}` : ''}
                            {adm?.admittingDoctorId ? ` · Dr. ${adm.admittingDoctorId.displayName || adm.admittingDoctorId.username}` : ''}
                          </div>
                          {adm && (
                            <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                              In: {new Date(adm.admittedAt).toLocaleString()} · {adm.billableDays} day(s) × {Number(adm.dailyRateSnapshot).toFixed(2)} {policy.currency}
                              {Number(adm.amountPaid || 0) > 0
                                ? ` · Paid: ${Number(adm.amountPaid).toFixed(2)} ${policy.currency}`
                                : ''}
                            </div>
                          )}
                        </div>
                        <span className="glass-sidebar__badge" style={{ background: 'var(--wf-pending-bg)', color: 'var(--wf-pending)' }}>
                          {adm?.paymentStatus || inv.status}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.2rem' }}>
                        <strong className="transfer-payment-required tabular-nums" style={{ fontSize: '0.9rem' }}>
                          BALANCE DUE: {formatExactCurrency(inv.balanceAmount ?? inv.totalAmount, policy.currency)}
                        </strong>
                        <GlassButton
                          size="sm"
                          leftIcon={<CreditCard size={14} />}
                          onClick={() => openCollectModal(inv)}
                        >
                          Collect Bed Payment
                        </GlassButton>
                      </div>
                    </div>
                  );
                })}
            </div>
          </GlassPanel>
        )}

      <GlassPanel>
        <div style={{ marginBottom: '0.55rem' }}>
          <GlassDateFilterBar
            compact
            value={dateFilter}
            onChange={handleDateFilterChange}
            defaultPreset="ALL"
            clearPreset="ALL"
            label={tab === 'payments' ? 'Payment Date Filter' : 'Invoice Date Filter'}
          />
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '0.65rem',
            marginBottom: '0.65rem',
          }}
        >
          <GlassInput
            placeholder={t('patients.searchPlaceholder')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            leftIcon={<Search size={16} />}
          />
          {tab === 'invoices' && (
            <>
              <GlassSelect
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                options={[
                  { value: 'ALL', label: `${t('cashier.category')}: ${t('common.all')}` },
                  { value: 'REGISTRATION_CONSULTATION', label: 'REGISTRATION_CONSULTATION' },
                  { value: 'LABORATORY', label: 'LABORATORY' },
                  { value: 'ULTRASOUND', label: 'ULTRASOUND' },
                  { value: 'BED_ADMISSION', label: 'BED_ADMISSION (Inpatient)' },
                  { value: 'PHARMACY', label: 'PHARMACY' },
                  { value: 'PHARMACY_WALK_IN', label: 'PHARMACY_WALK_IN' },
                ]}
              />
              <GlassSelect
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { value: 'ALL', label: `${t('common.status')}: ${t('common.all')}` },
                  { value: 'UNPAID', label: 'UNPAID' },
                  { value: 'PARTIALLY_PAID', label: 'PARTIALLY_PAID' },
                  { value: 'PAID', label: 'PAID' },
                  { value: 'REFUNDED', label: 'REFUNDED' },
                ]}
              />
            </>
          )}
        </div>

        {tab === 'invoices' ? (
          <GlassTable
            columns={invoiceColumns}
            rows={invoices}
            rowKey="_id"
            emptyMessage={loading ? t('common.loading') : t('cashier.noInvoices')}
          />
        ) : (
          <GlassTable
            columns={paymentColumns}
            rows={payments}
            rowKey="_id"
            emptyMessage={loading ? t('common.loading') : t('cashier.noPayments')}
          />
        )}
      </GlassPanel>

      {/* Collect Payment / Invoice Details Modal */}
      <GlassModal
        isOpen={Boolean(selectedInvoiceDetails)}
        onClose={() => setSelectedInvoiceDetails(null)}
        title={`${t('cashier.invoiceNumber')}: ${selectedInvoiceDetails?.invoice?.invoiceNumber || ''}`}
        closeLabel={t('common.close')}
      >
        {selectedInvoiceDetails && (() => {
          const isUnpaid = ['UNPAID', 'PARTIALLY_PAID'].includes(selectedInvoiceDetails.invoice.status);
          const isAmountLocked = Boolean(
            selectedInvoiceDetails.isAmountLocked ||
              selectedInvoiceDetails.paymentTransfer?.isPaymentLocked ||
              !policy.allowPartialPayments
          );
          const authoritativeAmt =
            selectedInvoiceDetails.authoritativeAmount != null
              ? selectedInvoiceDetails.authoritativeAmount
              : selectedInvoiceDetails.invoice.balanceAmount;
          const fallbackReason =
            selectedInvoiceDetails.invoice.invoiceCategory === 'ULTRASOUND'
              ? 'Ultrasound examination payment required'
              : selectedInvoiceDetails.invoice.invoiceCategory === 'LABORATORY'
                ? 'Laboratory / Radiology investigation payment required'
                : selectedInvoiceDetails.invoice.invoiceCategory === 'PHARMACY'
                  ? 'Medicine prescription payment required'
                  : 'Clinic payment required';

          return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div style={{ fontSize: '0.88rem' }}>
              <strong>{t('patients.fullName')}:</strong>{' '}
              {selectedInvoiceDetails.invoice.patientId?.fullName} (
              {selectedInvoiceDetails.invoice.patientId?.patientCode})
            </div>

            {isUnpaid && (
              <TransferReasonHighlight
                transfer={
                  selectedInvoiceDetails.paymentTransfer || {
                    reason: fallbackReason,
                    workflowStatus: 'PENDING_PAYMENT',
                    fromDepartment:
                      selectedInvoiceDetails.invoice.invoiceCategory === 'REGISTRATION_CONSULTATION'
                        ? 'RECEPTION'
                        : 'OPD',
                    toDepartment: 'RECEPTION',
                    authoritativeAmount: authoritativeAmt,
                    currency: policy.currency,
                  }
                }
                invoice={selectedInvoiceDetails.invoice}
                showLockedHint={isAmountLocked}
                label="Main Transfer Reason"
              />
            )}

            <GlassTable
              columns={[
                { key: 'descriptionEn', header: 'Item' },
                { key: 'quantity', header: 'Qty' },
                {
                  key: 'lineTotal',
                  header: t('cashier.total'),
                  render: (i) => `${Number(i.lineTotal).toFixed(2)} ${policy.currency}`,
                },
              ]}
              rows={selectedInvoiceDetails.items || []}
              rowKey="_id"
            />

            {selectedInvoiceDetails.admission && (
              <div
                className="glass-surface"
                style={{
                  padding: '0.72rem 0.85rem',
                  borderRadius: 'var(--radius-md)',
                  borderLeft: '3px solid var(--accent-teal)',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))',
                  gap: '0.4rem',
                  fontSize: '0.82rem',
                }}
              >
                <div>Admission #: <strong><code>{selectedInvoiceDetails.admission.admissionNumber}</code></strong></div>
                <div>Room / Bed: <strong>{selectedInvoiceDetails.admission.roomNumberSnapshot} / {selectedInvoiceDetails.admission.bedNumberSnapshot}</strong></div>
                <div>Billable Days: <strong>{selectedInvoiceDetails.admission.billableDays} day(s)</strong></div>
                <div>Daily Price: <strong>{Number(selectedInvoiceDetails.admission.dailyRateSnapshot).toFixed(2)} {policy.currency}</strong></div>
                <div>Admitted: <strong>{new Date(selectedInvoiceDetails.admission.admittedAt).toLocaleString()}</strong></div>
                <div>Expected Out: <strong>{new Date(selectedInvoiceDetails.admission.expectedDischargeAt).toLocaleString()}</strong></div>
                <div>OPD Doctor: <strong>{selectedInvoiceDetails.admission.admittingDoctorId?.displayName || selectedInvoiceDetails.admission.admittingDoctorId?.username || '—'}</strong></div>
                <div>Status: <strong>{selectedInvoiceDetails.admission.admissionStatus}</strong></div>
              </div>
            )}

            <div
              className="glass-surface"
              style={{
                padding: '0.85rem',
                borderRadius: 'var(--radius-md)',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))',
                gap: '0.45rem',
                fontSize: '0.86rem',
              }}
            >
              <div>{t('cashier.total')}: <strong>{Number(selectedInvoiceDetails.invoice.totalAmount).toFixed(2)} {policy.currency}</strong></div>
              <div>{t('cashier.paidAmount')}: <strong>{Number(selectedInvoiceDetails.invoice.paidAmount).toFixed(2)} {policy.currency}</strong></div>
              <div>{t('cashier.balance')}: <strong>{Number(selectedInvoiceDetails.invoice.balanceAmount).toFixed(2)} {policy.currency}</strong></div>
              <div>{t('common.status')}: <strong>{selectedInvoiceDetails.invoice.status}</strong></div>
            </div>

            {isUnpaid && (
              <form onSubmit={handleConfirmPayment} className="bmc-form">
                <GlassSelect
                  label={t('cashier.paymentMethod')}
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  options={(policy.enabledPaymentMethods || ['CASH']).map((m) => ({
                    value: m,
                    label: m,
                  }))}
                />
                <GlassInput
                  label={`${t('cashier.paymentAmount')} (${policy.currency})${isAmountLocked ? ' — Locked' : ''}`}
                  type="number"
                  step="0.01"
                  value={isAmountLocked ? String(authoritativeAmt) : paymentAmount}
                  readOnly={isAmountLocked}
                  disabled={isAmountLocked}
                  aria-readonly={isAmountLocked}
                  leftIcon={isAmountLocked ? <Lock size={15} /> : null}
                  className={isAmountLocked ? 'cashier-locked-amount-input tabular-nums' : 'tabular-nums'}
                  data-testid="cashier-payment-amount-input"
                  onChange={(e) => {
                    if (isAmountLocked) return;
                    setPaymentAmount(e.target.value);
                  }}
                  required
                />
                {isAmountLocked && (
                  <div className="cashier-locked-hint" data-testid="cashier-amount-locked-hint">
                    <Lock size={13} aria-hidden="true" />
                    <span>
                      Amount locked to authoritative record ({formatExactCurrency(authoritativeAmt, policy.currency)}). Cannot be edited by Receptionist.
                    </span>
                  </div>
                )}
                <GlassInput
                  label={t('cashier.externalRef')}
                  value={externalRef}
                  onChange={(e) => setExternalRef(e.target.value)}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
                  <GlassButton variant="secondary" onClick={() => setSelectedInvoiceDetails(null)}>
                    {t('common.cancel')}
                  </GlassButton>
                  <GlassButton type="submit" loading={submitting}>
                    {t('cashier.confirmPayment')}
                  </GlassButton>
                </div>
              </form>
            )}

            {selectedInvoiceDetails.payments?.some((p) => p.receiptId?._id) && (
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {selectedInvoiceDetails.payments
                  .filter((p) => p.receiptId?._id)
                  .map((p) => (
                    <GlassButton
                      key={p._id}
                      size="sm"
                      variant="secondary"
                      leftIcon={<Printer size={14} />}
                      onClick={() => {
                        setSelectedInvoiceDetails(null);
                        openReceipt(p.receiptId._id);
                      }}
                    >
                      {p.receiptId.receiptNumber}
                    </GlassButton>
                  ))}
              </div>
            )}
          </div>
          );
        })()}
      </GlassModal>

      {/* Official Printable Receipt Modal */}
      <GlassModal
        isOpen={Boolean(receipt)}
        onClose={() => {
          setReceipt(null);
          setPendingOpdDispatch(null);
        }}
        title={t('cashier.receiptTitle')}
        closeLabel={t('common.close')}
      >
        {s && (
          <div className="printable-receipt" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', borderBottom: '1px solid var(--glass-border)', paddingBottom: '0.75rem' }}>
              <BetezataLogo variant="icon" size="print" alt={s.clinicNameEn} />
              <div>
                <div style={{ fontWeight: 800, fontSize: '1.05rem' }}>{s.clinicNameEn}</div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  {t('cashier.receiptNumber')}: {s.receiptNumber} · {t('cashier.invoiceNumber')}: {s.invoiceNumber}
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: '0.45rem', fontSize: '0.84rem' }}>
              <div><strong>{t('patients.patientId')}:</strong> {s.patientCode}</div>
              <div><strong>{t('patients.fullName')}:</strong> {s.patientName}</div>
              <div><strong>{t('cashier.paymentMethod')}:</strong> {s.paymentMethod}</div>
              <div><strong>{t('cashier.cashierName')}:</strong> {s.cashierName}</div>
              <div style={{ gridColumn: '1 / -1' }}>
                <strong>{t('cashier.paymentDate')}:</strong> {new Date(s.paymentDate).toLocaleString()}
              </div>
            </div>

            <GlassTable
              columns={[
                { key: 'descriptionEn', header: 'Item' },
                { key: 'quantity', header: 'Qty' },
                {
                  key: 'lineTotal',
                  header: t('cashier.total'),
                  render: (i) => `${Number(i.lineTotal).toFixed(2)} ${s.currency}`,
                },
              ]}
              rows={s.items || []}
              rowKey="descriptionEn"
            />

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.25rem', fontSize: '0.88rem' }}>
              <div>{t('cashier.total')}: <strong>{Number(s.totalAmount).toFixed(2)} {s.currency}</strong></div>
              <div>{t('cashier.paidAmount')}: <strong>{Number(s.amountPaidNow).toFixed(2)} {s.currency}</strong></div>
              <div>{t('cashier.balance')}: <strong>{Number(s.balanceRemaining).toFixed(2)} {s.currency}</strong></div>
            </div>

            {pendingOpdDispatch && (
              <div
                className="no-print glass-surface"
                style={{
                  padding: '0.85rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid rgba(56, 189, 248, 0.35)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.6rem',
                }}
              >
                <div style={{ fontWeight: 800, fontSize: '0.88rem', color: 'var(--accent-primary)' }}>
                  Assign OPD Doctor &amp; Send {pendingOpdDispatch.patientName} ({pendingOpdDispatch.patientCode}) to OPD
                </div>
                <GlassInput
                  placeholder="Search OPD doctor (e.g. OPD 1, OPD 2)..."
                  value={opdDoctorSearch}
                  onChange={(e) => setOpdDoctorSearch(e.target.value)}
                  leftIcon={<Search size={14} />}
                />
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'end', flexWrap: 'wrap' }}>
                  <div style={{ flex: '1 1 200px' }}>
                    <GlassSelect
                      label="Select OPD Doctor"
                      value={selectedDoctorId}
                      onChange={(e) => setSelectedDoctorId(e.target.value)}
                      options={buildOpdDoctorSelectOptions(opdDoctors, {
                        search: opdDoctorSearch,
                        loading: opdDoctorsLoading,
                        error: opdDoctorsError,
                        includeGeneralQueue: true,
                        generalQueueLabel: 'General OPD Queue',
                      })}
                    />
                  </div>
                  <GlassButton
                    size="sm"
                    loading={sendingOpd}
                    leftIcon={<Send size={14} />}
                    onClick={async () => {
                      setSendingOpd(true);
                      try {
                        const pickedDoc = selectedDoctorId
                          ? opdDoctors.find((d) => String(d._id) === String(selectedDoctorId))
                          : null;
                        await receptionService.sendVisitToOpd(pendingOpdDispatch.visitId, {
                          assignedDoctorId: selectedDoctorId || null,
                          recipientMode: !selectedDoctorId
                            ? 'ALL_OPD'
                            : pickedDoc?.role === 'SYSTEM_ADMIN'
                            ? 'DEFAULT_ADMIN'
                            : 'SPECIFIC_USER',
                        });
                        setFeedback({
                          type: 'success',
                          message: `${pendingOpdDispatch.patientName} sent to OPD queue after registration settlement.`,
                        });
                        showTransferSuccess({
                          title: 'PATIENT SENT TO OPD SUCCESSFULLY!',
                          description: `${pendingOpdDispatch.patientName} successfully transferred to OPD Queue.`,
                          meta: [
                            { label: 'Patient', value: pendingOpdDispatch.patientName },
                            ...(pendingOpdDispatch.visitNumber
                              ? [{ label: 'Visit', value: pendingOpdDispatch.visitNumber }]
                              : []),
                          ],
                          dedupeKey: `cashier-opd:${pendingOpdDispatch.visitId}`,
                        });
                        setPendingOpdDispatch(null);
                        loadData();
                      } catch (err) {
                        setFeedback({
                          type: 'danger',
                          message: err.response?.data?.message || 'Failed to send patient to OPD.',
                        });
                      } finally {
                        setSendingOpd(false);
                      }
                    }}
                  >
                    Send to OPD
                  </GlassButton>
                </div>
              </div>
            )}

            <div className="no-print" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.4rem' }}>
              <GlassButton
                variant="secondary"
                size="sm"
                leftIcon={<Printer size={15} />}
                onClick={() => window.print()}
              >
                {t('cashier.printReceipt')}
              </GlassButton>
              <GlassButton
                size="sm"
                leftIcon={<Download size={15} />}
                onClick={() => handleDownloadPdf(receipt._id, s.receiptNumber)}
              >
                {t('cashier.downloadPdf')}
              </GlassButton>
            </div>
          </div>
        )}
      </GlassModal>
    </PageContent>
  );
}
