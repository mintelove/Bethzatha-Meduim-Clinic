import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import NewPatientArrivalsSection from '../components/dashboard/NewPatientArrivalsSection';
import LiveQueueBoard from '../components/dashboard/LiveQueueBoard';
import AppointmentFilterBar from '../components/dashboard/AppointmentFilterBar';
import { CircularProgressRing, GlassDonutChart } from '../components/dashboard/InteractiveCharts';
import { transferService } from '../services/transfer.service';

const mockNavigate = vi.fn();

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false }),
}));

vi.mock('../services/transfer.service', () => ({
  transferService: {
    getIncomingArrivals: vi.fn(),
    acknowledgeTransfer: vi.fn(),
    acknowledgeVisitTransfers: vi.fn(),
  },
}));

describe('Dashboard Redesign Components: Arrivals, Sectioned Queue, Charts & Appointment Filters', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders NEW PATIENT ARRIVALS card with animated badge, acknowledges cleanly & navigates on open', async () => {
    transferService.getIncomingArrivals.mockResolvedValue({
      unacknowledgedCount: 1,
      newArrivals: [
        {
          _id: 'tr1',
          patientId: { _id: 'p1', fullName: 'Hanna Tesfaye', patientCode: 'BMC-000101' },
          visitId: { _id: 'v1', visitNumber: 'VIS-20261215-0001', tokenNumber: 4, status: 'OPD_WAITING' },
          fromDepartment: 'RECEPTION',
          toDepartment: 'OPD',
          toUserId: { displayName: 'Dr. Dawit' },
          reason: 'New registration payment confirmed & queued to OPD',
          workflowStatus: 'NEW_ARRIVAL',
          priority: 'NORMAL',
          targetRoute: '/opd/consultation/v1?patientId=p1&visitId=v1',
          isNewArrival: true,
          transferredAt: new Date().toISOString(),
        },
      ],
      recentMovements: [],
    });
    transferService.acknowledgeTransfer.mockResolvedValue({ _id: 'tr1', isNewArrival: false });

    render(
      <MemoryRouter>
        <NewPatientArrivalsSection department="OPD" fallbackRoute="/opd/queue" />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('NEW PATIENT ARRIVALS')).toBeInTheDocument();
      expect(screen.getByText(/NEW PATIENT – JUST ARRIVED/i)).toBeInTheDocument();
      expect(screen.getByText('Hanna Tesfaye')).toBeInTheDocument();
      expect(screen.getByText(/RECEPTION → OPD/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Open Patient$/i }));
    await waitFor(() => {
      expect(transferService.acknowledgeTransfer).toHaveBeenCalledWith('tr1');
      expect(mockNavigate).toHaveBeenCalledWith('/opd/consultation/v1?patientId=p1&visitId=v1');
    });
  });

  it('renders LiveQueueBoard with #1 - NEXT, #2 - WAITING, LAST RECEIVED & sections without alphabetical sorting', () => {
    const t1 = '2026-12-15T08:00:00.000Z';
    const t2 = '2026-12-15T08:15:00.000Z';
    const visits = [
      {
        _id: 'v2',
        visitNumber: 'VIS-002',
        tokenNumber: 2,
        status: 'OPD_WAITING',
        priority: 'NORMAL',
        createdAt: t2,
        waitingMinutes: 10,
        patientId: { fullName: 'Aaron Late Arrival', patientCode: 'BMC-000002' },
      },
      {
        _id: 'v1',
        visitNumber: 'VIS-001',
        tokenNumber: 1,
        status: 'OPD_WAITING',
        priority: 'NORMAL',
        createdAt: t1,
        waitingMinutes: 25,
        patientId: { fullName: 'Zara First Arrival', patientCode: 'BMC-000001' },
      },
      {
        _id: 'v3',
        visitNumber: 'VIS-003',
        tokenNumber: 3,
        status: 'IN_CONSULTATION',
        priority: 'NORMAL',
        createdAt: t1,
        waitingMinutes: 30,
        patientId: { fullName: 'Mekdes Consulting', patientCode: 'BMC-000003' },
      },
    ];

    render(<LiveQueueBoard visits={visits} newArrivalVisitIds={['v2']} />);

    expect(screen.getByText('1. Current / Next Patient')).toBeInTheDocument();
    expect(screen.getByText('2. Waiting Patients (Ordered by Priority & Arrival)')).toBeInTheDocument();
    expect(screen.getByText('3. Recently Received')).toBeInTheDocument();
    expect(screen.getByText('4. In Progress')).toBeInTheDocument();
    expect(screen.getByText('#1 – NEXT')).toBeInTheDocument();
    expect(screen.getByText(/#2 – WAITING · LAST RECEIVED/i)).toBeInTheDocument();
  });

  it('renders AppointmentFilterBar segmented presets, doctor & custom range controls', () => {
    const onChange = vi.fn();
    render(
      <AppointmentFilterBar
        filters={{ preset: 'CUSTOM_RANGE', status: 'ALL', doctorId: '' }}
        onChange={onChange}
        doctors={[{ _id: 'doc1', displayName: 'Dr. Selam' }]}
        counts={{ total: 5, today: 2, scheduled: 3, confirmed: 1, cancelled: 1, missed: 0 }}
      />
    );

    expect(screen.getByLabelText('From Date')).toBeInTheDocument();
    expect(screen.getByLabelText('To Date')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Tomorrow' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ preset: 'TOMORROW' }));

    fireEvent.change(screen.getByLabelText('Filter OPD doctor'), { target: { value: 'doc1' } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ doctorId: 'doc1' }));
  });

  it('renders CircularProgressRing & GlassDonutChart accurately', () => {
    render(
      <div>
        <CircularProgressRing title="Visit Completion Rate" value={3} max={4} subtitle="Clinic metric" />
        <GlassDonutChart
          title="Revenue Breakdown"
          data={[
            { label: 'Lab', value: 400 },
            { label: 'Pharmacy', value: 600 },
          ]}
          valueSuffix="ETB"
        />
      </div>
    );

    expect(screen.getByText('75%')).toBeInTheDocument();
    expect(screen.getByText('3 / 4')).toBeInTheDocument();
    expect(screen.getByText('1000 ETB')).toBeInTheDocument();
  });
});
