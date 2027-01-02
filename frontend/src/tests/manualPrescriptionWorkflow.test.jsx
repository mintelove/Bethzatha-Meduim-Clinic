import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import ManualPrescriptionPanel from '../components/opd/ManualPrescriptionPanel';
import ManualPrescriptionPreviewModal from '../components/reception/ManualPrescriptionPreviewModal';

const opdMocks = vi.hoisted(() => ({
  saveManualDigitalDraft: vi.fn(),
  approveAndSendManualRx: vi.fn(),
  issueManualPatientCopyRx: vi.fn(),
  respondAlternativeRx: vi.fn(),
}));

const storeMocks = vi.hoisted(() => ({
  getPrescriptionDetail: vi.fn(),
  receiveManualPrescription: vi.fn().mockResolvedValue({}),
  checkManualPrescriptionStock: vi.fn(),
  reportManualPrescriptionOutOfStock: vi.fn(),
}));

vi.mock('../services/opd.service', () => ({
  opdService: opdMocks,
}));

vi.mock('../services/store.service', () => ({
  storeService: storeMocks,
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    getStockOverview: vi.fn().mockResolvedValue({
      items: [
        { _id: 'med-1', medicineName: 'Amoxicillin 500mg', category: 'Antibiotics', availableQuantity: 45, sellingPrice: 150, isActive: true },
        { _id: 'med-2', medicineName: 'Ceftriaxone 1g', category: 'Antibiotics', availableQuantity: 0, sellingPrice: 280, isActive: true },
      ],
    }),
  },
}));

describe('Option A Manual Digital Prescription workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('writes manual prescription, opens review glassmorphism modal, edits or approves & sends to Reception', async () => {
    opdMocks.approveAndSendManualRx.mockResolvedValue({
      prescription: { _id: 'rx-1', prescriptionNumber: 'RX-20270102-0001' },
    });

    const onNotify = vi.fn();
    const onRefresh = vi.fn();
    let textVal = 'Rx 1. Amoxicillin 500mg Capsule\nDose: 1 cap PO TID x 7 days';
    const setText = vi.fn((next) => {
      textVal = typeof next === 'function' ? next(textVal) : next;
    });

    render(
      <MemoryRouter>
        <ThemeProvider>
          <ManualPrescriptionPanel
            activeVisit={{
              _id: 'visit-1',
              patientId: { _id: 'pat-1', fullName: 'Abebe Kebede', patientCode: 'BMC-001', ageYears: 32, sex: 'MALE' },
            }}
            doctorUser={{ displayName: 'Dr. Dawit' }}
            manualText={textVal}
            setManualText={setText}
            manualNotes="Take after meals"
            setManualNotes={vi.fn()}
            manualDraftId=""
            setManualDraftId={vi.fn()}
            prescriptions={[
              {
                _id: 'rx-oos',
                prescriptionNumber: 'RX-20270102-0099',
                workflowOption: 'OPTION_A_MANUAL',
                workflowStatus: 'AWAITING_DOCTOR_REVIEW',
                issuedAt: new Date().toISOString(),
                manualText: 'Rx 1. Ceftriaxone 1g IM',
                outOfStockAlert: {
                  unavailableMedicines: ['Ceftriaxone 1g IM'],
                  message: 'Medicine unavailable: Ceftriaxone 1g IM is currently out of stock for patient Abebe Kebede. Please review and provide an alternative.',
                },
                history: [{ action: 'OUT_OF_STOCK_REPORTED', actorName: 'Selam', timestamp: new Date().toISOString(), note: 'Out of stock' }],
              },
            ]}
            stockMedicines={[
              { _id: 'med-1', medicineName: 'Amoxicillin 500mg', category: 'Antibiotics', availableQuantity: 45, sellingPrice: 150, isActive: true },
            ]}
            onRefreshVisitData={onRefresh}
            onNotify={onNotify}
          />
        </ThemeProvider>
      </MemoryRouter>
    );

    // Step 1 live stock search displays available & out-of-stock status before writing
    expect(screen.getByTestId('option-a-stock-check-section')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('option-a-stock-search-input'), {
      target: { value: 'Amox' },
    });
    expect(screen.getByText(/Available \(45\)/i)).toBeInTheDocument();

    // Out-of-Stock review banner & both doctor actions are displayed
    expect(screen.getByText(/Out-of-Stock Review Required/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Search Alternative Medicine/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Write Manual Prescription for Patient/i })).toBeInTheDocument();

    // Click Review Prescription -> glassmorphism modal opens with exact text
    fireEvent.click(screen.getByTestId('review-manual-rx-btn'));
    expect(screen.getByTestId('manual-rx-review-modal')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Edit Prescription/i })).toBeInTheDocument();

    // Approve & Send to Reception
    fireEvent.click(screen.getByTestId('approve-send-manual-rx-btn'));
    await waitFor(() => {
      expect(opdMocks.approveAndSendManualRx).toHaveBeenCalledWith(
        expect.objectContaining({
          visitId: 'visit-1',
          manualText: textVal,
          approved: true,
        })
      );
    });
    expect(onRefresh).toHaveBeenCalled();
  });

  it('Reception previews read-only manual prescription and notifies OPD doctor when out of stock', async () => {
    storeMocks.getPrescriptionDetail.mockResolvedValue({
      _id: 'rx-10',
      prescriptionNumber: 'RX-20270102-0010',
      workflowStatus: 'SENT_TO_RECEPTION',
      manualText: 'Rx 1. Azithromycin 500mg\n1 tab PO OD x 3 days',
      patientId: { fullName: 'Tigist Alemu', patientCode: 'BMC-042' },
      prescribingDoctorName: 'Dr. Dawit',
      issuedAt: new Date().toISOString(),
      history: [{ action: 'APPROVED_AND_SENT', actorName: 'Dr. Dawit', timestamp: new Date().toISOString(), note: 'Approved' }],
    });
    storeMocks.reportManualPrescriptionOutOfStock.mockResolvedValue({
      message: 'Medicine unavailable: Azithromycin 500mg is currently out of stock for patient Tigist Alemu.',
      prescription: { history: [] },
    });

    render(
      <MemoryRouter>
        <ThemeProvider>
          <ManualPrescriptionPreviewModal
            isOpen
            prescriptionId="rx-10"
            catalogMedicines={[
              { _id: 'm1', medicineName: 'Amoxicillin 500mg', availableQuantity: 20, sellingPrice: 120 },
            ]}
            onClose={vi.fn()}
            onInvoiceReady={vi.fn()}
            onRefresh={vi.fn()}
          />
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('reception-manual-rx-modal')).toBeInTheDocument();
    });
    expect(screen.getByText(/Azithromycin 500mg/i)).toBeInTheDocument();
    expect(screen.getByTestId('open-pharmacy-pos-btn')).toBeInTheDocument();

    // Enter medicine name without matching stock -> Notify OPD Doctor button appears
    fireEvent.change(screen.getByPlaceholderText(/e\.g\., Amoxicillin 500mg/i), {
      target: { value: 'Azithromycin 500mg' },
    });
    fireEvent.click(screen.getByTestId('notify-oos-doctor-btn'));

    await waitFor(() => {
      expect(storeMocks.reportManualPrescriptionOutOfStock).toHaveBeenCalledWith('rx-10', {
        unavailableMedicines: ['Azithromycin 500mg'],
      });
    });
  });
});
