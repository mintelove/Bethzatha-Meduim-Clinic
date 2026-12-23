import { Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  LayoutDashboard,
  Users,
  FlaskConical,
  Pill,
  BarChart3,
  ShieldAlert,
  DatabaseBackup,
  Settings,
  AlertTriangle,
  Search,
  LayoutGrid,
  Truck,
  Stethoscope,
  ScanLine,
  ListOrdered,
  ClipboardList,
  FileText,
  FileSearch,
  CalendarClock,
  PackageSearch,
  TrendingUp,
  TestTube2,
  Microscope,
  FileCheck2,
  SlidersHorizontal,
  ClipboardCheck,
  TerminalSquare,
  UserCog,
  UserPlus,
  Receipt,
  ShoppingBag,
} from 'lucide-react';
import DashboardLayout from '../../layouts/DashboardLayout';
import { GlassNotification } from '../../components/glass';
import AdminDashboardPage from '../admin/AdminDashboardPage';
import UserManagementPage from '../admin/UserManagementPage';
import AuditLogsPage from '../admin/AuditLogsPage';
import LabCatalogPage from '../admin/LabCatalogPage';
import UltrasoundTemplatesPage from '../admin/UltrasoundTemplatesPage';
import StoreDashboardPage from '../admin/StoreDashboardPage';
import MedicineCatalogPage from '../admin/MedicineCatalogPage';
import SuppliersPurchasesPage from '../admin/SuppliersPurchasesPage';
import PharmacyProfitPage from '../admin/PharmacyProfitPage';
import InventoryReportsPage from '../admin/InventoryReportsPage';
import FinancialOperationalReportsPage from '../admin/FinancialOperationalReportsPage';
import ClinicSettingsPage from '../admin/ClinicSettingsPage';
import BackupsPage from '../admin/BackupsPage';
import ResetDataPage from '../admin/ResetDataPage';
import AdvancedSearchPage from '../common/AdvancedSearchPage';
import RolePatientDetailPage from '../common/RolePatientDetailPage';
import { useAuth } from '../../context/AuthContext';

