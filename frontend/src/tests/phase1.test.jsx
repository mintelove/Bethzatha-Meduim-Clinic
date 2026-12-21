import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import {
  GlassCard,
  GlassPanel,
  GlassModal,
  GlassSidebar,
  GlassNavbar,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassDropdown,
  GlassNotification,
} from '../components/glass';
import MedicalImageSlider from '../components/common/MedicalImageSlider';
import LoginPage from '../pages/auth/LoginPage';
import AdminDashboardShell from '../pages/dashboards/AdminDashboardShell';
import ReceptionDashboardShell from '../pages/dashboards/ReceptionDashboardShell';
import OpdDashboardShell from '../pages/dashboards/OpdDashboardShell';
import LabDashboardShell from '../pages/dashboards/LabDashboardShell';

const mockAuthState = {
  user: { username: 'Admin', displayName: 'System Administrator', role: 'SYSTEM_ADMIN' },
  isAuthenticated: true,
  mustChangePassword: false,
  initializing: false,
  login: vi.fn(),
  logout: vi.fn(),
  changePassword: vi.fn(),
};

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuthState,
  ROLE_HOME_PATHS: {
    SYSTEM_ADMIN: '/admin',
    OPD_DOCTOR: '/opd',
    LABORATORY: '/lab',
    RECEPTIONIST: '/reception',
  },
}));

describe('Phase 1 Glassmorphism UI, Slider, Localization & Dashboard Shells', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.setAttribute('data-theme', 'dark');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders all 11 reusable Glassmorphism components', () => {
    render(
      <MemoryRouter>
        <GlassPanel>
          <GlassCard interactive>Card Content</GlassCard>
          <GlassInput label="Patient Name" placeholder="Enter name" />
          <GlassSelect
            label="Department"
            options={[{ value: 'opd', label: 'OPD' }]}
          />
          <GlassButton>Submit</GlassButton>
          <GlassTable
            columns={[{ key: 'name', header: 'Name' }]}
            rows={[{ id: '1', name: 'Test Row' }]}
          />
          <GlassDropdown
            trigger={<button type="button">Menu</button>}
            items={[{ key: 'a', label: 'Item A', onClick: () => {} }]}
          />
          <GlassNotification type="info" title="Notice" message="Glass ready" />
          <GlassModal isOpen title="Modal Title" onClose={() => {}}>
            Modal Body
          </GlassModal>
          <GlassSidebar clinicName="Betezata" departmentLabel="Admin" navItems={[]} />
          <GlassNavbar
            title="Navbar"
            user={{ username: 'Admin' }}
            roleLabel="Admin"
            theme="dark"
            language="en"
            onToggleTheme={() => {}}
            onChangeLanguage={() => {}}
            onOpenMobileMenu={() => {}}
            onLogout={() => {}}
            onToggleNotifications={() => {}}
          />
        </GlassPanel>
      </MemoryRouter>
    );

    expect(screen.getByText('Card Content')).toBeInTheDocument();
    expect(screen.getByText('Modal Title')).toBeInTheDocument();
    expect(screen.getByText('Test Row')).toBeInTheDocument();
    expect(screen.getByText('Glass ready')).toBeInTheDocument();
  });

  it('advances medical slider automatically every 5 seconds', () => {
    vi.useFakeTimers();
    render(<MedicalImageSlider intervalMs={5000} />);

    expect(screen.getByText('Automated Hematology & Chemistry')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(screen.getByText('Clinical Chemistry & Electrolyte Analyzers')).toBeInTheDocument();
  });

  it('renders LoginPage with password visibility toggle, validation, theme & EN/AM switching', () => {
    render(
      <MemoryRouter>
        <ThemeProvider>
          <LoginPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    // Validation messages on empty submit
    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));
    expect(screen.getByText('Please enter your username.')).toBeInTheDocument();
    expect(screen.getByText('Please enter your password.')).toBeInTheDocument();

    // Password visibility toggle
    const pwdInput = screen.getByLabelText('Password');
    expect(pwdInput).toHaveAttribute('type', 'password');
    fireEvent.click(screen.getByLabelText('Show password'));
    expect(pwdInput).toHaveAttribute('type', 'text');

    // Theme switching
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    fireEvent.click(screen.getByRole('button', { name: /Light/i }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    // Language switching to Amharic
    fireEvent.click(screen.getByRole('button', { name: /አማርኛ/i }));
    expect(screen.getByText('እንኳን ደህና መጡ')).toBeInTheDocument();
    expect(window.localStorage.getItem('bmc_language')).toBe('am');

    // Switch back to English
    fireEvent.click(screen.getByRole('button', { name: /English/i }));
    expect(screen.getByText('Welcome Back')).toBeInTheDocument();
  });

  it('renders all four department dashboard shells without fake statistics', () => {
    const shells = [
      { Component: AdminDashboardShell, heading: 'System Administration Workspace', role: 'SYSTEM_ADMIN' },
      { Component: ReceptionDashboardShell, heading: 'Reception & Cashier Shell', role: 'RECEPTIONIST' },
      { Component: OpdDashboardShell, heading: 'OPD Consultation Shell', role: 'OPD_DOCTOR' },
      { Component: LabDashboardShell, heading: 'Laboratory & Radiology Shell', role: 'LABORATORY' },
    ];

    for (const { Component, heading, role } of shells) {
      mockAuthState.user = { username: role, displayName: role, role };
      const { unmount } = render(
        <MemoryRouter>
          <ThemeProvider>
            <Component />
          </ThemeProvider>
        </MemoryRouter>
      );
      expect(screen.getByText(heading)).toBeInTheDocument();
      unmount();
    }
  });
});
