/**
 * Compact Clickable Clinic Admission & Bed Overview for the Admin Dashboard.
 * Displays Total Rooms, Total Beds, Available Beds, Occupied Beds, Maintenance Beds,
 * Active Admissions, and Pending Bed Admission Payments.
 */

import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BedDouble,
  Building2,
  CheckCircle2,
  UserCheck,
  Wrench,
  Activity,
  CreditCard,
  Settings,
} from 'lucide-react';
import { GlassButton, GlassStatCard } from '../glass';
import DashboardSection from '../dashboard/DashboardSection';
import { admissionService } from '../../services/admission.service';
import { useSocket } from '../../context/SocketContext';

export default function AdminBedAdmissionOverview() {
  const navigate = useNavigate();
  const socketCtx = useSocket();
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadOverview = useCallback(async () => {
    try {
      const res = await admissionService.getOverview();
      setOverview(res);
    } catch {
      // fail gracefully on dashboard
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const refresh = () => loadOverview();
    socket.on('admission:updated', refresh);
    socket.on('admission:paid', refresh);
    socket.on('admission:discharged', refresh);
    socket.on('admission:bed_updated', refresh);
    return () => {
      socket.off('admission:updated', refresh);
      socket.off('admission:paid', refresh);
      socket.off('admission:discharged', refresh);
      socket.off('admission:bed_updated', refresh);
    };
  }, [socketCtx?.socket, loadOverview]);

  const currency = overview?.currency || 'ETB';

  const cards = [
    {
      title: 'Total Rooms',
      value: loading && !overview ? '—' : `${overview?.totalRooms ?? 0}`,
      subtitle: `${overview?.activeRooms ?? 0} active room(s)`,
      icon: Building2,
      color: 'blue',
      actionLabel: 'Configure Rooms →',
      to: '/admin/settings?tab=admissions',
    },
    {
      title: 'Total Beds',
      value: loading && !overview ? '—' : `${overview?.totalBeds ?? 0}`,
      subtitle: `Default: ${Number(overview?.defaultDailyPrice ?? 400).toFixed(0)} ${currency}/day`,
      icon: BedDouble,
      color: 'cyan',
      actionLabel: 'Manage Beds →',
      to: '/admin/settings?tab=admissions',
    },
    {
      title: 'Available Beds',
      value: loading && !overview ? '—' : `${overview?.availableBeds ?? 0}`,
      subtitle: 'Ready for assignment',
      icon: CheckCircle2,
      color: 'emerald',
      actionLabel: 'Bed Board →',
      to: '/admin/admissions',
    },
    {
      title: 'Occupied Beds',
      value: loading && !overview ? '—' : `${overview?.occupiedBeds ?? 0}`,
      subtitle: `${overview?.reservedBeds ?? 0} reserved`,
      icon: UserCheck,
      color: 'violet',
      actionLabel: 'Inpatients →',
      to: '/admin/admissions?status=ACTIVE',
    },
    {
      title: 'Beds Under Maintenance',
      value: loading && !overview ? '—' : `${overview?.maintenanceBeds ?? 0}`,
      subtitle: 'Blocked from admission',
      icon: Wrench,
      color: 'amber',
      isAlert: (overview?.maintenanceBeds ?? 0) > 0,
      actionLabel: 'Settings →',
      to: '/admin/settings?tab=admissions',
    },
    {
      title: 'Active Admissions',
      value: loading && !overview ? '—' : `${overview?.activeAdmissions ?? 0}`,
      subtitle: 'Currently admitted patients',
      icon: Activity,
      color: 'teal',
      actionLabel: 'Track →',
      to: '/admin/admissions?status=ACTIVE',
    },
    {
      title: 'Pending Bed Payments',
      value: loading && !overview ? '—' : `${overview?.pendingAdmissionPayments ?? 0}`,
      subtitle: `${Number(overview?.pendingAdmissionBalance ?? 0).toFixed(2)} ${currency} pending`,
      icon: CreditCard,
      color: 'coral',
      isAlert: (overview?.pendingAdmissionPayments ?? 0) > 0,
      actionLabel: 'Pending Payments →',
      to: '/admin/admissions?status=PAYMENT_PENDING',
    },
  ];

  return (
    <DashboardSection
      title="Clinic Admission & Bed Overview"
      subtitle="Live room capacity, bed occupancy, active inpatients, and pending bed admission balances"
      icon={BedDouble}
      badge={`${overview?.availableBeds ?? 0}/${overview?.totalBeds ?? 0} Free`}
      headerRight={
        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
          <GlassButton
            size="sm"
            variant="secondary"
            leftIcon={<Settings size={13} />}
            onClick={() => navigate('/admin/settings?tab=admissions')}
          >
            Room &amp; Price Settings
          </GlassButton>
          <GlassButton
            size="sm"
            variant="primary"
            leftIcon={<BedDouble size={13} />}
            onClick={() => navigate('/admin/admissions')}
          >
            Admissions Dashboard
          </GlassButton>
        </div>
      }
    >
      <div
        className="cc-kpi-row"
        data-testid="admin-bed-admission-overview"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(175px, 100%), 1fr))' }}
      >
        {cards.map((card) => (
          <GlassStatCard
            key={card.title}
            title={card.title}
            value={card.value}
            subtitle={card.subtitle}
            icon={card.icon}
            color={card.color}
            variant="kpi"
            isAlert={card.isAlert}
            actionLabel={card.actionLabel}
            onClick={() => navigate(card.to)}
          />
        ))}
      </div>
    </DashboardSection>
  );
}
