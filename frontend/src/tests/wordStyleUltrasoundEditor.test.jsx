import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import WordStyleUltrasoundEditor from '../components/opd/WordStyleUltrasoundEditor';
import OpdUltrasoundPage from '../pages/opd/OpdUltrasoundPage';
import { opdService } from '../services/opd.service';
import { ETU_ULTRASOUND_TEMPLATES } from '../constants/etuUltrasoundTemplates';
import {
  sanitizeReportHtml,
  normalizePastedHtmlForTheme,
  prepareReportHtmlForPrint,
} from '../utils/sanitizeReportHtml';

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
    amendUltrasoundReport: vi.fn(),
    downloadUltrasoundPdf: vi.fn(),
  },
}));

vi.mock('../services/reception.service', () => ({
  receptionService: { searchPatients: vi.fn().mockResolvedValue({ patients: [] }) },
}));

describe('Option B — WordStyleUltrasoundEditor Unlock, MS Word Copy/Paste, Formatting & Undo/Redo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  it('extracts MS Word StartFragment HTML cleanly without dropping content or preserving unsafe scripts', () => {
    const wordClipboardEnvelope = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
        <head><meta charset="utf-8"><style>p.MsoNormal { mso-style-name: Normal; }</style></head>
        <body>
          <!--StartFragment-->
          <h2 style="color: #0369a1; mso-line-height-rule: exactly;" contenteditable="false">ABDOMINAL ULTRASOUND</h2>
          <p class="MsoNormal" onclick="evil()"><strong>LIVER:</strong> Normal size (13.4 cm), homogeneous echotexture.<o:p></o:p></p>
          <ul><li>No intrahepatic biliary ductal dilatation</li><li>Normal portal vein flow</li></ul>
          <script>alert('xss')</script>
          <!--EndFragment-->
        </body>
      </html>
    `;
    const clean = sanitizeReportHtml(wordClipboardEnvelope);
    expect(clean).toContain('ABDOMINAL ULTRASOUND');
    expect(clean).toContain('<strong>LIVER:</strong>');
    expect(clean).toContain('No intrahepatic biliary ductal dilatation');
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('contenteditable');
    expect(clean).not.toContain('mso-line-height-rule');
  });

  it('prioritizes editable MS Word HTML over Windows bitmap image/png preview, supports Select All + replace, Find/Replace, and Undo/Redo', () => {
    const onChange = vi.fn();
    render(<WordStyleUltrasoundEditor value="" onChange={onChange} disabled={false} />);

    const paper = screen.getByRole('textbox', {
      name: /Word-style ultrasound report document editor/i,
    });
    expect(paper).toHaveAttribute('contenteditable', 'true');
    expect(paper).toHaveAttribute('aria-readonly', 'false');

    // 1. Type initial text
    paper.innerHTML = '<p>Initial clinical note</p>';
    fireEvent.input(paper);
    expect(onChange).toHaveBeenLastCalledWith('<p>Initial clinical note</p>');

    // 2. Select All then paste Microsoft Word clipboard containing BOTH image/png (Word preview) AND text/html
    fireEvent.click(screen.getByRole('button', { name: /Select all/i }));
    fireEvent.paste(paper, {
      clipboardData: {
        items: [
          {
            type: 'image/png',
            getAsFile: () => new Blob(['fake-word-screenshot'], { type: 'image/png' }),
          },
        ],
        getData: (type) => {
          if (type === 'text/html') {
            return '<html><head><style>body{}</style></head><body><!--StartFragment--><h3>PELVIC ULTRASOUND</h3><p><strong>Uterus:</strong> Anteverted, normal myometrium.</p><!--EndFragment--></body></html>';
          }
          if (type === 'text/plain') {
            return 'PELVIC ULTRASOUND\nUterus: Anteverted, normal myometrium.';
          }
          return '';
        },
      },
    });

    // Must paste editable text/HTML (NOT an uneditable <img>) and replace the selected initial text
    expect(paper.innerHTML).toContain('PELVIC ULTRASOUND');
    expect(paper.innerHTML).toContain('Anteverted, normal myometrium.');
    expect(paper.innerHTML).not.toContain('<img');
    expect(paper.innerHTML).not.toContain('Initial clinical note');

    // 3. Find & Replace modifies pasted text cleanly
    fireEvent.click(screen.getByRole('button', { name: /Find/i }));
    fireEvent.change(screen.getByPlaceholderText(/Find text/i), { target: { value: 'Anteverted' } });
    fireEvent.change(screen.getByPlaceholderText(/Replace with/i), { target: { value: 'Retroverted' } });
    fireEvent.click(screen.getByRole('button', { name: /^Replace$/i }));
    expect(paper.innerHTML).toContain('Retroverted, normal myometrium.');

    // 4. Undo reverts Find & Replace; Redo restores it
    const undoBtn = screen.getByRole('button', { name: /^Undo$/i });
    const redoBtn = screen.getByRole('button', { name: /^Redo$/i });
    expect(undoBtn).not.toBeDisabled();
    fireEvent.click(undoBtn);
    expect(paper.innerHTML).toContain('Anteverted, normal myometrium.');
    expect(paper.innerHTML).not.toContain('Retroverted');

    expect(redoBtn).not.toBeDisabled();
    fireEvent.click(redoBtn);
    expect(paper.innerHTML).toContain('Retroverted, normal myometrium.');

    // 5. Keyboard Ctrl+Z also triggers Undo cleanly
    fireEvent.keyDown(paper, { key: 'z', ctrlKey: true });
    expect(paper.innerHTML).toContain('Anteverted, normal myometrium.');
  });

  it('runs complete OpdUltrasoundPage Option B workflow: edit fields & Word doc, save draft, reopen, edit again, preview A4, finalize, and unlock via Start New Editable Report', async () => {
    const savedDraft1 = {
      _id: 'us-word-1',
      reportNumber: 'US-20261226-0001',
      reportMode: 'WORD_EDITOR',
      reportTitle: 'ABDOMINAL ULTRASOUND REPORT',
      examinationType: 'Abdominal Ultrasound',
      clinicalIndication: 'Epigastric pain',
      technique: 'Curvilinear 3.5 MHz transducer',
      richReportHtml: '<p><strong>Liver:</strong> Normal echotexture (13.8 cm).</p>',
      findings: 'Liver: Normal echotexture (13.8 cm).',
      impression: 'Normal abdominal ultrasound.',
      recommendations: 'Clinical follow-up in 2 weeks.',
      reportStatus: 'DRAFT',
      version: 1,
      patientId: { _id: 'p-1', fullName: 'Hanna Tesfaye', patientCode: 'BMC-000101', sex: 'FEMALE', ageYears: 29 },
      visitId: { _id: 'v-1', visitNumber: 'VIS-2026-001', status: 'IN_CONSULTATION' },
    };
    const savedFinal = {
      ...savedDraft1,
      richReportHtml: '<p><strong>Liver:</strong> Mild diffuse fatty infiltration.</p>',
      findings: 'Liver: Mild diffuse fatty infiltration.',
      impression: 'Grade I hepatic steatosis.',
      reportStatus: 'FINALIZED',
      version: 2,
    };

    opdService.getQueue.mockResolvedValue([
      { _id: 'v-1', visitNumber: 'VIS-2026-001', tokenNumber: 1, status: 'IN_CONSULTATION', patientId: { _id: 'p-1', fullName: 'Hanna Tesfaye' } },
    ]);
    opdService.getUltrasoundMeta.mockResolvedValue({
      types: ['Abdominal Ultrasound', 'Pelvic Ultrasound'],
      standardTemplates: ETU_ULTRASOUND_TEMPLATES,
      clinicInfo: { clinicNameEn: 'Bethzatha Medium Clinic', address: 'Addis Ababa, Ethiopia', phone: '011-000-0000' },
    });
    opdService.listUltrasoundTemplates.mockResolvedValue([]);
    opdService.listUltrasoundRequests.mockResolvedValue([]);
    opdService.getPatientClinicalHistory.mockResolvedValue({
      patient: { _id: 'p-1', fullName: 'Hanna Tesfaye', patientCode: 'BMC-000101', sex: 'FEMALE', ageYears: 29 },
      visitTimeline: [{ visit: { _id: 'v-1', visitNumber: 'VIS-2026-001', status: 'IN_CONSULTATION', createdAt: new Date().toISOString() } }],
    });
    opdService.listUltrasoundReports.mockResolvedValue([]);
    opdService.createUltrasoundReport.mockResolvedValue(savedDraft1);
    opdService.updateUltrasoundReport.mockResolvedValue(savedFinal);

    render(
      <MemoryRouter initialEntries={['/opd/ultrasound?patientId=p-1&visitId=v-1']}>
        <ThemeProvider>
          <Routes>
            <Route path="/opd/ultrasound" element={<OpdUltrasoundPage />} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    // Switch directly to Option B
    const optBBtn = await screen.findByTestId('mode-btn-option-b');
    fireEvent.click(optBBtn);

    const paper = await screen.findByRole(
      'textbox',
      { name: /Word-style ultrasound report document editor/i },
      { timeout: 6000 }
    );
    expect(paper).toHaveAttribute('contenteditable', 'true');

    // Fill Clinical Indication, Technique / Protocol, Word document, Impression, Recommendations
    fireEvent.change(screen.getByPlaceholderText(/Enter clinical indication/i), {
      target: { value: 'Epigastric pain' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Enter scanning technique/i), {
      target: { value: 'Curvilinear 3.5 MHz transducer' },
    });
    fireEvent.paste(paper, {
      clipboardData: {
        items: [],
        getData: (type) =>
          type === 'text/html'
            ? '<p><strong>Liver:</strong> Normal echotexture (13.8 cm).</p>'
            : 'Liver: Normal echotexture (13.8 cm).',
      },
    });
    fireEvent.change(screen.getByPlaceholderText(/Concise diagnostic impression/i), {
      target: { value: 'Normal abdominal ultrasound.' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Clinical follow-up or correlation/i), {
      target: { value: 'Clinical follow-up in 2 weeks.' },
    });

    // Save Draft
    opdService.listUltrasoundReports.mockResolvedValue([savedDraft1]);
    fireEvent.click(screen.getByRole('button', { name: /Save Draft/i }));

    await waitFor(() => {
      expect(opdService.createUltrasoundReport).toHaveBeenCalledWith(
        expect.objectContaining({
          reportMode: 'WORD_EDITOR',
          clinicalIndication: 'Epigastric pain',
          technique: 'Curvilinear 3.5 MHz transducer',
          impression: 'Normal abdominal ultrasound.',
          recommendations: 'Clinical follow-up in 2 weeks.',
          reportStatus: 'DRAFT',
        })
      );
    });

    // Edit pasted text further after reopening/saving draft and verify updated findings replace stale text
    fireEvent.click(screen.getByRole('button', { name: /Select all/i }));
    fireEvent.paste(paper, {
      clipboardData: {
        items: [],
        getData: (type) =>
          type === 'text/html'
            ? '<p><strong>Liver:</strong> Mild diffuse fatty infiltration.</p>'
            : 'Liver: Mild diffuse fatty infiltration.',
      },
    });
    fireEvent.change(screen.getByPlaceholderText(/Concise diagnostic impression/i), {
      target: { value: 'Grade I hepatic steatosis.' },
    });

    // Preview A4 Report displays exact edited text + Technique + Indication
    fireEvent.click(screen.getByRole('button', { name: /Preview & Print A4/i }));
    const sheet = screen.getByLabelText('Printable Ultrasound Report Preview');
    expect(sheet).toHaveAttribute('data-report-mode', 'WORD_EDITOR');
    expect(sheet).toHaveTextContent('Curvilinear 3.5 MHz transducer');
    expect(sheet).toHaveTextContent('Mild diffuse fatty infiltration.');
    expect(sheet).toHaveTextContent('Grade I hepatic steatosis.');
    fireEvent.click(screen.getByRole('button', { name: /Back to Edit/i }));

    // Finalize Report -> verifies updated findings sent (NOT stale old text)
    opdService.listUltrasoundReports.mockResolvedValue([savedFinal]);
    fireEvent.click(screen.getByRole('button', { name: /Finalize Ultrasound Report/i }));

    await waitFor(() => {
      expect(opdService.updateUltrasoundReport).toHaveBeenCalledWith(
        'us-word-1',
        expect.objectContaining({
          reportMode: 'WORD_EDITOR',
          findings: 'Liver: Mild diffuse fatty infiltration.',
          reportStatus: 'FINALIZED',
        })
      );
    });

    // Finalized report shows clear read-only banner with quick Start New Editable Report unlock button
    expect(await screen.findByText(/Viewing Finalized Report \(Read-Only\)/i)).toBeInTheDocument();
    expect(paper).toHaveAttribute('contenteditable', 'false');

    // Clicking Start New Editable Report immediately unlocks Option B again
    fireEvent.click(screen.getByRole('button', { name: /Start New Editable Report/i }));
    await waitFor(() => {
      expect(paper).toHaveAttribute('contenteditable', 'true');
    });
  });

  it('strips conflicting neutral black/white colors on paste so text dynamically adapts between Dark Mode and Light Mode without losing content or print quality', async () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    const onChange = vi.fn();
    render(<WordStyleUltrasoundEditor value="" onChange={onChange} disabled={false} />);

    const paper = screen.getByRole('textbox', {
      name: /Word-style ultrasound report document editor/i,
    });
    expect(paper).toHaveAttribute('data-editor-theme', 'dark');
    // Must NOT hardcode inline white color onto the editable root
    expect(paper.style.color).toBe('');

    // 1. Paste Microsoft Word HTML containing black, windowtext, legacy <font color="black">, white bg, & intentional coral accent
    const wordHtml =
      '<!--StartFragment-->' +
      '<h2 style="color: #000000;">ABDOMINAL SCAN</h2>' +
      '<p style="color: windowtext; background-color: #ffffff;"><strong>Liver:</strong> <font color="black">Normal parenchymal echotexture.</font></p>' +
      '<p style="color: rgb(33, 37, 41);"><span>Spleen: Normal size.</span> <span style="color: #f87171;">Urgent note</span></p>' +
      '<ul><li style="color: rgb(0, 0, 0);">No free fluid</li><li style="color: #111111;"><em>Normal kidneys</em></li></ul>' +
      '<!--EndFragment-->';

    fireEvent.paste(paper, {
      clipboardData: {
        items: [],
        getData: (type) => (type === 'text/html' ? wordHtml : ''),
      },
    });

    // Conflicting neutral colors & white highlights are stripped so CSS variables control Dark vs Light dynamically
    expect(paper.innerHTML).toContain('ABDOMINAL SCAN');
    expect(paper.innerHTML).toContain('Normal parenchymal echotexture.');
    expect(paper.innerHTML).toContain('<strong>Liver:</strong>');
    expect(paper.innerHTML).toContain('<em>Normal kidneys</em>');
    expect(paper.innerHTML).not.toMatch(/color:\s*(black|windowtext|#000000|#111111|#ffffff|white|rgb\(0,\s*0,\s*0\)|rgb\(33,\s*37,\s*41\)|rgb\(255,\s*255,\s*255\))/i);
    expect(paper.innerHTML).not.toMatch(/background-color:\s*(#ffffff|white|rgb\(255,\s*255,\s*255\))/i);
    // Intentional saturated accent color preserved
    expect(paper.innerHTML).toMatch(/color:\s*(#f87171|rgb\(248,\s*113,\s*113\))/i);

    const callsBeforeThemeSwitch = onChange.mock.calls.length;

    // 2. Switch live to Light Mode WITHOUT refreshing or losing content
    document.documentElement.setAttribute('data-theme', 'light');
    await waitFor(() => {
      expect(paper).toHaveAttribute('data-editor-theme', 'light');
    });
    expect(paper.innerHTML).toContain('ABDOMINAL SCAN');
    expect(paper.innerHTML).toContain('Normal parenchymal echotexture.');
    // Switching theme must NOT trigger spurious edits/autosaves or wipe content
    expect(onChange.mock.calls.length).toBe(callsBeforeThemeSwitch);
    expect(screen.getByRole('button', { name: /Color Default \(Dark\)/i })).toBeInTheDocument();

    // 3. Switch back to Dark Mode -> content intact and palette returns to Default (White)
    document.documentElement.setAttribute('data-theme', 'dark');
    await waitFor(() => {
      expect(paper).toHaveAttribute('data-editor-theme', 'dark');
    });
    expect(paper.innerHTML).toContain('Normal parenchymal echotexture.');
    expect(screen.getByRole('button', { name: /Color Default \(White\)/i })).toBeInTheDocument();

    // 4. Google Docs dark RGB HTML & hardcoded white HTML both become clean & theme-aware
    const gdocsNormalized = normalizePastedHtmlForTheme(
      sanitizeReportHtml('<p style="color:rgb(0,0,0);background-color:#ffffff;">Gallbladder: No calculi seen.</p>')
    );
    expect(gdocsNormalized).toBe('<p>Gallbladder: No calculi seen.</p>');

    const whiteNormalized = normalizePastedHtmlForTheme(
      sanitizeReportHtml('<p style="color:#ffffff;">Previously pasted white text.</p>')
    );
    expect(whiteNormalized).toBe('<p>Previously pasted white text.</p>');

    // 5. A4 Print conversion keeps dark ink on white paper even if stored HTML had white inline text
    const printReady = prepareReportHtmlForPrint('<h2 style="color: #7dd3fc;">SCAN</h2><p style="color: #ffffff;">Normal study.</p>');
    expect(printReady).toMatch(/color:\s*(#0369a1|rgb\(3,\s*105,\s*161\))/i);
    expect(printReady).toMatch(/color:\s*(#0f172a|rgb\(15,\s*23,\s*42\))/i);

    // 6. Plain-text multi-paragraph paste creates clean theme-neutral paragraphs
    fireEvent.click(screen.getByRole('button', { name: /Select all/i }));
    fireEvent.paste(paper, {
      clipboardData: {
        items: [],
        getData: (type) =>
          type === 'text/plain'
            ? 'IMPRESSION:\nNormal abdominal ultrasound.\n\nNo focal lesion detected.'
            : '',
      },
    });
    expect(paper.innerHTML).toContain('Normal abdominal ultrasound.');
    expect(paper.innerHTML).toContain('No focal lesion detected.');
    expect(paper.innerHTML).not.toMatch(/color:\s*(#ffffff|white|rgb\(255,\s*255,\s*255\))/i);
  });

  it('switches the actual document canvas dynamically between Dark Mode and Light Mode while keeping A4 print white/black', () => {
    const css = readFileSync(
      resolve(__dirname, '../styles/ultrasound-a4-print.css'),
      'utf8'
    );

    // Original stage layout preserved in both themes
    expect(css).toMatch(/\.us-word-stage\s*\{[^}]*background:\s*rgba\(15,\s*23,\s*42,\s*0\.42\)/s);
    expect(css).toMatch(/\[data-theme='light'\]\s*\.us-word-stage\s*\{[^}]*background:\s*#e2e8f0/s);

    // Dark Mode canvas is a distinct dark slate surface with light text (NOT hardcoded white)
    const darkPaperBlock = css.match(/\.us-word-paper\s*\{([^}]*)\}/)?.[1] || '';
    expect(darkPaperBlock).toContain('--us-editor-bg: #162033');
    expect(darkPaperBlock).toContain('--us-editor-fg: #f8fafc');
    expect(darkPaperBlock).not.toContain('background-color: #ffffff !important');
    expect(darkPaperBlock).toContain('--us-editor-heading: #7dd3fc');
    expect(darkPaperBlock).toContain('--us-editor-th-bg: #1e293b');

    // Light Mode canvas switches cleanly to white paper with dark text
    expect(css).toMatch(/\[data-theme='light'\]\s*\.us-word-paper[\s\S]*?--us-editor-bg:\s*#ffffff[\s\S]*?--us-editor-fg:\s*#1f2937/);

    // Dark Mode neutralizes pasted black text and white highlights; Light Mode neutralizes white text
    expect(css).toContain("[data-theme='dark'] .us-word-paper [style*=\"color: #000\" i]");
    expect(css).toContain("[data-theme='dark'] .us-word-paper [style*=\"background-color: #fff\" i]");
    expect(css).toContain("[data-theme='light'] .us-word-paper [style*=\"color: #fff\" i]");

    // Print CSS keeps white background and dark text regardless of screen theme
    expect(css).toMatch(/@media print\s*\{[\s\S]*?\.us-a4-sheet\s*\{[\s\S]*?background:\s*#ffffff\s*!important;[\s\S]*?color:\s*#0f172a\s*!important;/);
  });
});
