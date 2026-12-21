import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import { TransferSuccessProvider } from '../context/TransferSuccessContext';
import ConsultationWorkspacePage from '../pages/opd/ConsultationWorkspacePage';
import CashierPage from '../pages/reception/CashierPage';
import { MainLayout } from '../layouts/DashboardLayout';
import { opdService } from '../services/opd.service';
import { receptionService } from '../services/reception.service';
import { labService } from '../services/lab.service';

const socketHandlers = {};
const mockSocket = {
  on: vi.fn((ev, cb) => {
    socketHandlers[ev] = cb;
  }),
  off: vi.fn((ev) => {
    delete socketHandlers[ev];
  }),
};

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'doc-1', username: 'OPD doctor', displayName: 'Dr. Selamawi', role: 'OPD_DOCTOR' },
    logout: vi.fn(),
  }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: mockSocket, connected: true }),
}));

vi.mock('../services/opd.service', () => ({
  opdService: {
    getQueue: vi.fn(),
    getLabCatalog: vi.fn(),
    getPatientClinicalHistory: vi.fn(),
    getVisitLabResults: vi.fn(),
    getRecentLabReports: vi.fn(),
    listUltrasoundRequests: vi.fn(),
    createUltrasoundRequest: vi.fn(),
    cancelUltrasoundRequest: vi.fn(),
    getPrescriptionDraft: vi.fn(),
    downloadUltrasoundPdf: vi.fn(),
  },
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    getBillingPolicy: vi.fn(),
    listInvoices: vi.fn(),
    listPayments: vi.fn(),
    getInvoiceDetails: vi.fn(),
    confirmPayment: vi.fn(),
    getStockOverview: vi.fn(),
  },
}));

vi.mock('../services/lab.service', () => ({
  labService: {
    getOpdDoctors: vi.fn().mockResolvedValue([]),
    listNotifications: vi.fn().mockResolvedValue({ notifications: [], unreadCount: 0 }),
    markAllNotificationsRead: vi.fn().mockResolvedValue({}),
  },
}));

