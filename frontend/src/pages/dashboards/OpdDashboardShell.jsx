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
} from 'lucide-react';
import DashboardLayout from '../../layouts/DashboardLayout';
import { useAuth, ROLE_HOME_PATHS } from '../../context/AuthContext';
import OpdDashboardPage from '../opd/OpdDashboardPage';
import OpdQueuePage from '../opd/OpdQueuePage';
import ConsultationWorkspacePage from '../opd/ConsultationWorkspacePage';
import OpdUltrasoundPage from '../opd/OpdUltrasoundPage';
import OpdPatientHistoryPage from '../opd/OpdPatientHistoryPage';
import OpdLabReportsPage from '../opd/OpdLabReportsPage';
import OpdPrescriptionsPage from '../opd/OpdPrescriptionsPage';
import StockViewPage from '../reception/StockViewPage';
import AppointmentsPage from '../reception/AppointmentsPage';
import AdvancedSearchPage from '../common/AdvancedSearchPage';
import RolePatientDetailPage from '../common/RolePatientDetailPage';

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
  ];

  return (
    <DashboardLayout
      title={t('dashboards.opd.title')}
      subtitle={t('dashboards.opd.subtitle')}
      departmentLabel={t('roles.OPD_DOCTOR')}
      navItems={navItems}
    >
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
        <Route path="search" element={<AdvancedSearchPage />} />
        <Route path="search/:patientId" element={<RolePatientDetailPage />} />
      </Routes>
    </DashboardLayout>
  );
}
