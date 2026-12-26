import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import fs from 'node:fs';
import path from 'node:path';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import PatientHistoryModal from '../components/common/PatientHistoryModal';
import GlassDateFilterBar from '../components/glass/GlassDateFilterBar';
import { advancedService } from '../services/advanced.service';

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

vi.mock('../services/advanced.service', () => ({
  advancedService: {
    getRolePatientHistory: vi.fn(),
  },
}));

describe('Mobile Responsive Audit — OPD Patient History Popup & System-Wide Breakpoints', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders PatientHistoryModal with clean responsive header, demographics grid, single action bar, search, and all 6 OPD tabs without duplicate DOM controls', async () => {
    advancedService.getRolePatientHistory.mockResolvedValue({
      accessScope: 'OPD_CLINICAL',
      patient: {
        _id: 'pat-1',
        patientCode: 'BMC-000105',
        fullName: 'Abebe Tesfaye Kebede',
        sex: 'MALE',
        ageYears: 38,
        phone: '0911223344',
        address: 'Addis Ababa, Bole Sub-City',
        registrationDate: '2026-01-15T08:00:00Z',
      },
      currentStatus: { label: 'In OPD Consultation', tone: 'info' },
      latestActivity: {
        title: 'OPD Consultation Started',
        description: 'Patient seen in OPD 1',
        department: 'OPD',
        timestamp: new Date().toISOString(),
        isRecent: true,
      },
      visits: [],
      visitTimeline: [],
      consultations: [],
      vitalSigns: [],
      labRequests: [],
      ultrasoundReports: [],
      prescriptions: [],
      admissions: [],
      appointments: [],
      unifiedTimeline: [],
      summary: { totalVisits: 1 },
    });

    const onClose = vi.fn();
    const { container } = render(
      <MemoryRouter>
        <ThemeProvider>
          <PatientHistoryModal isOpen patientId="pat-1" onClose={onClose} />
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Abebe Tesfaye Kebede')).toBeInTheDocument();
    expect(screen.getByText('BMC-000105')).toBeInTheDocument();

    // Pinned top header has single Close button & patient name
    expect(container.querySelector('.phm-header-top')).toBeInTheDocument();
    expect(screen.getAllByTestId('phm-close-btn')).toHaveLength(1);
    expect(screen.getAllByTestId('phm-print-btn')).toHaveLength(1);
    expect(screen.getAllByTestId('phm-start-consultation-btn')).toHaveLength(1);

    // Structured demographics grid shows all required patient metadata
    const demoGrid = screen.getByTestId('phm-demographics-grid');
    expect(demoGrid).toHaveTextContent('MALE');
    expect(demoGrid).toHaveTextContent('38 yrs');
    expect(demoGrid).toHaveTextContent('0911223344');
    expect(demoGrid).toHaveTextContent('Addis Ababa, Bole Sub-City');

    // All 6 OPD history navigation tabs render inside .phm-nav-tabs with readable labels
    const navTabs = container.querySelector('.phm-nav-tabs');
    expect(navTabs).toBeInTheDocument();
    for (const label of [
      'Overview & Timeline',
      'Consultations & Vitals',
      'Lab, US, CT & MRI',
      'Prescriptions & Meds',
      'Admissions & Beds',
      'Appointments',
    ]) {
      expect(screen.getByRole('tab', { name: label })).toBeInTheDocument();
    }

    // Search field is accessible and clears cleanly
    const searchInput = screen.getByTestId('phm-search-input');
    fireEvent.change(searchInput, { target: { value: 'CBC' } });
    expect(searchInput.value).toBe('CBC');
    fireEvent.click(screen.getByRole('button', { name: /Clear history search/i }));
    expect(searchInput.value).toBe('');
  });

  it('uses responsive CSS class for GlassDateFilterBar multiple intervals without fixed overflow widths', () => {
    const onChange = vi.fn();
    const { container } = render(
      <GlassDateFilterBar
        value={{
          preset: 'MULTIPLE_RANGES',
          singleDate: '',
          startDate: '',
          endDate: '',
          dateRanges: [{ startDate: '2026-12-01', endDate: '2026-12-10' }],
        }}
        onChange={onChange}
      />
    );
    expect(container.querySelector('.glass-date-range-row')).toBeInTheDocument();
  });

  it('verifies mobile CSS breakpoints (320px–768px), full-screen mobile modal sizing, and no conflicting phm overrides', () => {
    const stylesDir = path.resolve(__dirname, '../styles');
    const phmCss = fs.readFileSync(path.join(stylesDir, 'patient-history-modal.css'), 'utf8');
    const glassCss = fs.readFileSync(path.join(stylesDir, 'glass.css'), 'utf8');

    // Single source of truth for .phm-backdrop / .phm-dialog in patient-history-modal.css
    expect(glassCss).not.toMatch(/\.phm-backdrop\s*\{/);
    expect(phmCss).toContain('width: 100vw');
    expect(phmCss).toContain('height: 100dvh');
    expect(phmCss).toContain('@media (max-width: 768px)');
    expect(phmCss).toContain('@media (max-width: 359px)');
    expect(phmCss).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
    expect(phmCss).toContain('grid-template-columns: minmax(0, 1fr)');

    // System-wide hardening in glass.css
    expect(glassCss).toContain('.glass-date-range-row');
    expect(glassCss).toContain('@media (max-width: 359px)');
    expect(glassCss).toContain('.patient-detail-tabs');
  });
});