describe('OPD Ultrasound Payment Authorization Workflow UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(socketHandlers).forEach((k) => delete socketHandlers[k]);
  });

  it('sends patient to Reception with exact button & popup, and renders finalized ultrasound report inside OPD consultation', async () => {
    const visit = {
      _id: 'vis-us-1',
      visitNumber: 'VIS-US-001',
      tokenNumber: 3,
      status: 'IN_CONSULTATION',
      patientId: { _id: 'pat-us-1', patientCode: 'BMC-000111', fullName: 'Hanna Tesfaye', sex: 'FEMALE', ageYears: 29 },
    };

    opdService.getQueue.mockResolvedValue([visit]);
    opdService.getLabCatalog.mockResolvedValue({ categories: [], tests: [] });
    opdService.getVisitLabResults.mockResolvedValue([]);
    opdService.getRecentLabReports.mockResolvedValue([]);
    opdService.getPrescriptionDraft.mockResolvedValue(null);
    receptionService.getStockOverview.mockResolvedValue({ items: [] });
    opdService.listUltrasoundRequests.mockResolvedValue([
      {
        _id: 'usr-1',
        requestNumber: 'USREQ-20261219-0001',
        examinationType: 'Abdominal Ultrasound',
        feeAmount: 500,
        paymentStatus: 'PAID',
        status: 'REPORT_FINALIZED',
        examinationStatus: 'REPORT_FINALIZED',
        ultrasoundReportId: { _id: 'rep-1' },
      },
    ]);
    opdService.getPatientClinicalHistory.mockResolvedValue({
      patient: visit.patientId,
      allergies: [],
      visitTimeline: [
        {
          visit,
          vitals: [],
          diagnoses: [],
          labRequests: [],
          prescriptions: [],
          ultrasoundReports: [
            {
              _id: 'rep-1',
              reportNumber: 'US-20261219-0001',
              examinationType: 'Abdominal Ultrasound',
              impression: 'Normal abdominal ultrasound.',
              reportStatus: 'FINALIZED',
              finalizedAt: new Date().toISOString(),
            },
          ],
        },
      ],
    });
    opdService.createUltrasoundRequest.mockResolvedValueOnce({
      ultrasoundRequest: { _id: 'usr-2', requestNumber: 'USREQ-20261219-0002' },
      invoice: { _id: 'inv-2', invoiceNumber: 'INV-20261219-0002' },
    });

    render(
      <MemoryRouter initialEntries={['/opd/consultation/vis-us-1?tab=investigations']}>
        <ThemeProvider>
          <TransferSuccessProvider>
            <Routes>
              <Route path="/opd/consultation/:visitId" element={<ConsultationWorkspacePage />} />
            </Routes>
          </TransferSuccessProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Send Patient to Reception for Ultrasound Payment' })).toBeInTheDocument();
      expect(screen.getByText('Finalized Ultrasound Reports for This Consultation')).toBeInTheDocument();
      expect(screen.getByText('Normal abdominal ultrasound.')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Send Patient to Reception for Ultrasound Payment' }));

    await waitFor(() => {
      expect(screen.getByText('PATIENT SENT TO RECEPTION FOR ULTRASOUND PAYMENT SUCCESSFULLY!')).toBeInTheDocument();
    });
  });

  it('shows Ultrasound Payment Queue (500.00 ETB) inside Reception Cashier and triggers live payment notification popup in DashboardLayout', async () => {
    receptionService.getBillingPolicy.mockResolvedValue({
      currency: 'ETB',
      allowPartialPayments: false,
      enabledPaymentMethods: ['CASH'],
    });
    receptionService.listInvoices.mockResolvedValue({
      invoices: [
        {
          _id: 'inv-us-1',
          invoiceNumber: 'INV-US-001',
          invoiceCategory: 'ULTRASOUND',
          totalAmount: 500,
          balanceAmount: 500,
          status: 'UNPAID',
          createdAt: new Date().toISOString(),
          patientId: { patientCode: 'BMC-000111', fullName: 'Hanna Tesfaye' },
          visitId: { visitNumber: 'VIS-US-001' },
          ultrasoundRequest: {
            _id: 'usr-1',
            requestNumber: 'USREQ-20261219-0001',
            examinationType: 'Abdominal Ultrasound',
            createdAt: new Date().toISOString(),
          },
        },
      ],
    });
    receptionService.listPayments.mockResolvedValue({ payments: [] });

    const { unmount } = render(
      <MemoryRouter>
        <ThemeProvider>
          <TransferSuccessProvider>
            <CashierPage />
          </TransferSuccessProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Ultrasound Payment Queue (500.00 ETB Required)')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Collect 500 ETB Payment/i })).toBeInTheDocument();
      expect(screen.getByText('AWAITING_PAYMENT')).toBeInTheDocument();
    });
    unmount();

    // Verify live socket notification popup on DashboardLayout for requesting OPD Doctor
    render(
      <MemoryRouter>
        <ThemeProvider>
          <TransferSuccessProvider>
            <MainLayout departmentLabel="OPD" navItems={[]}>
              <div>OPD Content</div>
            </MainLayout>
          </TransferSuccessProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(socketHandlers['ultrasound:paid']).toBeDefined();
    act(() => {
      socketHandlers['ultrasound:paid']({
        ultrasoundRequestId: 'usr-1',
        requestNumber: 'USREQ-20261219-0001',
        requestedBy: 'doc-1',
        patientName: 'Hanna Tesfaye',
        patientCode: 'BMC-000111',
        visitNumber: 'VIS-US-001',
        examinationType: 'Abdominal Ultrasound',
        feeAmount: 500,
      });
    });

    await waitFor(() => {
      expect(
        screen.getByText('ULTRASOUND PAYMENT COMPLETED — PATIENT IS READY FOR EXAMINATION!')
      ).toBeInTheDocument();
    });
  });
});
