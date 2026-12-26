import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import OpdUltrasoundPage from '../pages/opd/OpdUltrasoundPage';
import { opdService } from '../services/opd.service';
import { ETU_ULTRASOUND_TEMPLATES } from '../constants/etuUltrasoundTemplates';
import { sanitizeReportHtml } from '../utils/sanitizeReportHtml';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'doc-1', username: 'Doctor', displayName: 'Dr. Dawit', role: 'OPD_DOCTOR' },
    logout: vi.fn(),
  }),
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, unreadCount: 0, notifications: [] }),
}));

vi.mock('../context/TransferSuccessContext', () => ({
  useTransferSuccess: () => ({ showTransferSuccess: vi.fn() }),
}));

vi.mock('../services/opd.service', () => ({
  opdService: {
    getQueue: vi.fn(),
    getPatientClinicalHistory: vi.fn(),
    getUltrasoundExamTypes: vi.fn(),
    getUltrasoundMeta: vi.fn(),
    listUltrasoundTemplates: vi.fn(),
    listUltrasoundReports: vi.fn(),
    listUltrasoundRequests: vi.fn(),
    getUltrasoundReportById: vi.fn(),
    createUltrasoundReport: vi.fn(),
    updateUltrasoundReport: vi.fn(),
    downloadUltrasoundPdf: vi.fn(),
  },
}));

vi.mock('../services/reception.service', () => ({
  receptionService: { searchPatients: vi.fn().mockResolvedValue({ patients: [] }) },
}));

const STRUCTURED_ABDOMINAL = {
  _id: 'tpl-abd',
  code: 'ABDOMINAL_US',
  name: 'Standard Abdominal Ultrasound Report',
  examinationType: 'Abdominal Ultrasound',
  reportTitle: 'ABDOMINAL ULTRASOUND EXAMINATION REPORT',
  accentColor: 'cyan',
  version: 1,
  isDefaultForType: true,
  isActive: true,
  sections: [
    { key: 'liver', title: 'Liver', placeholder: 'Enter finding — liver', accentColor: 'cyan', required: true },
  ],
  measurements: [
    { key: 'liver_span', label: 'Liver Span', unit: 'cm', placeholder: 'Enter measurement', referenceNote: '< 15.5 cm', required: false },
  ],
};

const setupMocks = () => {
  opdService.getQueue.mockResolvedValue([
    { _id: 'v-1', visitNumber: 'VIS-2026-001', tokenNumber: 1, status: 'IN_CONSULTATION', patientId: { _id: 'p-1', fullName: 'Hanna Tesfaye' } },
  ]);
  opdService.getUltrasoundMeta.mockResolvedValue({
    types: ['Abdominal Ultrasound', 'Pelvic Ultrasound'],
    standardTemplates: ETU_ULTRASOUND_TEMPLATES,
    clinicInfo: { clinicNameEn: 'Bethzatha Medium Clinic', address: 'Addis Ababa, Ethiopia', phone: '011-000-0000' },
  });
  opdService.listUltrasoundTemplates.mockResolvedValue([STRUCTURED_ABDOMINAL]);
  opdService.listUltrasoundRequests.mockResolvedValue([]);
  opdService.getPatientClinicalHistory.mockResolvedValue({
    patient: { _id: 'p-1', fullName: 'Hanna Tesfaye', patientCode: 'BMC-000101', sex: 'FEMALE', ageYears: 29 },
    visitTimeline: [{ visit: { _id: 'v-1', visitNumber: 'VIS-2026-001', status: 'IN_CONSULTATION', createdAt: new Date().toISOString() } }],
  });
  opdService.listUltrasoundReports.mockResolvedValue([]);
};