export default function AdminDashboardShell() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isDeveloper = user?.role === 'DEVELOPER';

  const navItems = [
    { group: 'Overview', to: '/admin', label: t('nav.overview'), icon: LayoutDashboard, end: true },
    {
      group: 'Clinical & Catalogs',
      to: '/admin/lab-catalog',
      label: t('nav.labCatalog'),
      icon: FlaskConical,
      activeNow: true,
      description: t('catalog.subtitle'),
    },
    {
      group: 'Clinical & Catalogs',
      to: '/admin/ultrasound-templates',
      label: t('nav.ultrasoundTemplates', { defaultValue: 'Ultrasound Templates' }),
      icon: ScanLine,
      activeNow: true,
      description: 'Manage OPD ultrasound templates, sections, and measurements',
    },
    {
      group: 'Clinical & Catalogs',
      to: '/opd',
      label: t('nav.opdClinical', { defaultValue: 'OPD Clinical Access' }),
      icon: Stethoscope,
      activeNow: true,
      toggleOnly: true,
      children: [
        { to: '/opd', label: t('nav.overview'), icon: LayoutDashboard, end: true },
        { to: '/opd/queue', label: t('nav.opdQueue'), icon: ListOrdered },
        { to: '/opd/consultation', label: t('nav.consultation'), icon: Stethoscope },
        { to: '/opd/ultrasound', label: t('nav.ultrasound', { defaultValue: 'Ultrasound Examination' }), icon: ScanLine },
        { to: '/opd/investigations', label: t('nav.investigations', { defaultValue: 'Investigation Requests' }), icon: FlaskConical },
        { to: '/opd/lab-results', label: t('nav.labReports'), icon: FileSearch },
        { to: '/opd/history', label: t('nav.medicalHistory'), icon: ClipboardList },
        { to: '/opd/prescriptions', label: t('nav.prescriptions'), icon: FileText },
        { to: '/opd/stock', label: t('nav.stockView', { defaultValue: 'Pharmacy Stock' }), icon: PackageSearch },
        { to: '/opd/appointments', label: t('nav.appointments'), icon: CalendarClock },
      ],
    },
    {
      group: 'Clinical & Catalogs',
      to: '/lab',
      label: t('nav.labDirectAccess', { defaultValue: 'Laboratory Access' }),
      icon: FlaskConical,
      activeNow: true,
      toggleOnly: true,
      children: [
        { to: '/lab', label: 'Lab Dashboard', icon: LayoutDashboard, end: true },
        { to: '/lab/requests', label: t('nav.labRequests'), icon: ClipboardCheck },
        { to: '/lab/samples', label: t('nav.sampleCollection'), icon: TestTube2 },
        { to: '/lab/results', label: t('nav.resultEntry'), icon: Microscope },
        { to: '/lab/reports', label: t('nav.previousLabResults'), icon: FileCheck2 },
        { to: '/lab/test-catalog', label: 'Test Types & Ranges', icon: SlidersHorizontal },
      ],
    },
    {
      group: 'Clinical & Catalogs',
      to: '/reception',
      label: t('nav.receptionAccess', { defaultValue: 'Reception & Cashier Access' }),
      icon: Users,
      activeNow: true,
      toggleOnly: true,
      children: [
        { to: '/reception', label: t('nav.overview'), icon: LayoutDashboard, end: true },
        { to: '/reception/register', label: t('nav.patientRegistration'), icon: UserPlus },
        { to: '/reception/patients', label: t('nav.patientSearch'), icon: Search },
        { to: '/reception/queue', label: t('nav.queue'), icon: ListOrdered },
        { to: '/reception/appointments', label: t('nav.appointments'), icon: CalendarClock },
        { to: '/reception/cashier', label: t('nav.cashier'), icon: Receipt },
        { to: '/reception/dispensing', label: t('nav.dispensing'), icon: Pill },
        { to: '/reception/pharmacy-pos', label: 'Pharmacy POS / Walk-In', icon: ShoppingBag },
        { to: '/reception/stock', label: t('nav.stockView', { defaultValue: 'Pharmacy Stock' }), icon: PackageSearch },
        { to: '/reception/search', label: t('common.search'), icon: Search },
      ],
    },
    {
      group: 'Pharmacy & Finance',
      to: '/admin/store',
      label: t('nav.inventoryStore'),
      icon: Pill,
      activeNow: true,
      description: t('storeModule.subtitle'),
      children: [
        { to: '/admin/store', label: t('storeModule.overviewTab'), icon: LayoutGrid, end: true },
        { to: '/admin/store/catalog', label: t('storeModule.catalogTab'), icon: Pill },
        { to: '/admin/store/purchases', label: t('storeModule.purchasesTab'), icon: Truck },
        { to: '/admin/store/profit', label: 'Profit & Sales', icon: TrendingUp },
        { to: '/admin/store/reports', label: t('storeModule.reportsTab'), icon: BarChart3 },
      ],
    },
    {
      group: 'Pharmacy & Finance',
      to: '/admin/reports',
      label: t('nav.financialReports'),
      icon: BarChart3,
      activeNow: true,
    },
    {
      group: 'Administration',
      to: '/admin/users',
      label: t('nav.users'),
      icon: Users,
      activeNow: true,
      description: t('users.subtitle'),
    },
    {
      group: 'Administration',
      to: '/admin/audit-logs',
      label: t('nav.auditLogs'),
      icon: ShieldAlert,
      activeNow: true,
      description: t('audit.subtitle'),
    },
    { group: 'Administration', to: '/admin/backups', label: t('nav.backups'), icon: DatabaseBackup, activeNow: true },
    {
      group: 'Administration',
      to: '/admin/reset-data',
      label: t('nav.resetData', { defaultValue: 'Reset & Data Management' }),
      icon: AlertTriangle,
      activeNow: true,
      description: 'Protected reset controls with safety backup and double password verification',
    },
    {
      group: 'Administration',
      to: '/admin/settings',
      label: t('nav.settings'),
      icon: Settings,
      activeNow: true,
    },
    ...(isDeveloper
      ? [
          {
            group: 'Administration',
            to: '/developer',
            label: 'Developer Diagnostics',
            icon: TerminalSquare,
            activeNow: true,
          },
        ]
      : []),
    {
      group: 'Administration',
      to: '/account',
      label: t('nav.accountSettings', { defaultValue: 'Account Settings' }),
      icon: UserCog,
      activeNow: true,
    },
    {
      group: 'Administration',
      to: '/admin/search',
      label: t('common.search'),
      icon: Search,
      activeNow: true,
    },
  ];

  return (
    <DashboardLayout
      title={t('dashboards.admin.title')}
      subtitle={t('dashboards.admin.subtitle')}
      departmentLabel={t(isDeveloper ? 'roles.DEVELOPER' : 'roles.SYSTEM_ADMIN', {
        defaultValue: isDeveloper ? 'System Developer' : 'System Administrator',
      })}
      navItems={navItems}
    >
      <Routes>
        <Route index element={<AdminDashboardPage />} />
        <Route path="users" element={<UserManagementPage />} />
        <Route path="audit-logs" element={<AuditLogsPage />} />
        <Route path="lab-catalog" element={<LabCatalogPage />} />
        <Route path="ultrasound-templates" element={<UltrasoundTemplatesPage />} />
        <Route path="store" element={<StoreDashboardPage />} />
        <Route path="store/catalog" element={<MedicineCatalogPage />} />
        <Route path="store/purchases" element={<SuppliersPurchasesPage />} />
        <Route path="store/profit" element={<PharmacyProfitPage />} />
        <Route path="store/reports" element={<InventoryReportsPage />} />
        <Route path="reports" element={<FinancialOperationalReportsPage />} />
        <Route path="backups" element={<BackupsPage />} />
        <Route path="reset-data" element={<ResetDataPage />} />
        <Route path="settings" element={<ClinicSettingsPage />} />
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
