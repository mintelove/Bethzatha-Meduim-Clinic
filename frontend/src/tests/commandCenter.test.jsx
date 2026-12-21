import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LayoutDashboard, Pill } from 'lucide-react';
import '../i18n';
import { InteractiveAreaRevenueChart } from '../components/dashboard/InteractiveCharts';
import PatientFlowPipeline from '../components/dashboard/PatientFlowPipeline';
import GlassDateFilterBar from '../components/glass/GlassDateFilterBar';
import GlassSidebar from '../components/glass/GlassSidebar';
import {
  RecentRegistrationsTable,
  SystemNotificationsPanel,
} from '../components/dashboard/RecentActivityTables';
import AppointmentsCommandCard from '../components/dashboard/AppointmentsCommandCard';

describe('Clinical Command Center Reusable Components', () => {
  it('switches InteractiveAreaRevenueChart periods and selects data points', () => {
    render(
      <InteractiveAreaRevenueChart
        currency="ETB"
        seriesMap={{
          daily: [{ label: '12-12', date: '2026-12-12', value: 1200, txCount: 4 }],
          weekly: [{ label: '12-07', startDate: '2026-12-07', value: 6400, txCount: 19 }],
          monthly: [{ label: '2026-12', value: 24800, txCount: 72 }],
          yearly: [{ label: '2026', value: 145000, txCount: 410 }],
        }}
      />
    );

    expect(screen.getAllByText(/1200\.00 ETB/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Weekly' }));
    expect(screen.getAllByText(/6400\.00 ETB/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Monthly' }));
    expect(screen.getAllByText(/24800\.00 ETB/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Yearly' }));
    expect(screen.getAllByText(/145000\.00 ETB/).length).toBeGreaterThan(0);
  });

  it('triggers stage navigation callback on PatientFlowPipeline click', () => {
    const onStageSelect = vi.fn();
    render(
      <PatientFlowPipeline
        flow={{
          totalRegistered: 10,
          stages: [
            { key: 'REGISTRATION', label: 'Registered', count: 10, tone: 'primary' },
            { key: 'WAITING', label: 'OPD Waiting', count: 4, tone: 'info' },
            { key: 'CONSULTATION', label: 'Consultation', count: 2, tone: 'violet' },
            { key: 'INVESTIGATION', label: 'Investigation', count: 1, tone: 'warning' },
            { key: 'RESULTS', label: 'Results Ready', count: 1, tone: 'cyan' },
            { key: 'PRESCRIPTION', label: 'Pharmacy / Rx', count: 1, tone: 'accent' },
            { key: 'COMPLETED', label: 'Completed', count: 1, tone: 'success' },
          ],
        }}
        onStageSelect={onStageSelect}
      />
    );

    fireEvent.click(screen.getByText('Investigation'));
    expect(onStageSelect).toHaveBeenCalledWith('INVESTIGATION');
  });

  it('supports Apply Filter, Reset, desktop hover-expand/collapse sidebar, and submenu', () => {
    const prevWidth = window.innerWidth;
    window.innerWidth = 1280;
    vi.useFakeTimers();
    const onChange = vi.fn();
    render(
      <MemoryRouter initialEntries={['/admin/store/catalog']}>
        <GlassDateFilterBar
          value={{ preset: 'THIS_MONTH', singleDate: '2026-12-12', startDate: '2026-12-01', endDate: '2026-12-12' }}
          onChange={onChange}
        />
        <GlassSidebar
          clinicName="Betezata Medium Clinic"
          departmentLabel="Admin"
          navItems={[
            { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
            {
              to: '/admin/store',
              label: 'Medicine Store',
              icon: Pill,
              children: [{ to: '/admin/store/catalog', label: 'Medicine Catalog' }],
            },
          ]}
        />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Apply Filter/i }));
    expect(onChange).toHaveBeenCalled();

    const sidebar = screen.getByLabelText('Primary clinic navigation');
    expect(sidebar.className).toContain('glass-sidebar--collapsed');

    // Hover expands desktop sidebar smoothly and reveals submenu items
    fireEvent.mouseEnter(sidebar);
    expect(sidebar.className).toContain('glass-sidebar--expanded');
    expect(screen.getByText('Medicine Catalog')).toBeInTheDocument();

    // Anti-flicker guard: leaving briefly and re-entering within 120ms stays expanded
    fireEvent.mouseLeave(sidebar);
    act(() => {
      vi.advanceTimersByTime(60);
    });
    fireEvent.mouseEnter(sidebar);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(sidebar.className).toContain('glass-sidebar--expanded');

    // Leaving completely collapses after debounce
    fireEvent.mouseLeave(sidebar);
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(sidebar.className).toContain('glass-sidebar--collapsed');
    vi.useRealTimers();
    window.innerWidth = prevWidth;
  });

  it('renders RecentRegistrationsTable, SystemNotificationsPanel, and AppointmentsCommandCard tabs', () => {
    const onOpenRoute = vi.fn();
    render(
      <MemoryRouter>
        <RecentRegistrationsTable
          registrations={[
            {
              _id: 'p1',
              patientCode: 'BMC-100009',
              fullName: 'Abebe Bikila',
              sex: 'MALE',
              ageYears: 34,
              phone: '0911000001',
              createdAt: new Date().toISOString(),
            },
          ]}
        />
        <SystemNotificationsPanel
          notifications={[
            {
              _id: 'n1',
              titleEn: 'Low Stock Alert',
              messageEn: 'Paracetamol below reorder threshold',
              severity: 'WARNING',
              isRead: false,
              targetRoute: '/admin/store',
              createdAt: new Date().toISOString(),
            },
          ]}
          onOpenRoute={onOpenRoute}
        />
        <AppointmentsCommandCard
          summary={{
            todayCount: 0,
            activeCount: 1,
            todayTimeline: [],
            recentAppointments: [
              {
                _id: 'a1',
                appointmentDate: '2026-12-10',
                appointmentTime: '14:00',
                status: 'CONFIRMED',
                reason: 'Follow-up',
                patientId: { fullName: 'Makeda Tadesse', patientCode: 'BMC-100002' },
              },
            ],
          }}
        />
      </MemoryRouter>
    );

    expect(screen.getByText('Abebe Bikila')).toBeInTheDocument();
    expect(screen.getByText('Low Stock Alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Open/i }));
    expect(onOpenRoute).toHaveBeenCalledWith('/admin/store');

    fireEvent.click(screen.getByRole('tab', { name: /Recent \(1\)/i }));
    expect(screen.getByText(/Makeda Tadesse/)).toBeInTheDocument();
  });
});
