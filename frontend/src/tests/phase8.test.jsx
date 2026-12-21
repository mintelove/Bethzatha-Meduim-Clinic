import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import AppointmentsPage from '../pages/reception/AppointmentsPage';
import AdvancedSearchPage from '../pages/common/AdvancedSearchPage';
import { advancedService } from '../services/advanced.service';

vi.mock('../services/advanced.service', () => ({
  advancedService: {
    listAppointments: vi.fn(),
    search: vi.fn(),
    markNotificationRead: vi.fn(),
  },
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false }),
}));

describe('Phase 8 Frontend: Appointments, SMS Status & Advanced Search', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders AppointmentsPage with doctor assignment, status badges, and SMS gateway indicator', async () => {
    advancedService.listAppointments.mockResolvedValue({
      data: {
        appointments: [
          {
            _id: 'apt1',
            appointmentNumber: 'APT-20261210-0001',
            patientId: { fullName: 'Mekdes Kebede', patientCode: 'BMC-000009', phone: '0911223344' },
            doctorId: { username: 'OPD doctor', displayName: 'Dr. Abebe' },
            appointmentDate: '2026-12-12',
            appointmentTime: '10:00',
            reason: 'Follow-up hypertension check',
            status: 'SCHEDULED',
          },
        ],
        doctors: [{ _id: 'doc1', username: 'OPD doctor', displayName: 'Dr. Abebe' }],
        smsStatus: { provider: 'NONE', isConfigured: false },
      },
    });

    render(
      <MemoryRouter>
        <AppointmentsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('APT-20261210-0001')).toBeInTheDocument();
    });
    expect(screen.getByText('Mekdes Kebede')).toBeInTheDocument();
    expect(screen.getByText(/SMS Gateway: Not Configured/)).toBeInTheDocument();
  });

  it('renders AdvancedSearchPage with role-scoped entity selector and results', async () => {
    advancedService.search.mockResolvedValue({
      data: {
        entity: 'PATIENTS',
        allowedEntities: ['PATIENTS', 'VISITS', 'INVOICES'],
        items: [
          { _id: 'p1', patientCode: 'BMC-000009', fullName: 'Mekdes Kebede', sex: 'FEMALE', phone: '0911223344', address: 'Bole' },
        ],
      },
      meta: { page: 1, totalPages: 1, total: 1 },
    });

    render(
      <MemoryRouter>
        <AdvancedSearchPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('BMC-000009')).toBeInTheDocument();
    });
    expect(screen.getByText('Mekdes Kebede')).toBeInTheDocument();
  });
});
