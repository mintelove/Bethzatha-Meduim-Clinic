import { lazy, Suspense } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  LayoutDashboard,
  ListOrdered,
  Stethoscope,
  ScanLine,
  ClipboardList,
  FlaskConical,
  FileText,
  FileSearch,
  CalendarClock,
  Search,
  ShieldCheck,
  PackageSearch,
  BedDouble,
  Info,
} from 'lucide-react';
import DashboardLayout from '../../layouts/DashboardLayout';
import { useAuth, ROLE_HOME_PATHS } from '../../context/AuthContext';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';

const OpdDashboardPage = lazy(() => import('../opd/OpdDashboardPage'));
const OpdQueuePage = lazy(() => import('../opd/OpdQueuePage'));
const ConsultationWorkspacePage = lazy(() => import('../opd/ConsultationWorkspacePage'));
const OpdUltrasoundPage = lazy(() => import('../opd/OpdUltrasoundPage'));
const OpdPatientHistoryPage = lazy(() => import('../opd/OpdPatientHistoryPage'));
const OpdLabReportsPage = lazy(() => import('../opd/OpdLabReportsPage'));
const OpdPrescriptionsPage = lazy(() => import('../opd/OpdPrescriptionsPage'));
const StockViewPage = lazy(() => import('../reception/StockViewPage'));
const AppointmentsPage = lazy(() => import('../reception/AppointmentsPage'));
const AdmissionsDashboardPage = lazy(() => import('../common/AdmissionsDashboardPage'));
const AdvancedSearchPage = lazy(() => import('../common/AdvancedSearchPage'));
const RolePatientDetailPage = lazy(() => import('../common/RolePatientDetailPage'));

export default function OpdDashboardShell() {
  const { t } = useTranslation();
  const auth = useAuth();
  const location = useLocation();
  const isAdmin = ['SYSTEM_ADMIN', 'DEVELOPER'].includes(auth?.user?.role);
  const adminHomePath = ROLE_HOME_PATHS[auth?.user?.role] || '/admin';
  const activeConsultMatch = location.pathname.match(/^\/opd\/consultation\/([a-f\d]{24})/i);
  const currentVisitId = activeConsultMatch ? activeConsultMatch[1] : '';

  const navItems = [
    ...(isAdmin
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
    { group: 'Overview', to: '/opd', label: t('nav.overview'), icon: LayoutDashboard, end: true },
    { group: 'Clinical Care', to: '/opd/queue', label: t('nav.opdQueue'), icon: ListOrdered },
    {
      group: 'Clinical Care',
      to: currentVisitId ? `/opd/consultation/${currentVisitId}` : '/opd/consultation',
      label: t('nav.consultation'),
      icon: Stethoscope,
    },
    { group: 'Clinical Care', to: '/opd/ultrasound', label: t('nav.ultrasound', { defaultValue: 'Ultrasound Examination' }), icon: ScanLine },
    { group: 'Clinical Care', to: '/opd/admissions', label: 'Clinic Admissions & Beds', icon: BedDouble },
    {
      group: 'Diagnostics & Rx',
      to: currentVisitId ? `/opd/consultation/${currentVisitId}?tab=investigations` : '/opd/investigations',
      label: t('nav.investigations', { defaultValue: 'Investigation Requests' }),
      icon: FlaskConical,
    },
    {
      group: 'Diagnostics & Rx',
      to: '/opd/lab-results',
      label: t('nav.labReports'),
      icon: FileSearch,
    },
    { group: 'Clinical Care', to: '/opd/history', label: t('nav.medicalHistory'), icon: ClipboardList },
    {
      group: 'Diagnostics & Rx',
      to: '/opd/prescriptions',
      label: t('nav.prescriptions'),
      icon: FileText,
    },
    { group: 'Diagnostics & Rx', to: '/opd/stock', label: t('nav.stockView', { defaultValue: 'Pharmacy Stock' }), icon: PackageSearch },
    { group: 'Schedule & Directory', to: '/opd/appointments', label: t('nav.appointments'), icon: CalendarClock },
    { group: 'Schedule & Directory', to: '/opd/search', label: t('common.search'), icon: Search },
    { group: 'Clinic Information', to: '/about', label: t('nav.aboutUs', { defaultValue: 'About Us' }), icon: Info },
  ];

  return (
    <DashboardLayout
      title={t('dashboards.opd.title')}
      subtitle={t('dashboards.opd.subtitle')}
      departmentLabel={t('roles.OPD_DOCTOR')}
      navItems={navItems}
    >
      <Suspense fallback={<ClinicLoadingAnimation variant="page" label="Loading OPD module" />}>
      <Routes>
        <Route index element={<OpdDashboardPage />} />
        <Route path="queue" element={<OpdQueuePage />} />
        <Route path="consultation" element={<ConsultationWorkspacePage initialTab="vitals" />} />
        <Route path="consultation/:visitId" element={<ConsultationWorkspacePage initialTab="vitals" />} />
        <Route path="ultrasound" element={<OpdUltrasoundPage />} />
        <Route path="investigations" element={<ConsultationWorkspacePage initialTab="investigations" />} />
        <Route path="history" element={<OpdPatientHistoryPage />} />
        <Route path="lab-results" element={<OpdLabReportsPage />} />
        <Route path="prescriptions" element={<OpdPrescriptionsPage />} />
        <Route path="stock" element={<StockViewPage />} />
        <Route path="appointments" element={<AppointmentsPage />} />
        <Route path="admissions" element={<AdmissionsDashboardPage />} />
        <Route path="search" element={<AdvancedSearchPage />} />
        <Route path="search/:patientId" element={<RolePatientDetailPage />} />
      </Routes>
      </Suspense>
    </DashboardLayout>
  );
}
