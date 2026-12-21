import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import PaymentSuccessToast from '../components/glass/PaymentSuccessToast';
import MainLayout from '../layouts/DashboardLayout';
import LabWorkspacePage from '../pages/lab/LabWorkspacePage';
import ConsultationWorkspacePage from '../pages/opd/ConsultationWorkspacePage';
import { labService } from '../services/lab.service';
import { opdService } from '../services/opd.service';

// Controllable fake Socket.IO client
const createMockSocket = () => {
  const listeners = new Map();
  return {
    on: vi.fn((event, handler) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
    }),
    off: vi.fn((event, handler) => {
      listeners.get(event)?.delete(handler);
    }),
    emit: vi.fn(),
    trigger: (event, payload) => {
      listeners.get(event)?.forEach((fn) => fn(payload));
    },
  };
};

let currentUser = { _id: 'lab-1', role: 'LABORATORY', displayName: 'Lab User', username: 'lab' };
let mockSocketCtx = { socket: null, connected: true, reconnectCount: 0 };

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, opts) => opts?.defaultValue || key,
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: currentUser, logout: vi.fn() }),
}));

vi.mock('../context/ThemeContext', () => ({
  useTheme: () => ({ theme: 'dark', toggleTheme: vi.fn() }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => mockSocketCtx,
}));

vi.mock('../context/TransferSuccessContext', () => ({
  useTransferSuccess: () => ({ showTransferSuccess: vi.fn() }),
}));

vi.mock('../services/lab.service', () => ({
  labService: {
    listNotifications: vi.fn().mockResolvedValue({ notifications: [], unreadCount: 0 }),
    markAllNotificationsRead: vi.fn().mockResolvedValue({}),
    getRequestDetails: vi.fn(),
    getOpdDoctors: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../services/advanced.service', () => ({
  advancedService: { markNotificationRead: vi.fn().mockResolvedValue({}) },
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    getStockOverview: vi.fn().mockResolvedValue({ items: [] }),
    searchPatients: vi.fn().mockResolvedValue({ patients: [] }),
  },
}));

vi.mock('../services/opd.service', () => ({
  opdService: {
    getQueue: vi.fn(),
    getVisitById: vi.fn(),
    getLabCatalog: vi.fn(),
    getPatientClinicalHistory: vi.fn(),
    getVisitLabResults: vi.fn(),
    getRecentLabReports: vi.fn().mockResolvedValue([]),
    listUltrasoundRequests: vi.fn().mockResolvedValue([]),
    getPrescriptionDraft: vi.fn().mockResolvedValue(null),
  },
}));

describe('Real-Time Payment Synchronization & Top-Right Toast', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentUser = { _id: 'lab-1', role: 'LABORATORY', displayName: 'Lab User', username: 'lab' };
    mockSocketCtx = { socket: createMockSocket(), connected: true, reconnectCount: 0 };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('PaymentSuccessToast renders exact payment metadata and handles close button', () => {
    const onDismiss = vi.fn();
    render(
      <PaymentSuccessToast
        toasts={[
          {
            id: 't1',
            paymentId: 'pay-1',
            patientName: 'Abebe Bikila',
            patientCode: 'BMC-00123',
            investigationNames: ['Complete Blood Count', 'Blood Film'],
            departmentTypes: ['LABORATORY'],
            amountPaid: 360,
            currency: 'ETB',
            paymentStatus: 'PAID',
          },
        ]}
        onDismiss={onDismiss}
      />
    );

    const toast = screen.getByTestId('payment-success-toast');
    expect(toast.textContent).toContain('PAYMENT COMPLETED SUCCESSFULLY!');
    expect(toast.textContent).toContain('Abebe Bikila');
    expect(toast.textContent).toContain('BMC-00123');
    expect(toast.textContent).toContain('Complete Blood Count, Blood Film');
    expect(toast.textContent).toContain('360.00 ETB');
    expect(toast.textContent).toContain('PAID');

    fireEvent.click(screen.getByRole('button', { name: /Close payment notification/i }));
    expect(onDismiss).toHaveBeenCalledWith('t1');
  });

  it('MainLayout shows deduplicated top-right toast for Lab, scopes OPD toast by doctor, auto-dismisses after ~5s, and hides toast for Receptionist', async () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <MemoryRouter initialEntries={['/lab/requests']}>
        <MainLayout departmentLabel="Lab" navItems={[]}>
          <div>Lab Content</div>
        </MainLayout>
      </MemoryRouter>
    );

    const payload = {
      eventId: 'pay:evt-100',
      paymentId: 'evt-100',
      invoiceId: 'inv-100',
      invoiceCategory: 'LABORATORY',
      status: 'PAID',
      paymentStatus: 'PAID',
      patientId: 'pat-a',
      patientName: 'Selam Tadesse',
      patientCode: 'BMC-00999',
      visitId: 'visit-a',
      labRequestId: 'lab-req-a',
      investigationNames: ['Hemoglobin', 'Platelet Count'],
      amountPaid: 300,
      currency: 'ETB',
      orderedByDoctorId: 'doc-1',
    };

    // Emit duplicate event twice -> only ONE toast renders
    act(() => {
      mockSocketCtx.socket.trigger('payment:confirmed', payload);
      mockSocketCtx.socket.trigger('payment:confirmed', payload);
    });

    expect(screen.getAllByTestId('payment-success-toast')).toHaveLength(1);
    expect(screen.getByTestId('payment-success-toast').textContent).toContain('Selam Tadesse');
    expect(screen.getByTestId('payment-success-toast').textContent).toContain('300.00 ETB');

    // Auto-dismiss after ~5.5s + 0.24s exit
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.queryByTestId('payment-success-toast')).toBeNull();

    // OPD Doctor who did NOT order this test should NOT receive toast
    currentUser = { _id: 'doc-other', role: 'OPD_DOCTOR', displayName: 'Dr Other', username: 'doc2' };
    mockSocketCtx = { socket: createMockSocket(), connected: true, reconnectCount: 0 };
    rerender(
      <MemoryRouter initialEntries={['/opd']}>
        <MainLayout departmentLabel="OPD" navItems={[]}>
          <div>OPD Content</div>
        </MainLayout>
      </MemoryRouter>
    );
    act(() => {
      mockSocketCtx.socket.trigger('payment:confirmed', { ...payload, eventId: 'pay:evt-101' });
    });
    expect(screen.queryByTestId('payment-success-toast')).toBeNull();

    // Requesting OPD Doctor SHOULD receive toast
    currentUser = { _id: 'doc-1', role: 'OPD_DOCTOR', displayName: 'Dr One', username: 'doc1' };
    mockSocketCtx = { socket: createMockSocket(), connected: true, reconnectCount: 0 };
    rerender(
      <MemoryRouter initialEntries={['/opd']}>
        <MainLayout departmentLabel="OPD" navItems={[]}>
          <div>OPD Content</div>
        </MainLayout>
      </MemoryRouter>
    );
    act(() => {
      mockSocketCtx.socket.trigger('payment:confirmed', { ...payload, eventId: 'pay:evt-102' });
    });
    expect(screen.getAllByTestId('payment-success-toast')).toHaveLength(1);

    // Receptionist MUST NOT receive incoming payment toast (fresh session mount)
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    currentUser = { _id: 'rec-1', role: 'RECEPTIONIST', displayName: 'Rec', username: 'rec' };
    mockSocketCtx = { socket: createMockSocket(), connected: true, reconnectCount: 0 };
    rerender(
      <MemoryRouter initialEntries={['/reception/cashier']}>
        <MainLayout departmentLabel="Reception" navItems={[]}>
          <div>Rec Content</div>
        </MainLayout>
      </MemoryRouter>
    );
    act(() => {
      mockSocketCtx.socket.trigger('payment:confirmed', { ...payload, eventId: 'pay:evt-103' });
    });
    expect(screen.queryByTestId('payment-success-toast')).toBeNull();
  });

  it('LabWorkspacePage unlocks UNPAID -> PAID automatically on payment:confirmed without refresh and ignores other requests', async () => {
    const unpaidReq = {
      _id: 'req-alpha',
      requestNumber: 'LAB-ALPHA-01',
      paymentStatus: 'UNPAID',
      workflowStatus: 'REQUESTED',
      paymentGate: { isAuthorized: false, reason: 'Awaiting payment confirmation at Reception' },
      patientId: { _id: 'pat-a', fullName: 'Alpha Patient', patientCode: 'BMC-A', sex: 'FEMALE', ageYears: 28 },
      visitId: { _id: 'vis-a', visitNumber: 'VIS-A' },
      invoiceId: { _id: 'inv-a', invoiceNumber: 'INV-A', status: 'UNPAID', totalAmount: 300, balanceAmount: 300 },
      items: [
        {
          _id: 'item-a',
          testNameSnapshotEn: 'Complete Blood Count',
          departmentTypeSnapshot: 'LABORATORY',
          itemStatus: 'PENDING_PAYMENT',
          testTypeId: { sampleType: 'BLOOD', parameterTemplates: [] },
        },
      ],
    };
    const paidReq = {
      ...unpaidReq,
      paymentStatus: 'PAID',
      workflowStatus: 'PAYMENT_CONFIRMED',
      paymentGate: { isAuthorized: true },
      invoiceId: { ...unpaidReq.invoiceId, status: 'PAID', balanceAmount: 0 },
      items: [{ ...unpaidReq.items[0], itemStatus: 'READY_FOR_SAMPLE' }],
    };

    labService.getRequestDetails
      .mockResolvedValueOnce(unpaidReq)
      .mockResolvedValueOnce(paidReq);

    render(
      <MemoryRouter initialEntries={['/lab/requests/req-alpha']}>
        <Routes>
          <Route path="/lab/requests/:requestId" element={<LabWorkspacePage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText('labModule.paymentGateLocked').length).toBeGreaterThan(0);
    });

    // Payment event for a DIFFERENT patient/request must NOT unlock or trigger reload
    act(() => {
      mockSocketCtx.socket.trigger('payment:confirmed', {
        eventId: 'pay:other',
        invoiceId: 'inv-other',
        labRequestId: 'req-other',
        visitId: 'vis-other',
        status: 'PAID',
        invoiceCategory: 'LABORATORY',
      });
    });
    expect(labService.getRequestDetails).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText('labModule.paymentGateLocked').length).toBeGreaterThan(0);

    // Matching payment event unlocks and refreshes authoritative state immediately
    act(() => {
      mockSocketCtx.socket.trigger('payment:confirmed', {
        eventId: 'pay:alpha',
        invoiceId: 'inv-a',
        labRequestId: 'req-alpha',
        visitId: 'vis-a',
        status: 'PAID',
        invoiceCategory: 'LABORATORY',
      });
    });

    await waitFor(() => {
      expect(labService.getRequestDetails).toHaveBeenCalledTimes(2);
      expect(screen.queryByText('labModule.paymentGateLocked')).toBeNull();
      expect(screen.getByText('labModule.paymentGatePassed')).toBeTruthy();
    });
  });

  it('ConsultationWorkspacePage updates active patient lab status live on payment:confirmed and ignores another patient event', async () => {
    currentUser = { _id: 'doc-1', role: 'OPD_DOCTOR', displayName: 'Dr One', username: 'opd' };
    const patA = { _id: 'pat-a', patientCode: 'BMC-A', fullName: 'Alpha Patient', sex: 'FEMALE', ageYears: 29, phone: '0911000001' };
    const visitA = { _id: 'vis-a', visitNumber: 'VIS-A', tokenNumber: 1, status: 'IN_CONSULTATION', patientId: patA };

    const unpaidLabA = {
      _id: 'lab-a',
      requestNumber: 'LAB-A-01',
      patientId: patA,
      visitId: { _id: 'vis-a', visitNumber: 'VIS-A' },
      paymentStatus: 'UNPAID',
      workflowStatus: 'REQUESTED',
      invoiceId: { _id: 'inv-a', status: 'UNPAID' },
      items: [{ _id: 'it-a', testNameSnapshotEn: 'Complete Blood Count', departmentTypeSnapshot: 'LABORATORY' }],
    };
    const paidLabA = {
      ...unpaidLabA,
      paymentStatus: 'PAID',
      workflowStatus: 'PAYMENT_CONFIRMED',
      invoiceId: { _id: 'inv-a', status: 'PAID' },
    };

    opdService.getLabCatalog.mockResolvedValue({ categories: [], tests: [] });
    opdService.getQueue.mockResolvedValue([visitA]);
    opdService.getVisitById.mockResolvedValue(visitA);
    opdService.getPatientClinicalHistory.mockResolvedValue({ patient: patA, visitTimeline: [] });
    opdService.getVisitLabResults
      .mockResolvedValueOnce([unpaidLabA])
      .mockResolvedValueOnce([paidLabA]);

    render(
      <MemoryRouter initialEntries={['/opd/consultation/vis-a?tab=results']}>
        <Routes>
          <Route path="/opd/consultation/:visitId" element={<ConsultationWorkspacePage initialTab="results" />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Alpha Patient/i).length).toBeGreaterThan(0);
    });
    expect(opdService.getVisitLabResults).toHaveBeenCalledTimes(1);

    // Event for Patient B must NOT re-fetch Patient A's lab results
    act(() => {
      mockSocketCtx.socket.trigger('payment:confirmed', {
        eventId: 'pay:beta',
        visitId: 'vis-b',
        patientId: 'pat-b',
        labRequestId: 'lab-b',
        invoiceId: 'inv-b',
        status: 'PAID',
        invoiceCategory: 'LABORATORY',
      });
    });
    expect(opdService.getVisitLabResults).toHaveBeenCalledTimes(1);

    // Event for Patient A immediately triggers live reload of Patient A's lab results
    act(() => {
      mockSocketCtx.socket.trigger('payment:confirmed', {
        eventId: 'pay:alpha',
        visitId: 'vis-a',
        patientId: 'pat-a',
        labRequestId: 'lab-a',
        invoiceId: 'inv-a',
        status: 'PAID',
        invoiceCategory: 'LABORATORY',
      });
    });

    await waitFor(() => {
      expect(opdService.getVisitLabResults).toHaveBeenCalledTimes(2);
    });
  });
});
