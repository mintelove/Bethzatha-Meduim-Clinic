import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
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
  CalendarX2,
  BedDouble,
  Info,
} from 'lucide-react';
import DashboardLayout from '../../layouts/DashboardLayout';
import { GlassNotification } from '../../components/glass';
import { adminService, clearExpiryAlertsCache } from '../../services/admin.service';
import { useSocket } from '../../context/SocketContext';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';

const AdminDashboardPage = lazy(() => import('../admin/AdminDashboardPage'));
const UserManagementPage = lazy(() => import('../admin/UserManagementPage'));
const AuditLogsPage = lazy(() => import('../admin/AuditLogsPage'));
const LabCatalogPage = lazy(() => import('../admin/LabCatalogPage'));
const UltrasoundTemplatesPage = lazy(() => import('../admin/UltrasoundTemplatesPage'));
const StoreDashboardPage = lazy(() => import('../admin/StoreDashboardPage'));
const MedicineCatalogPage = lazy(() => import('../admin/MedicineCatalogPage'));
const SuppliersPurchasesPage = lazy(() => import('../admin/SuppliersPurchasesPage'));
const PharmacyProfitPage = lazy(() => import('../admin/PharmacyProfitPage'));
const InventoryReportsPage = lazy(() => import('../admin/InventoryReportsPage'));
const FinancialOperationalReportsPage = lazy(() => import('../admin/FinancialOperationalReportsPage'));
const DrugStockProfitReportPage = lazy(() => import('../admin/DrugStockProfitReportPage'));
const ClinicSettingsPage = lazy(() => import('../admin/ClinicSettingsPage'));
const BackupsPage = lazy(() => import('../admin/BackupsPage'));
const ResetDataPage = lazy(() => import('../admin/ResetDataPage'));
const ExpiryAlertsPage = lazy(() => import('../admin/ExpiryAlertsPage'));
const AdmissionsDashboardPage = lazy(() => import('../common/AdmissionsDashboardPage'));
const AdvancedSearchPage = lazy(() => import('../common/AdvancedSearchPage'));
const RolePatientDetailPage = lazy(() => import('../common/RolePatientDetailPage'));
import { useAuth } from '../../context/AuthContext';

export default function AdminDashboardShell() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const socketCtx = useSocket();
  const socket = socketCtx?.socket;
  const isDeveloper = user?.role === 'DEVELOPER';
  const [expiryBadgeCount, setExpiryBadgeCount] = useState(0);

  const loadExpiryBadge = useCallback(async () => {
    try {
      const res = await adminService.getExpiryAlerts({ limit: 5, sortBy: 'expiryDate', sortDir: 'asc' });
      setExpiryBadgeCount(Number(res?.summary?.totalAlertBatchesCount || 0));
    } catch {
      // Silently preserve badge state if background fetch fails
    }
  }, []);

  useEffect(() => {
    loadExpiryBadge();
  }, [loadExpiryBadge]);

  useEffect(() => {
    if (!socket) return undefined;
    const handleStockUpdate = () => {
      clearExpiryAlertsCache();
      loadExpiryBadge();
    };
    socket.on('stock:updated', handleStockUpdate);
    return () => socket.off('stock:updated', handleStockUpdate);
  }, [socket, loadExpiryBadge]);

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
      to: '/admin/admissions',
      label: 'Clinic Admissions & Beds',
      icon: BedDouble,
      activeNow: true,
      description: 'Manage clinic rooms, beds, admitted patients, and inpatient discharge billing',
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
      to: '/admin/expiry-alerts',
      label: 'Expiry Alerts',
      icon: CalendarX2,
      activeNow: true,
      badge: expiryBadgeCount > 0 ? expiryBadgeCount : undefined,
      description: 'Admin-only drug batch expiry notification center',
    },
    {
      group: 'Pharmacy & Finance',
      to: '/admin/reports',
      label: t('nav.financialReports'),
      icon: BarChart3,
      activeNow: true,
      children: [
        { to: '/admin/reports', label: 'Revenue & Payment Reports', icon: BarChart3, end: true },
        { to: '/admin/reports/drug-stock-profit', label: 'Profit Gain from Drug Stock', icon: TrendingUp },
      ],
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
    {
      group: 'Clinic Information',
      to: '/about',
      label: t('nav.aboutUs', { defaultValue: 'About Us' }),
      icon: Info,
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
      <Suspense fallback={<ClinicLoadingAnimation variant="page" label="Loading module" />}>
      <Routes>
        <Route index element={<AdminDashboardPage />} />
        <Route path="users" element={<UserManagementPage />} />
        <Route path="audit-logs" element={<AuditLogsPage />} />
        <Route path="lab-catalog" element={<LabCatalogPage />} />
        <Route path="ultrasound-templates" element={<UltrasoundTemplatesPage />} />
        <Route path="store" element={<StoreDashboardPage />} />
        <Route path="store/catalog" element={<MedicineCatalogPage />} />
        <Route path="store/purchases" element={<SuppliersPurchasesPage />} />
        <Route path="store/batches/:batchId" element={<SuppliersPurchasesPage />} />
        <Route path="store/profit" element={<PharmacyProfitPage />} />
        <Route path="store/reports" element={<InventoryReportsPage />} />
        <Route path="expiry-alerts" element={<ExpiryAlertsPage />} />
        <Route path="admissions" element={<AdmissionsDashboardPage />} />
        <Route path="reports" element={<FinancialOperationalReportsPage />} />
        <Route path="reports/drug-stock-profit" element={<DrugStockProfitReportPage />} />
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
      </Suspense>
    </DashboardLayout>
  );
}