describe('Three-Mode Ultrasound Reporting System (Option A ETU Default, Option B Word Editor, Option C Structured)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupMocks();
  });

  it('defaults to Option A with all 22 ETU templates, filters via Quick Filter, loads & edits template, enforces overwrite & clinical safety guards, and renders A4 preview', async () => {
    opdService.createUltrasoundReport.mockResolvedValue({
      _id: 'us-opt-a-1',
      reportNumber: 'US-20261225-0001',
      reportMode: 'STANDARD_TEMPLATE',
      standardTemplateKey: 'abdominal_us',
      templateNameSnapshot: 'Abdominal Ultrasound',
      reportTitle: 'ABDOMINAL ULTRASOUND',
      examinationType: 'Abdominal Ultrasound',
      comparison: 'None available.',
      findings: 'LIVER:\nNormal size (13.2 cm), edited for patient.',
      impression: 'Normal Abdominal Ultrasound.',
      reportStatus: 'DRAFT',
      version: 1,
      patientId: { _id: 'p-1', fullName: 'Hanna Tesfaye', patientCode: 'BMC-000101' },
      visitId: { _id: 'v-1', visitNumber: 'VIS-2026-001' },
    });

    render(
      <MemoryRouter initialEntries={['/opd/ultrasound?patientId=p-1&visitId=v-1']}>
        <ThemeProvider>
          <Routes>
            <Route path="/opd/ultrasound" element={<OpdUltrasoundPage />} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    // Option A is selected by default
    const optABtn = await screen.findByTestId('mode-btn-option-a');
    expect(optABtn).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/Radiology Report — Ultrasound/i)).toBeInTheDocument();

    // All 22 ETU templates available in dropdown
    const tplSelect = screen.getByLabelText(/Choose Standard Ultrasound Template/i);
    expect(tplSelect.querySelectorAll('option').length).toBe(23); // 1 placeholder + 22 ETU templates

    // Quick Filter narrows templates accurately
    const quickFilter = screen.getByLabelText(/Quick Filter/i);
    fireEvent.change(quickFilter, { target: { value: 'Doppler' } });
    expect(tplSelect.querySelectorAll('option').length).toBe(9); // 1 placeholder + 8 Doppler templates

    // Clear filter and select Abdominal Ultrasound
    fireEvent.change(quickFilter, { target: { value: '' } });
    fireEvent.change(tplSelect, { target: { value: 'abdominal_us' } });

    expect(await screen.findByTestId('loaded-standard-template-indicator')).toHaveTextContent('Abdominal Ultrasound');
    const findingsBox = screen.getByLabelText(/Anatomical & Clinical Findings/i);
    expect(findingsBox.value).toContain('LIVER:');
    expect(findingsBox.value).toContain('GALLBLADDER & BILIARY TREE:');

    // Clinical safety check blocks immediate blind finalization of untouched template defaults
    fireEvent.click(screen.getByRole('button', { name: /Finalize Ultrasound Report/i }));
    expect(await screen.findByText(/Clinical Safety Check/i)).toBeInTheDocument();
    expect(opdService.createUltrasoundReport).not.toHaveBeenCalled();

    // Editing findings triggers overwrite protection if clinician picks another template
    fireEvent.change(findingsBox, { target: { value: 'LIVER:\nNormal size (13.2 cm), edited for patient.' } });
    fireEvent.change(tplSelect, { target: { value: 'breast_us' } });
    expect(await screen.findByText(/Protect Existing Ultrasound Report Content/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));

    // Save Draft succeeds with reportMode = STANDARD_TEMPLATE
    fireEvent.click(screen.getByRole('button', { name: /Save Draft/i }));
    await waitFor(() => {
      expect(opdService.createUltrasoundReport).toHaveBeenCalledWith(
        expect.objectContaining({
          reportMode: 'STANDARD_TEMPLATE',
          standardTemplateKey: 'abdominal_us',
          reportStatus: 'DRAFT',
        })
      );
    });

    // A4 Preview renders Option A report cleanly
    fireEvent.click(screen.getAllByRole('button', { name: /Preview/i })[1]);
    const sheet = screen.getByLabelText('Printable Ultrasound Report Preview');
    expect(sheet).toHaveAttribute('data-report-mode', 'STANDARD_TEMPLATE');
    expect(sheet).toHaveTextContent('Bethzatha Medium Clinic');
    expect(sheet).toHaveTextContent('Hanna Tesfaye');
    expect(sheet).toHaveTextContent('Normal size (13.2 cm), edited for patient.');
    expect(screen.getByRole('button', { name: /Print A4 Report/i })).toBeInTheDocument();
  });

  it('sanitizes pasted Microsoft Word HTML in Option B, warns on cross-mode unsaved changes, and preserves Option C structured mode', async () => {
    // Unit-check sanitizer directly for Word MSO comments & XSS stripping
    const cleaned = sanitizeReportHtml(
      '<!--[if gte mso 9]><xml></xml><![endif]--><h2>Pelvic Ultrasound</h2><p onclick="bad()"><strong>Uterus:</strong> Anteverted.</p><script>evil()</script><img src="javascript:alert(1)" onerror="x()" />'
    );
    expect(cleaned).toContain('<h2>Pelvic Ultrasound</h2>');
    expect(cleaned).toContain('<strong>Uterus:</strong>');
    expect(cleaned).not.toContain('<script');
    expect(cleaned).not.toContain('onclick');
    expect(cleaned).not.toContain('javascript:');

    render(
      <MemoryRouter initialEntries={['/opd/ultrasound?patientId=p-1&visitId=v-1']}>
        <ThemeProvider>
          <Routes>
            <Route path="/opd/ultrasound" element={<OpdUltrasoundPage />} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    // Edit Option A findings so form becomes dirty
    const findingsBox = await screen.findByLabelText(/Anatomical & Clinical Findings/i);
    fireEvent.change(findingsBox, { target: { value: 'Unsaved clinical finding note.' } });

    // Attempt switch to Option B -> shows unsaved mode switch warning modal
    fireEvent.click(screen.getByTestId('mode-btn-option-b'));
    expect(await screen.findByText(/Switch Reporting Mode with Unsaved Changes/i)).toBeInTheDocument();

    // Switch keeping content in editor
    fireEvent.click(screen.getByRole('button', { name: /Switch & Keep in Editor/i }));

    // Option B Word-style editor mounts lazily with formatting toolbar
    const wordEditor = await screen.findByTestId('word-style-ultrasound-editor', {}, { timeout: 6000 });
    expect(wordEditor).toBeInTheDocument();
    expect(screen.getByRole('toolbar', { name: /Word-style formatting toolbar/i })).toBeInTheDocument();

    // Paste MS Word HTML into Option B paper canvas
    const paper = screen.getByRole('textbox', { name: /Word-style ultrasound report document editor/i });
    fireEvent.paste(paper, {
      clipboardData: {
        items: [],
        getData: (type) =>
          type === 'text/html'
            ? '<h2>WORD REPORT</h2><p>Normal liver.</p><script>alert(1)</script>'
            : 'WORD REPORT\nNormal liver.',
      },
    });
    expect(paper.innerHTML).toContain('WORD REPORT');
    expect(paper.innerHTML).not.toContain('<script');

    // A4 Preview renders Option B formatted document
    fireEvent.click(screen.getAllByRole('button', { name: /Preview/i })[1]);
    const sheetB = screen.getByLabelText('Printable Ultrasound Report Preview');
    expect(sheetB).toHaveAttribute('data-report-mode', 'WORD_EDITOR');
    expect(sheetB).toHaveTextContent('WORD REPORT');
    fireEvent.click(screen.getByRole('button', { name: /Back to Edit/i }));

    // Switch to Option C Structured Mode
    fireEvent.click(screen.getByTestId('mode-btn-option-c'));
    fireEvent.click(await screen.findByRole('button', { name: /Switch & Keep in Editor/i }));
    expect(await screen.findByRole('button', { name: /Load Report Template/i })).toBeInTheDocument();
  });
});
