import { useMemo, useState } from 'react';
import { Receipt, Users, Search, UserPlus, Bell, ArrowUpRight } from 'lucide-react';
import { GlassTable, GlassInput, GlassSelect, GlassButton } from '../glass';
import DashboardSection from './DashboardSection';

export function RecentTransactionsTable({
  transactions = [],
  currency = 'ETB',
  onViewReceipt = null,
  onViewInvoice = null,
}) {
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const pageSize = 5;

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (statusFilter !== 'ALL' && tx.status !== statusFilter) return false;
      if (!query) return true;
      const hay = [
        tx.paymentNumber,
        tx.patientId?.fullName,
        tx.patientId?.patientCode,
        tx.invoiceId?.invoiceNumber,
        tx.invoiceId?.invoiceCategory,
        tx.paymentMethod,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(query);
    });
  }, [transactions, q, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const columns = [
    { key: 'paymentNumber', header: 'Tx ID', render: (r) => <code>{r.paymentNumber}</code> },
    {
      key: 'patient',
      header: 'Patient',
      render: (r) => (
        <div>
          <div style={{ fontWeight: 700 }}>{r.patientId?.fullName || '—'}</div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
            {r.patientId?.patientCode || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      render: (r) => r.invoiceId?.invoiceCategory || 'CLINIC_FEE',
    },
    {
      key: 'amount',
      header: 'Amount',
      render: (r) => (
        <span className="tabular-nums" style={{ fontWeight: 700, color: 'var(--status-success)' }}>
          {Number(r.amount || 0).toFixed(2)} {currency}
        </span>
      ),
    },
    { key: 'paymentMethod', header: 'Method' },
    {
      key: 'collectedAt',
      header: 'Date & Time',
      render: (r) => new Date(r.collectedAt).toLocaleString(),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <span
          className="glass-sidebar__badge"
          style={
            r.status === 'COMPLETED'
              ? { background: 'var(--status-success-bg)', color: 'var(--status-success)' }
              : { background: 'var(--status-danger-bg)', color: 'var(--status-danger)' }
          }
        >
          {r.status}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Docs',
      render: (r) => (
        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
          {onViewReceipt && r.receiptId && (
            <GlassButton size="sm" variant="secondary" onClick={() => onViewReceipt(r)}>
              Receipt
            </GlassButton>
          )}
          {onViewInvoice && r.invoiceId && (
            <GlassButton size="sm" variant="ghost" onClick={() => onViewInvoice(r)}>
              Invoice
            </GlassButton>
          )}
        </div>
      ),
    },
  ];

  return (
    <DashboardSection
      title="Recent Transactions"
      subtitle="Verified payment transactions from database ledger"
      icon={Receipt}
      badge={`${filtered.length}`}
      headerRight={
        <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ width: '170px' }}>
            <GlassInput
              placeholder="Filter Tx / Patient..."
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              leftIcon={<Search size={14} />}
            />
          </div>
          <div style={{ width: '130px' }}>
            <GlassSelect
              aria-label="Transaction status filter"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              options={[
                { value: 'ALL', label: 'All Statuses' },
                { value: 'COMPLETED', label: 'Completed' },
                { value: 'REVERSED', label: 'Reversed' },
              ]}
            />
          </div>
        </div>
      }
    >
      <GlassTable
        columns={columns}
        rows={paged}
        rowKey="_id"
        emptyMessage="No transactions match the current filter."
      />
      {totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.45rem', marginTop: '0.65rem', alignItems: 'center' }}>
          <GlassButton size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Prev
          </GlassButton>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            Page {page} / {totalPages}
          </span>
          <GlassButton size="sm" variant="ghost" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
            Next
          </GlassButton>
        </div>
      )}
    </DashboardSection>
  );
}

export function RecentPatientActivityTable({
  visits = [],
  onOpenPatient = null,
}) {
  const columns = [
    {
      key: 'patient',
      header: 'Patient',
      render: (r) => (
        <button
          type="button"
          onClick={() => onOpenPatient && onOpenPatient(r)}
          style={{
            border: 'none',
            background: 'transparent',
            padding: 0,
            color: 'inherit',
            textAlign: 'left',
            cursor: onOpenPatient ? 'pointer' : 'default',
            fontFamily: 'inherit',
          }}
        >
          <div style={{ fontWeight: 700, textDecoration: onOpenPatient ? 'underline' : 'none' }}>
            {r.patientId?.fullName || '—'}
          </div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
            {r.patientId?.patientCode || '—'}
          </div>
        </button>
      ),
    },
    { key: 'visitNumber', header: 'Visit #' },
    {
      key: 'createdAt',
      header: 'Visit Date',
      render: (r) => new Date(r.createdAt).toLocaleString(),
    },
    {
      key: 'doctor',
      header: 'Assigned Doctor',
      render: (r) => r.assignedDoctorId?.displayName || r.assignedDoctorId?.username || 'Unassigned',
    },
    {
      key: 'stage',
      header: 'Current Stage',
      render: (r) => <span className="glass-sidebar__badge">{String(r.status || '').replace(/_/g, ' ')}</span>,
    },
  ];

  return (
    <DashboardSection
      title="Recent Patient Activity"
      subtitle="Live visit progression across Reception, OPD, Laboratory, and Dispensary"
      icon={Users}
      badge={`${visits.length}`}
    >
      <GlassTable
        columns={columns}
        rows={visits}
        rowKey="_id"
        emptyMessage="No patient visit activity recorded yet."
      />
    </DashboardSection>
  );
}

