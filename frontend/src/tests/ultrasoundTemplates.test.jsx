import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import OpdUltrasoundPage from '../pages/opd/OpdUltrasoundPage';
import UltrasoundTemplatesPage from '../pages/admin/UltrasoundTemplatesPage';
import { opdService } from '../services/opd.service';
import { adminService } from '../services/admin.service';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'doc-1', username: 'Doctor', displayName: 'Dr. Dawit', role: 'OPD_DOCTOR' },
    logout: vi.fn(),
  }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, unreadCount: 0, notifications: [] }),
}));

vi.mock('../services/opd.service', () => ({
  opdService: {
    getQueue: vi.fn(),
    getPatientClinicalHistory: vi.fn(),
    getUltrasoundExamTypes: vi.fn(),
    getUltrasoundMeta: vi.fn(),
    listUltrasoundTemplates: vi.fn(),
    listUltrasoundReports: vi.fn(),
    getUltrasoundReportById: vi.fn(),
    createUltrasoundReport: vi.fn(),
    updateUltrasoundReport: vi.fn(),
    downloadUltrasoundPdf: vi.fn(),
  },
}));

vi.mock('../services/admin.service', () => ({
  adminService: {
    getSettings: vi.fn(),
    listUltrasoundTemplates: vi.fn(),
    createUltrasoundTemplate: vi.fn(),
    updateUltrasoundTemplate: vi.fn(),
    toggleUltrasoundTemplateStatus: vi.fn(),
  },
}));

vi.mock('../services/reception.service', () => ({
  receptionService: { searchPatients: vi.fn().mockResolvedValue({ patients: [] }) },
}));

const ABDOMINAL_TEMPLATE = {
  _id: 'tpl-abd',
  code: 'ABDOMINAL_US',
  name: 'Standard Abdominal Ultrasound Report',
  examinationType: 'Abdominal Ultrasound',
  reportTitle: 'ABDOMINAL ULTRASOUND EXAMINATION REPORT',
  accentColor: 'cyan',
  version: 1,
  isDefaultForType: true,
  isActive: true,
  indicationPlaceholder: 'Enter clinical indication — RUQ pain',
  techniquePlaceholder: 'Enter probe details',
  impressionPlaceholder: 'Enter concise sonographic impression',
  recommendationsPlaceholder: 'Enter follow-up',
  sections: [
    { key: 'liver', title: 'Liver', placeholder: 'Enter finding — size and echogenicity', accentColor: 'cyan', required: true },
    { key: 'gb', title: 'Gallbladder', placeholder: 'Enter finding — wall and calculi', accentColor: 'teal', required: false },
  ],
  measurements: [
    { key: 'liver_span', label: 'Liver Span', unit: 'cm', placeholder: 'Enter measurement', referenceNote: 'Ref: < 15.5 cm', required: false },
  ],
};

