import { Navigate, Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  LayoutDashboard,
  ClipboardCheck,
  TestTube2,
  Microscope,
  FileCheck2,
  SlidersHorizontal,
  Search,
  ShieldCheck,
} from 'lucide-react';
import DashboardLayout from '../../layouts/DashboardLayout';
import { useAuth, ROLE_HOME_PATHS } from '../../context/AuthContext';
import LabDashboardPage from '../lab/LabDashboardPage';
import LabRequestsQueuePage from '../lab/LabRequestsQueuePage';
import LabSampleCollectionPage from '../lab/LabSampleCollectionPage';
import LabResultEntryQueuePage from '../lab/LabResultEntryQueuePage';
import LabPreviousResultsPage from '../lab/LabPreviousResultsPage';
import LabWorkspacePage from '../lab/LabWorkspacePage';
import LabCatalogPage from '../admin/LabCatalogPage';
import AdvancedSearchPage from '../common/AdvancedSearchPage';
import RolePatientDetailPage from '../common/RolePatientDetailPage';

export default function LabDashboardShell() {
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
    { group: 'Overview', to: '/lab', label: t('nav.overview'), icon: LayoutDashboard, end: true },
    { group: 'Laboratory Workflow', to: '/lab/requests', label: t('nav.labRequests'), icon: ClipboardCheck },
    { group: 'Laboratory Workflow', to: '/lab/samples', label: t('nav.sampleCollection'), icon: TestTube2 },
    { group: 'Laboratory Workflow', to: '/lab/results', label: t('nav.resultEntry'), icon: Microscope },
    { group: 'Diagnostic History', to: '/lab/reports', label: t('nav.previousLabResults'), icon: FileCheck2 },
    { group: 'Configuration', to: '/lab/test-catalog', label: 'Test Types & Ranges', icon: SlidersHorizontal },
    { group: 'Directory', to: '/lab/search', label: t('common.search'), icon: Search },
  ];

  return (
    <DashboardLayout
      title={t('dashboards.lab.title')}
      subtitle={t('dashboards.lab.subtitle')}
      departmentLabel={t('roles.LABORATORY')}
      navItems={navItems}
    >
      <Routes>
        <Route index element={<LabDashboardPage />} />
        <Route path="requests" element={<LabRequestsQueuePage />} />
        <Route path="requests/:requestId" element={<LabWorkspacePage />} />
        <Route path="samples" element={<LabSampleCollectionPage />} />
        <Route path="results" element={<LabResultEntryQueuePage />} />
        <Route path="reports" element={<LabPreviousResultsPage />} />
        <Route path="test-catalog" element={<LabCatalogPage roleMode="LABORATORY" />} />
        <Route path="search" element={<AdvancedSearchPage />} />
        <Route path="search/:patientId" element={<RolePatientDetailPage />} />
        <Route path="*" element={<Navigate to="/lab" replace />} />
      </Routes>
    </DashboardLayout>
  );
}