export function RecentRegistrationsTable({
  registrations = [],
  onOpenPatient = null,
}) {
  const columns = [
    {
      key: 'patient',
      header: 'Patient',
      render: (r) => (
        <button
          type="button"
          onClick={() => onOpenPatient && onOpenPatient(r)}
          style={{
            border: 'none',
            background: 'transparent',
            padding: 0,
            color: 'inherit',
            textAlign: 'left',
            cursor: onOpenPatient ? 'pointer' : 'default',
            fontFamily: 'inherit',
          }}
        >
          <div style={{ fontWeight: 700, textDecoration: onOpenPatient ? 'underline' : 'none' }}>
            {r.fullName || '—'}
          </div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
            {r.patientCode || '—'}
          </div>
        </button>
      ),
    },
    {
      key: 'demographics',
      header: 'Sex / Age',
      render: (r) => `${r.sex || '—'} · ${r.ageYears ?? '—'}y`,
    },
    {
      key: 'phone',
      header: 'Phone',
      render: (r) => r.phone || '—',
    },
    {
      key: 'registrationDate',
      header: 'Registered',
      render: (r) => new Date(r.registrationDate || r.createdAt).toLocaleString(),
    },
    {
      key: 'registeredBy',
      header: 'By',
      render: (r) => r.registeredBy?.displayName || r.registeredBy?.username || 'Reception',
    },
  ];

  return (
    <DashboardSection
      title="Recent Patient Registrations"
      subtitle="Newly enrolled permanent patient identities in the selected window"
      icon={UserPlus}
      badge={`${registrations.length}`}
    >
      <GlassTable
        columns={columns}
        rows={registrations}
        rowKey="_id"
        emptyMessage="No patient registrations found in this period."
      />
    </DashboardSection>
  );
}

const NOTIF_TONE = {
  CRITICAL: { bg: 'var(--status-danger-bg)', color: 'var(--status-danger)' },
  WARNING: { bg: 'var(--status-warning-bg)', color: 'var(--status-warning)' },
  INFO: { bg: 'var(--status-info-bg)', color: 'var(--status-info)' },
};

export function SystemNotificationsPanel({
  notifications = [],
  onOpenRoute = null,
}) {
  return (
    <DashboardSection
      title="Important System Notifications"
      subtitle="Role-scoped clinical, payment, inventory, and laboratory alerts"
      icon={Bell}
      badge={`${notifications.filter((n) => !n.isRead).length} Unread`}
    >
      {notifications.length === 0 ? (
        <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', padding: '0.5rem 0' }}>
          All system alerts and operational notifications are clear.
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {notifications.map((n) => {
            const tone = NOTIF_TONE[n.severity] || NOTIF_TONE.INFO;
            return (
              <div
                key={n._id}
                className="glass-surface"
                style={{
                  padding: '0.65rem 0.8rem',
                  borderRadius: 'var(--radius-md)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.65rem',
                  flexWrap: 'wrap',
                  borderLeft: `3px solid ${tone.color}`,
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, fontSize: '0.84rem' }}>{n.titleEn}</span>
                    <span
                      className="glass-sidebar__badge"
                      style={{ background: tone.bg, color: tone.color, fontSize: '0.68rem' }}
                    >
                      {n.severity || 'INFO'}
                    </span>
                    {!n.isRead && (
                      <span className="glass-sidebar__badge" style={{ fontSize: '0.66rem' }}>
                        NEW
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.18rem' }}>
                    {n.messageEn}
                  </div>
                  <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                    {n.relatedPatientId?.fullName ? `${n.relatedPatientId.fullName} (${n.relatedPatientId.patientCode}) · ` : ''}
                    {new Date(n.createdAt).toLocaleString()}
                  </div>
                </div>
                {onOpenRoute && n.targetRoute && (
                  <GlassButton
                    size="sm"
                    variant="ghost"
                    leftIcon={<ArrowUpRight size={14} />}
                    onClick={() => onOpenRoute(n.targetRoute)}
                  >
                    Open
                  </GlassButton>
                )}
              </div>
            );
          })}
        </div>
      )}
    </DashboardSection>
  );
}
