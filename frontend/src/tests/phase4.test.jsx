import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import OpdDashboardPage from '../pages/opd/OpdDashboardPage';
import ConsultationWorkspacePage from '../pages/opd/ConsultationWorkspacePage';
import { opdService } from '../services/opd.service';
import { receptionService } from '../services/reception.service';

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, connected: false }),
}));

vi.mock('../services/opd.service', () => ({
  opdService: {
    getDashboard: vi.fn(),
    getQueue: vi.fn(),
    acceptVisit: vi.fn(),
    getPatientClinicalHistory: vi.fn(),
    getLabCatalog: vi.fn(),
    getVisitLabResults: vi.fn(),
    recordVitals: vi.fn(),
    saveConsultation: vi.fn(),
    createLabRequest: vi.fn(),
    createPrescription: vi.fn(),
    getPrescriptionDraft: vi.fn(),
    savePrescriptionDraft: vi.fn(),
  },
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    getStockOverview: vi.fn(),
  },
}));

describe('Phase 4 Frontend: OPD Dashboard & Consultation Workspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders OpdDashboardPage with 5 live KPI cards and queue actions', async () => {
    opdService.getDashboard.mockResolvedValue({
      waitingCount: 4,
      inConsultationCount: 2,
      awaitingInvestigationCount: 1,
      awaitingLabResultsCount: 3,
      completedConsultationsCount: 5,
      liveQueue: [
        {
          _id: 'vis1',
          tokenNumber: 1,
          visitNumber: 'VIS-20261210-0001',
          status: 'OPD_WAITING',
          waitingMinutes: 8,
          patientId: { _id: 'pat1', patientCode: 'BMC-000001', fullName: 'Abel Girma' },
        },
      ],
    });

    render(
      <MemoryRouter>
        <ThemeProvider>
          <OpdDashboardPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('4')).toBeInTheDocument();
      expect(screen.getByText('Abel Girma')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Accept & Examine/i })).toBeInTheDocument();
    });
  });

  it('renders ConsultationWorkspacePage with Vitals, Consultation, Investigations, Results & Prescription tabs', async () => {
    opdService.getQueue.mockResolvedValue([
      {
        _id: 'vis1',
        tokenNumber: 1,
        visitNumber: 'VIS-20261210-0001',
        status: 'IN_CONSULTATION',
        chiefComplaint: 'Fever',
        patientId: { _id: 'pat1', patientCode: 'BMC-000001', fullName: 'Abel Girma', sex: 'MALE', ageYears: 34, phone: '0911', address: 'Addis' },
      },
    ]);
    opdService.getLabCatalog.mockResolvedValue({
      categories: [{ _id: 'cat1', nameEn: 'Hematology', departmentType: 'LABORATORY' }],
      tests: [{ _id: 't1', categoryId: 'cat1', nameEn: 'Complete Blood Count (CBC)', price: 250 }],
    });
    receptionService.getStockOverview.mockResolvedValue({ items: [] });
    opdService.getPatientClinicalHistory.mockResolvedValue({
      patient: { _id: 'pat1', patientCode: 'BMC-000001', fullName: 'Abel Girma', sex: 'MALE', ageYears: 34, phone: '0911', address: 'Addis' },
      allergies: [{ _id: 'al1', allergen: 'Penicillin', severity: 'SEVERE', status: 'ACTIVE' }],
      visitTimeline: [
        {
          visit: { _id: 'vis1', visitNumber: 'VIS-20261210-0001', visitType: 'NEW', status: 'IN_CONSULTATION', createdAt: new Date().toISOString() },
          vitals: [],
          consultation: null,
          diagnoses: [],
          labRequests: [],
          prescriptions: [],
        },
      ],
    });
    opdService.getVisitLabResults.mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/opd/consultation/vis1']}>
        <ThemeProvider>
          <Routes>
            <Route path="/opd/consultation" element={<ConsultationWorkspacePage />} />
            <Route path="/opd/consultation/:visitId" element={<ConsultationWorkspacePage />} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Abel Girma')).toBeInTheDocument();
      expect(screen.getByText(/Penicillin \(SEVERE\)/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Investigation Requests/i }));
    fireEvent.click(screen.getByRole('button', { name: /Expand All/i }));
    expect(screen.getByText('Complete Blood Count (CBC)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Digital Prescription/i }));
    expect(screen.getByRole('button', { name: /Review Prescription & Send/i })).toBeInTheDocument();
  });

  it('distinguishes verified vs unverified clinic stock and submits External Manual prescriptions cleanly', async () => {
    opdService.createPrescription = vi.fn().mockResolvedValue({
      prescription: {
        _id: 'rx-ext-1',
        prescriptionNumber: 'RX-EXT-1',
        prescriptionMethod: 'EXTERNAL_MANUAL',
        dispenseStatus: 'EXTERNAL_PHARMACY',
      },
      invoice: null,
    });
    receptionService.getStockOverview.mockResolvedValue({
      items: [
        {
          _id: 'm-ver',
          medicineName: 'Amoxicillin 500 mg',
          genericName: 'Amoxicillin',
          strength: '500 mg',
          dosageForm: 'CAPSULE',
          category: 'Antibiotics',
          unit: 'CAP',
          sellingPrice: 300,
          availableVerifiedQuantity: 15,
          availableQuantity: 15,
          unverifiedQuantity: 0,
          expiredQuantity: 0,
          isActive: true,
        },
        {
          _id: 'm-unver',
          medicineName: 'Ciprofloxacin 500 mg',
          genericName: 'Ciprofloxacin',
          strength: '500 mg',
          dosageForm: 'TABLET',
          category: 'Antibiotics',
          unit: 'TAB',
          sellingPrice: 300,
          availableVerifiedQuantity: 0,
          availableQuantity: 0,
          unverifiedQuantity: 10,
          expiredQuantity: 0,
          isActive: true,
        },
      ],
    });
    opdService.getQueue.mockResolvedValue([
      {
        _id: 'vis2',
        visitNumber: 'VIS-20261215-0002',
        status: 'IN_CONSULTATION',
        tokenNumber: 2,
        visitType: 'NEW',
        patientId: { _id: 'pat2', patientCode: 'BMC-000002', fullName: 'Hanna Tesfaye', sex: 'FEMALE', ageYears: 29, phone: '0911776655' },
      },
    ]);
    opdService.getLabCatalog.mockResolvedValue({ categories: [], tests: [] });
    opdService.getPatientClinicalHistory.mockResolvedValue({
      patient: { _id: 'pat2', fullName: 'Hanna Tesfaye', patientCode: 'BMC-000002' },
      allergies: [],
      appointments: [],
      timeline: [
        {
          visit: { _id: 'vis2', visitNumber: 'VIS-20261215-0002', visitType: 'NEW', status: 'IN_CONSULTATION', createdAt: new Date().toISOString() },
          vitals: [],
          consultation: null,
          diagnoses: [],
          labRequests: [],
          prescriptions: [
            {
              _id: 'rx-old',
              prescriptionNumber: 'RX-OLD-1',
              prescriptionMethod: 'EXTERNAL_MANUAL',
              dispenseStatus: 'EXTERNAL_PHARMACY',
              createdAt: new Date().toISOString(),
              items: [{ medicineName: 'Cefixime 400 mg', strength: '400 mg', dosage: '1 tab', frequency: 'OD', durationDays: 5, quantity: 5 }],
            },
          ],
        },
      ],
    });
    opdService.getVisitLabResults.mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/opd/consultation/vis2']}>
        <ThemeProvider>
          <Routes>
            <Route path="/opd/consultation" element={<ConsultationWorkspacePage />} />
            <Route path="/opd/consultation/:visitId" element={<ConsultationWorkspacePage />} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Hanna Tesfaye')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Digital Prescription/i }));
    await waitFor(() => {
      expect(screen.getByText(/Amoxicillin 500 mg/)).toBeInTheDocument();
      expect(screen.getByText(/Ciprofloxacin 500 mg/)).toBeInTheDocument();
    });

    // Click Prescribe Externally shortcut on unverified medicine -> verify it preserves catalog sellingPrice (300.00 ETB) and uses dropdowns
    fireEvent.click(screen.getByRole('button', { name: /Prescribe Externally/i }));
    fireEvent.change(screen.getByLabelText(/Dosage/i), { target: { value: '1 tablet' } });
    fireEvent.change(screen.getByLabelText(/Frequency/i), { target: { value: 'Twice daily' } });
    fireEvent.click(screen.getByRole('button', { name: /Review & Save External Prescription/i }));

    await waitFor(() => {
      expect(screen.getByText('Review & Confirm Prescription')).toBeInTheDocument();
      // Authoritative catalog price (300.00 ETB) and default qty 1 subtotal (300.00 ETB) display even for external/unverified catalog items
      expect(screen.getAllByText(/300\.00 ETB/).length).toBeGreaterThan(0);
    });
    expect(screen.queryByText(/Missing Price/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Save External Prescription/i }));

    await waitFor(() => {
      expect(opdService.createPrescription).toHaveBeenCalledWith(
        expect.objectContaining({
          visitId: 'vis2',
          prescriptionMethod: 'EXTERNAL_MANUAL',
          items: expect.arrayContaining([expect.objectContaining({ medicineName: 'Ciprofloxacin 500 mg' })]),
        })
      );
    });
  });

  it('supports selecting 5 clinic medicines, prevents silent dropping of incomplete lines, and restores saved drafts', async () => {
    opdService.getPrescriptionDraft.mockResolvedValue({
      _id: 'draft1',
      prescriptionMethod: 'CLINIC_PHARMACY',
      clinicalNotes: 'Restored multi-med draft',
      updatedAt: new Date().toISOString(),
      draftItems: [
        { medicineId: 'm1', medicineName: 'Amoxicillin 500 mg', strength: '500 mg', dosageForm: 'CAPSULE', dosage: '1 Cap', frequency: 'TID', durationDays: 7, quantity: 21, route: 'ORAL', instructions: '' },
        { medicineId: 'm2', medicineName: 'Paracetamol 500 mg', strength: '500 mg', dosageForm: 'TABLET', dosage: '1 Tab', frequency: 'QID', durationDays: 3, quantity: 12, route: 'ORAL', instructions: '' },
      ],
    });
    opdService.savePrescriptionDraft.mockResolvedValue({ updatedAt: new Date().toISOString() });
    opdService.createPrescription.mockResolvedValue({
      prescription: { _id: 'rx-5', prescriptionNumber: 'RX-MULTI-5' },
      invoice: { invoiceNumber: 'INV-MULTI-5' },
    });

    receptionService.getStockOverview.mockResolvedValue({
      items: [
        { _id: 'm1', medicineName: 'Amoxicillin 500 mg', genericName: 'Amoxicillin', strength: '500 mg', dosageForm: 'CAPSULE', category: 'Antibiotics', unit: 'CAP', sellingPrice: 300, availableQuantity: 30, isActive: true },
        { _id: 'm2', medicineName: 'Paracetamol 500 mg', genericName: 'Paracetamol', strength: '500 mg', dosageForm: 'TABLET', category: 'Analgesics', unit: 'TAB', sellingPrice: 300, availableQuantity: 30, isActive: true },
        { _id: 'm3', medicineName: 'Ibuprofen 400 mg', genericName: 'Ibuprofen', strength: '400 mg', dosageForm: 'TABLET', category: 'Analgesics', unit: 'TAB', sellingPrice: 300, availableQuantity: 30, isActive: true },
        { _id: 'm4', medicineName: 'Cetirizine 10 mg', genericName: 'Cetirizine', strength: '10 mg', dosageForm: 'TABLET', category: 'Antihistamines', unit: 'TAB', sellingPrice: 300, availableQuantity: 30, isActive: true },
        { _id: 'm5', medicineName: 'Omeprazole 20 mg', genericName: 'Omeprazole', strength: '20 mg', dosageForm: 'CAPSULE', category: 'GI', unit: 'CAP', sellingPrice: 300, availableQuantity: 30, isActive: true },
      ],
    });
    opdService.getQueue.mockResolvedValue([
      {
        _id: 'vis5',
        visitNumber: 'VIS-MULTI-5',
        status: 'IN_CONSULTATION',
        tokenNumber: 5,
        patientId: { _id: 'pat5', patientCode: 'BMC-000005', fullName: 'Multi Med Patient', sex: 'MALE', ageYears: 40, phone: '0911998877' },
      },
    ]);
    opdService.getLabCatalog.mockResolvedValue({ categories: [], tests: [] });
    opdService.getPatientClinicalHistory.mockResolvedValue({
      patient: { _id: 'pat5', fullName: 'Multi Med Patient', patientCode: 'BMC-000005' },
      allergies: [],
      visitTimeline: [{ visit: { _id: 'vis5', visitNumber: 'VIS-MULTI-5', status: 'IN_CONSULTATION', createdAt: new Date().toISOString() }, vitals: [], consultation: null, diagnoses: [], labRequests: [], prescriptions: [] }],
    });
    opdService.getVisitLabResults.mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/opd/consultation/vis5?tab=prescription']}>
        <ThemeProvider>
          <Routes>
            <Route path="/opd/consultation" element={<ConsultationWorkspacePage />} />
            <Route path="/opd/consultation/:visitId" element={<ConsultationWorkspacePage />} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Draft Restored/i)).toBeInTheDocument();
      expect(screen.getByText(/Medicine Line #2 · Paracetamol 500 mg/i)).toBeInTheDocument();
    });

    // Select 3 more verified medicines so total becomes 5 distinct lines
    const selectButtons = screen.getAllByRole('button', { name: /\+ Select/i });
    expect(selectButtons.length).toBe(3);
    fireEvent.click(selectButtons[0]);
    fireEvent.click(selectButtons[1]);
    fireEvent.click(selectButtons[2]);

    await waitFor(() => {
      expect(screen.getByText(/Medicine Line #5 · Omeprazole 20 mg/i)).toBeInTheDocument();
    });

    // Attempting submit while lines 3-5 miss dosage/frequency must show explicit validation error instead of silently dropping!
    fireEvent.click(screen.getByRole('button', { name: /Review Prescription & Send/i }));
    await waitFor(() => {
      expect(screen.getAllByText(/Complete all selected medicine lines before continuing/i).length).toBeGreaterThan(0);
    });
    expect(opdService.createPrescription).not.toHaveBeenCalled();

    // Fill dosage & frequency for lines 3-5 using new dropdowns (plus custom dosage option on line 5!)
    const dosageSelects = screen.getAllByLabelText(/Dosage/i);
    const freqSelects = screen.getAllByLabelText(/Frequency/i);
    for (let i = 2; i < 4; i += 1) {
      fireEvent.change(dosageSelects[i], { target: { value: '1 tablet' } });
      fireEvent.change(freqSelects[i], { target: { value: 'Twice daily' } });
    }
    fireEvent.change(dosageSelects[4], { target: { value: '__CUSTOM__' } });
    const customDosageInputs = screen.getAllByPlaceholderText(/Enter custom dosage/i);
    fireEvent.change(customDosageInputs[customDosageInputs.length - 1], { target: { value: '1 capsule' } });
    fireEvent.change(freqSelects[4], { target: { value: 'Once daily' } });

    fireEvent.click(screen.getAllByRole('button', { name: /Save Draft/i })[0]);
    await waitFor(() => {
      expect(opdService.savePrescriptionDraft).toHaveBeenCalledWith(
        expect.objectContaining({
          visitId: 'vis5',
          items: expect.arrayContaining([
            expect.objectContaining({ medicineName: 'Amoxicillin 500 mg' }),
            expect.objectContaining({ medicineName: 'Omeprazole 20 mg' }),
          ]),
        })
      );
    });

    // Two-step confirmation popup: opens review modal with calculated total -> Back to Edit keeps lines -> Send to Reception submits
    fireEvent.click(screen.getByRole('button', { name: /Review Prescription & Send/i }));
    await waitFor(() => {
      expect(screen.getByText('Review & Confirm Prescription')).toBeInTheDocument();
      // Restored draft qty 21 + 12 + default 1*3 = 36 @ 300 ETB = 10800.00 ETB
      expect(screen.getByText('Estimated Total: 10800.00 ETB')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Back to Edit/i }));
    expect(screen.queryByText('Review & Confirm Prescription')).not.toBeInTheDocument();
    expect(screen.getByText(/Medicine Line #5 · Omeprazole 20 mg/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Review Prescription & Send/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Send Prescription to Reception|Send to Reception/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Send Prescription to Reception|Send to Reception/i }));

    await waitFor(() => {
      expect(opdService.createPrescription).toHaveBeenCalledWith(
        expect.objectContaining({
          visitId: 'vis5',
          prescriptionMethod: 'CLINIC_PHARMACY',
          items: expect.arrayContaining([
            expect.objectContaining({ medicineId: 'm1' }),
            expect.objectContaining({ medicineId: 'm2' }),
            expect.objectContaining({ medicineId: 'm3' }),
            expect.objectContaining({ medicineId: 'm4' }),
            expect.objectContaining({ medicineId: 'm5' }),
          ]),
        })
      );
    });
    expect(opdService.createPrescription.mock.calls[0][0].items).toHaveLength(5);
  }, 45000);

  it('calculates distinct multi-medicine prices cleanly, switches to external inside modal, and locks Complete Visit when clinic Rx is pending', async () => {
    opdService.getPrescriptionDraft.mockResolvedValue(null);
    opdService.createPrescription.mockResolvedValue({
      prescription: { _id: 'rx-ext-switch', prescriptionNumber: 'RX-EXT-SW' },
      invoice: null,
    });
    receptionService.getStockOverview.mockResolvedValue({
      items: [
        { _id: 'p1', medicineName: 'Med A 500 mg', genericName: 'Med A', strength: '500 mg', dosageForm: 'TABLET', category: 'Antibiotics', unit: 'TAB', sellingPrice: 250, availableQuantity: 20, isActive: true },
        { _id: 'p2', medicineName: 'Med B 250 mg', genericName: 'Med B', strength: '250 mg', dosageForm: 'CAPSULE', category: 'Analgesics', unit: 'CAP', sellingPrice: 325, availableQuantity: 20, isActive: true },
        { _id: 'p3', medicineName: 'Med C 20 mg', genericName: 'Med C', strength: '20 mg', dosageForm: 'CAPSULE', category: 'GI', unit: 'CAP', sellingPrice: 410, availableQuantity: 20, isActive: true },
      ],
    });
    opdService.getQueue.mockResolvedValue([
      {
        _id: 'vis6',
        visitNumber: 'VIS-MIX-6',
        status: 'IN_CONSULTATION',
        tokenNumber: 6,
        patientId: { _id: 'pat6', patientCode: 'BMC-000006', fullName: 'Mixed Flow Patient', sex: 'FEMALE', ageYears: 27, phone: '0911223344' },
      },
    ]);
    opdService.getLabCatalog.mockResolvedValue({ categories: [], tests: [] });
    opdService.getPatientClinicalHistory.mockResolvedValue({
      patient: { _id: 'pat6', fullName: 'Mixed Flow Patient', patientCode: 'BMC-000006' },
      allergies: [],
      visitTimeline: [
        {
          visit: { _id: 'vis6', visitNumber: 'VIS-MIX-6', status: 'IN_CONSULTATION', createdAt: new Date().toISOString() },
          vitals: [],
          consultation: null,
          diagnoses: [],
          labRequests: [],
          prescriptions: [
            {
              _id: 'pending-clinic-1',
              prescriptionNumber: 'RX-PEND-1',
              prescriptionMethod: 'CLINIC_PHARMACY',
              paymentStatus: 'UNPAID',
              dispenseStatus: 'PENDING',
              issuedAt: new Date().toISOString(),
              items: [{ _id: 'pi1', medicineName: 'Med A 500 mg', quantity: 4, dosage: '1', frequency: 'BID', durationDays: 5 }],
            },
          ],
        },
      ],
    });
    opdService.getVisitLabResults.mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/opd/consultation/vis6?tab=prescription']}>
        <ThemeProvider>
          <Routes>
            <Route path="/opd/consultation" element={<ConsultationWorkspacePage />} />
            <Route path="/opd/consultation/:visitId" element={<ConsultationWorkspacePage />} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Mixed Flow Patient')).toBeInTheDocument();
    });

    // Complete Visit must be disabled while clinic Rx is pending
    const pendingBtn = screen.getByRole('button', { name: /Awaiting Reception Dispensing/i });
    expect(pendingBtn).toBeDisabled();

    // Select 3 distinct priced medicines (qty defaults 1 * (250 + 325 + 410) = 985.00 ETB)
    const selectBtns = screen.getAllByRole('button', { name: /\+ Select/i });
    fireEvent.click(selectBtns[0]);
    fireEvent.click(selectBtns[1]);
    fireEvent.click(selectBtns[2]);

    const dosageSelects = screen.getAllByLabelText(/Dosage/i);
    const freqSelects = screen.getAllByLabelText(/Frequency/i);
    for (let i = 0; i < 3; i += 1) {
      fireEvent.change(dosageSelects[i], { target: { value: '1 tablet' } });
      fireEvent.change(freqSelects[i], { target: { value: 'Three times daily' } });
    }

    expect(screen.getByText('Estimated Combined Total: 985.00 ETB')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Review Prescription & Send/i }));

    await waitFor(() => {
      expect(screen.getByText('Estimated Total: 985.00 ETB')).toBeInTheDocument();
    });

    // Switch to External inside modal -> confirm external save
    fireEvent.click(screen.getByRole('button', { name: /Use External Prescription/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Confirm & Save External Prescription/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Save External Prescription/i }));

    await waitFor(() => {
      expect(opdService.createPrescription).toHaveBeenCalledWith(
        expect.objectContaining({
          prescriptionMethod: 'EXTERNAL_MANUAL',
          visitId: 'vis6',
        })
      );
    });
  }, 15000);
});
