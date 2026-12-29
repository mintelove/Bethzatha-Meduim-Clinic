import { lazy, Suspense } from 'react';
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
  BedDouble,
  Info,
} from 'lucide-react';
import DashboardLayout from '../../layouts/DashboardLayout';
import { useAuth, ROLE_HOME_PATHS } from '../../context/AuthContext';
import { GlassNotification } from '../../components/glass';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';

const ReceptionDashboardPage = lazy(() => import('../reception/ReceptionDashboardPage'));
const PatientRegistrationPage = lazy(() => import('../reception/PatientRegistrationPage'));
const ReturningPatientsPage = lazy(() => import('../reception/ReturningPatientsPage'));
const PatientQueuePage = lazy(() => import('../reception/PatientQueuePage'));
const CashierPage = lazy(() => import('../reception/CashierPage'));
const StockViewPage = lazy(() => import('../reception/StockViewPage'));
const DispensingPage = lazy(() => import('../reception/DispensingPage'));
const WalkInPharmacyPosPage = lazy(() => import('../reception/WalkInPharmacyPosPage'));
const AppointmentsPage = lazy(() => import('../reception/AppointmentsPage'));
const AdmissionsDashboardPage = lazy(() => import('../common/AdmissionsDashboardPage'));
const AdvancedSearchPage = lazy(() => import('../common/AdvancedSearchPage'));
const RolePatientDetailPage = lazy(() => import('../common/RolePatientDetailPage'));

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
    { group: 'Cashier & Pharmacy', to: '/reception/admissions', label: 'Clinic Admissions & Beds', icon: BedDouble },
    { group: 'Cashier & Pharmacy', to: '/reception/dispensing', label: t('nav.dispensing'), icon: Pill },
    { group: 'Cashier & Pharmacy', to: '/reception/pharmacy-pos', label: 'Pharmacy POS / Walk-In', icon: ShoppingBag },
    { group: 'Cashier & Pharmacy', to: '/reception/stock', label: t('nav.stockView'), icon: PackageSearch },
    { group: 'Directory', to: '/reception/search', label: t('common.search'), icon: Search },
    { group: 'Clinic Information', to: '/about', label: t('nav.aboutUs', { defaultValue: 'About Us' }), icon: Info },
  ];

  return (
    <DashboardLayout
      title={t('dashboards.reception.title')}
      subtitle={t('dashboards.reception.subtitle')}
      departmentLabel={t('roles.RECEPTIONIST')}
      navItems={navItems}
    >
      <Suspense fallback={<ClinicLoadingAnimation variant="page" label="Loading Reception module" />}>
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
        <Route path="admissions" element={<AdmissionsDashboardPage />} />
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
      </Suspense>
    </DashboardLayout>
  );
}
