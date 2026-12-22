import { Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  LayoutDashboard,
  UserPlus,
  Search,
  ListOrdered,
  Receipt,
  PackageSearch,
  Pill,
  ShoppingBag,
  CalendarClock,
  ShieldCheck,
} from 'lucide-react';
import DashboardLayout from '../../layouts/DashboardLayout';
import { useAuth, ROLE_HOME_PATHS } from '../../context/AuthContext';
import { GlassNotification } from '../../components/glass';
import ReceptionDashboardPage from '../reception/ReceptionDashboardPage';
import PatientRegistrationPage from '../reception/PatientRegistrationPage';
import ReturningPatientsPage from '../reception/ReturningPatientsPage';
import PatientQueuePage from '../reception/PatientQueuePage';
import CashierPage from '../reception/CashierPage';
import StockViewPage from '../reception/StockViewPage';
import DispensingPage from '../reception/DispensingPage';
import WalkInPharmacyPosPage from '../reception/WalkInPharmacyPosPage';
import AppointmentsPage from '../reception/AppointmentsPage';
import AdvancedSearchPage from '../common/AdvancedSearchPage';
import RolePatientDetailPage from '../common/RolePatientDetailPage';

export default function ReceptionDashboardShell() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isAdminAccount = ['SYSTEM_ADMIN', 'DEVELOPER'].includes(user?.role);
  const adminHomePath = ROLE_HOME_PATHS[user?.role] || '/admin';

  const navItems = [
    ...(isAdminAccount
      ? [
          {
            group: 'Switch Workspace',
            to: adminHomePath,
            label: t('nav.backToAdmin', { defaultValue: 'Back to Admin' }),
            icon: ShieldCheck,
            end: true,
          },
        ]
      : []),
    { group: 'Overview', to: '/reception', label: t('nav.overview'), icon: LayoutDashboard, end: true },
    { group: 'Patient Front Desk', to: '/reception/register', label: t('nav.patientRegistration'), icon: UserPlus },
    { group: 'Patient Front Desk', to: '/reception/patients', label: t('nav.patientSearch'), icon: Search },
    { group: 'Patient Front Desk', to: '/reception/queue', label: t('nav.queue'), icon: ListOrdered },
    { group: 'Patient Front Desk', to: '/reception/appointments', label: t('nav.appointments'), icon: CalendarClock },
    { group: 'Cashier & Pharmacy', to: '/reception/cashier', label: t('nav.cashier'), icon: Receipt },
    { group: 'Cashier & Pharmacy', to: '/reception/dispensing', label: t('nav.dispensing'), icon: Pill },
    { group: 'Cashier & Pharmacy', to: '/reception/pharmacy-pos', label: 'Pharmacy POS / Walk-In', icon: ShoppingBag },
    { group: 'Cashier & Pharmacy', to: '/reception/stock', label: t('nav.stockView'), icon: PackageSearch },
    { group: 'Directory', to: '/reception/search', label: t('common.search'), icon: Search },
  ];

  return (
    <DashboardLayout
      title={t('dashboards.reception.title')}
      subtitle={t('dashboards.reception.subtitle')}
      departmentLabel={t('roles.RECEPTIONIST')}
      navItems={navItems}
    >
      <Routes>
        <Route index element={<ReceptionDashboardPage />} />
        <Route path="register" element={<PatientRegistrationPage />} />
        <Route path="patients" element={<ReturningPatientsPage />} />
        <Route path="queue" element={<PatientQueuePage />} />
        <Route path="cashier" element={<CashierPage />} />
        <Route path="stock" element={<StockViewPage />} />
        <Route path="dispensing" element={<DispensingPage />} />
        <Route path="pharmacy-pos" element={<WalkInPharmacyPosPage />} />
        <Route path="appointments" element={<AppointmentsPage />} />
        <Route path="search" element={<AdvancedSearchPage />} />
        <Route path="search/:patientId" element={<RolePatientDetailPage />} />
        <Route
          path="*"
          element={
            <GlassNotification
              type="info"
              title={t('common.modulePlaceholderTitle')}
              message={t('common.modulePlaceholderDesc')}
            />
          }
        />
      </Routes>
    </DashboardLayout>
  );
}
