import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import AboutUsPage from '../pages/common/AboutUsPage';

const mockAuthState = {
  user: null,
  isAuthenticated: false,
  logout: vi.fn(),
};

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuthState,
  ROLE_HOME_PATHS: {
    SYSTEM_ADMIN: '/admin',
    OPD_DOCTOR: '/opd',
    RECEPTIONIST: '/reception',
    LABORATORY: '/lab',
    DEVELOPER: '/developer',
  },
}));

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, unreadCount: 0, notifications: [] }),
}));

describe('AboutUsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.user = null;
    mockAuthState.isAuthenticated = false;
    window.localStorage.clear();
  });

  it('renders complete clinic profile, mission, vision, all 6 core values, motto, logos & public navigation when signed out', () => {
    render(
      <MemoryRouter initialEntries={['/about']}>
        <ThemeProvider>
          <Routes>
            <Route path="/about" element={<AboutUsPage />} />
            <Route path="/login" element={<div>Login Route</div>} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(screen.getByText(/About Bethzatha Medium Clinic/i)).toBeInTheDocument();
    expect(
      screen.getByText(/delivering compassionate, reliable, and high-quality healthcare services to individuals and families/i)
    ).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Our Mission' })).toBeInTheDocument();
    expect(
      screen.getByText(/accessible, compassionate, and high-quality medical services through professional healthcare practices/i)
    ).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Our Vision' })).toBeInTheDocument();
    expect(
      screen.getByText(/trusted and leading healthcare provider recognized for excellence in medical services/i)
    ).toBeInTheDocument();

    for (const valueTitle of [
      'Patient-centered care',
      'Professionalism and integrity',
      'Compassion and respect',
      'Quality and safety',
      'Confidentiality',
      'Continuous improvement',
    ]) {
      expect(screen.getByRole('heading', { name: valueTitle })).toBeInTheDocument();
    }

    expect(screen.getAllByText(/Your Health, Our Priority\./i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('img', { name: /MaM App Studio/i })).toHaveAttribute(
      'src',
      '/assets/logo/mam-app-studio-logo.jpg'
    );
    expect(screen.getAllByRole('img', { name: /^Bethzatha Medium Clinic$/i }).length).toBe(2);

    // Theme toggle works on public route
    fireEvent.click(screen.getByRole('button', { name: /Light/i }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    // Back to Sign In button navigates to /login
    fireEvent.click(screen.getByRole('button', { name: /Back to Sign In/i }));
    expect(screen.getByText('Login Route')).toBeInTheDocument();
  });

  it('renders inside DashboardLayout with Back to Dashboard navigation when authenticated', () => {
    mockAuthState.user = {
      _id: 'admin-1',
      username: 'Admin',
      displayName: 'Clinic Admin',
      role: 'SYSTEM_ADMIN',
    };
    mockAuthState.isAuthenticated = true;

    render(
      <MemoryRouter initialEntries={['/about']}>
        <ThemeProvider>
          <Routes>
            <Route path="/about" element={<AboutUsPage />} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId('about-us-page')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Back to Dashboard/i })).toHaveAttribute('href', '/admin');
    expect(screen.getByRole('link', { name: /About Us/i })).toHaveAttribute('href', '/about');
    expect(screen.queryByRole('button', { name: /Back to Sign In/i })).not.toBeInTheDocument();
  });
});