describe('Ultrasound Templates, Preview, Overwrite Protection, Back Confirmation & Admin Manager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads empty non-fabricated template on Load Report Template click, protects existing reports, renders A4 Preview, and triggers Unsaved Back confirmation', async () => {
    opdService.getQueue.mockResolvedValue([
      { _id: 'v-1', visitNumber: 'VIS-101', tokenNumber: 1, status: 'IN_CONSULTATION', patientId: { _id: 'p-1', fullName: 'Hanna Tesfaye' } },
    ]);
    opdService.getUltrasoundMeta.mockResolvedValue({
      types: ['Abdominal Ultrasound', 'Pelvic Ultrasound'],
      clinicInfo: { clinicNameEn: 'Betezata Medium Clinic', address: 'Addis Ababa' },
    });
    opdService.listUltrasoundTemplates.mockResolvedValue([ABDOMINAL_TEMPLATE]);
    opdService.getPatientClinicalHistory.mockResolvedValue({
      patient: { _id: 'p-1', fullName: 'Hanna Tesfaye', patientCode: 'BMC-000101', sex: 'FEMALE', ageYears: 29 },
      visitTimeline: [{ visit: { _id: 'v-1', visitNumber: 'VIS-101', status: 'IN_CONSULTATION', createdAt: new Date().toISOString() } }],
    });
    opdService.listUltrasoundReports.mockResolvedValue([]);
    opdService.createUltrasoundReport.mockResolvedValue({
      _id: 'us-draft-1',
      reportNumber: 'US-20261217-0099',
      templateId: 'tpl-abd',
      templateNameSnapshot: 'Standard Abdominal Ultrasound Report',
      examinationType: 'Abdominal Ultrasound',
      reportStatus: 'DRAFT',
      version: 1,
      structuredFindings: [
        { key: 'liver', title: 'Liver', value: 'Liver measures 13.5 cm, homogeneous.', required: true },
      ],
      measurements: [{ key: 'liver_span', label: 'Liver Span', value: '13.5', unit: 'cm' }],
      impression: 'Normal liver size.',
      patientId: { _id: 'p-1', fullName: 'Hanna Tesfaye', patientCode: 'BMC-000101' },
      visitId: { _id: 'v-1', visitNumber: 'VIS-101' },
    });

    render(
      <MemoryRouter initialEntries={['/opd/ultrasound?patientId=p-1&visitId=v-1']}>
        <ThemeProvider>
          <Routes>
            <Route path="/opd/ultrasound" element={<OpdUltrasoundPage />} />
            <Route path="/opd/consultation/:visitId" element={<div>Consult Investigations Route</div>} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('mode-btn-option-c')).toBeInTheDocument();
    });

    // Switch from default Option A to Option C Structured Mode to verify legacy structured workflow
    fireEvent.click(screen.getByTestId('mode-btn-option-c'));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Load Report Template/i })).toBeInTheDocument();
    });

    // Click Load Report Template -> populates empty editable Liver/Gallbladder sections (not pre-filled "Normal")
    fireEvent.click(screen.getByRole('button', { name: /Load Report Template/i }));
    const liverInput = await screen.findByLabelText('Liver');
    expect(liverInput.value).toBe('');

    // Edit findings & measurements -> becomes dirty
    fireEvent.change(liverInput, { target: { value: 'Liver measures 13.5 cm, homogeneous.' } });
    fireEvent.change(screen.getByLabelText('Liver Span'), { target: { value: '13.5' } });
    fireEvent.change(screen.getByPlaceholderText(/Enter concise sonographic impression/i), {
      target: { value: 'Normal liver size.' },
    });

    // Clicking Preview Report renders realistic A4 sheet with patient + findings + clinic branding
    fireEvent.click(screen.getByRole('button', { name: /Preview A4 Report/i }));
    expect(screen.getByLabelText('Printable Ultrasound Report Preview')).toBeInTheDocument();
    expect(screen.getAllByText(/Hanna Tesfaye/).length).toBeGreaterThanOrEqual(2);
    fireEvent.click(screen.getByRole('button', { name: /Back to Edit/i }));

    // Clicking Load Report Template while clinical text exists triggers overwrite protection modal
    fireEvent.click(screen.getByRole('button', { name: /Load Report Template/i }));
    expect(screen.getByText(/Protect Existing Ultrasound Report Content/i)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /Cancel/i })[0]);

    // Clicking Back button while unsaved changes exist shows confirmation modal -> Save Draft & Go Back
    fireEvent.click(screen.getByRole('button', { name: /Back to previous clinical page/i }));
    expect(screen.getByText(/Unsaved Ultrasound Changes/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Save Draft & Go Back/i }));

    await waitFor(() => {
      expect(opdService.createUltrasoundReport).toHaveBeenCalledWith(
        expect.objectContaining({
          templateId: 'tpl-abd',
          reportStatus: 'DRAFT',
        })
      );
      expect(screen.getByText('Consult Investigations Route')).toBeInTheDocument();
    });
  });

  it('allows Admin to view, create, preview, and toggle ultrasound templates', async () => {
    adminService.getSettings.mockResolvedValue({
      clinicNameEn: 'Betezata Medium Clinic',
      ultrasoundExamTypes: ['Abdominal Ultrasound', 'Pelvic Ultrasound'],
    });
    adminService.listUltrasoundTemplates.mockResolvedValue([ABDOMINAL_TEMPLATE]);
    adminService.toggleUltrasoundTemplateStatus.mockResolvedValue({
      ...ABDOMINAL_TEMPLATE,
      isActive: false,
    });
    adminService.createUltrasoundTemplate.mockResolvedValue({
      ...ABDOMINAL_TEMPLATE,
      _id: 'tpl-new',
      code: 'SCROTAL_US',
      name: 'Scrotal Ultrasound Template',
      examinationType: 'Scrotal Ultrasound',
    });

    render(
      <MemoryRouter initialEntries={['/admin/ultrasound-templates']}>
        <ThemeProvider>
          <UltrasoundTemplatesPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Standard Abdominal Ultrasound Report')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
    expect(screen.getByText('Ultrasound Report Template Preview')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Back to Edit/i }));

    fireEvent.click(screen.getByRole('button', { name: /Deactivate/i }));
    await waitFor(() => {
      expect(adminService.toggleUltrasoundTemplateStatus).toHaveBeenCalledWith('tpl-abd', false);
    });

    fireEvent.click(screen.getByRole('button', { name: /Create New Template/i }));
    fireEvent.change(screen.getByPlaceholderText(/e\.g\. Standard Abdominal Ultrasound Report/i), {
      target: { value: 'Scrotal Ultrasound Template' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Template/i }));

    await waitFor(() => {
      expect(adminService.createUltrasoundTemplate).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Scrotal Ultrasound Template',
        })
      );
    });
  });
});
