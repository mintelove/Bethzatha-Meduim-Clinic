import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import { AboutStudioFooterLink } from '../components/common/AboutStudioFooterLink';
import LoginPage from '../pages/auth/LoginPage';
import ForceChangePasswordPage from '../pages/auth/ForceChangePasswordPage';

const mockAuthState = {
  user: null,
  isAuthenticated: false,
  mustChangePassword: false,
  login: vi.fn(),
  changePassword: vi.fn(),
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

vi.mock('../services/auth.service', () => ({
  authService: {
    getHealth: vi.fn().mockResolvedValue({ database: { connected: true } }),
  },
}));

describe('AboutStudioFooterLink & Bethzatha auth pages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.user = null;
    mockAuthState.isAuthenticated = false;
    window.localStorage.clear();
  });

  it('renders reusable glowing MaM App Studio link pointing to /about with accessible label and official logo', () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AboutStudioFooterLink />
      </MemoryRouter>
    );

    const link = screen.getByTestId('about-mam-studio-link');
    expect(link).toHaveAttribute('href', '/about');
    expect(link).toHaveAttribute('aria-label', expect.stringMatching(/About MaM App Studio/i));
    expect(link).toHaveTextContent('About MaM App Studio');

    const img = link.querySelector('img');
    expect(img).not.toBeNull();
    expect(img).toHaveAttribute('src', '/assets/logo/mam-app-studio-logo.jpg');
  });

  it('displays the glowing About MaM App Studio link on LoginPage, preserves clinic copyright, and navigates to /about', () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <ThemeProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/about" element={<div>About MaM Route</div>} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(screen.getByText(/Bethzatha Medium Clinic/i, { selector: '.lp-copyright' })).toBeInTheDocument();
    const link = screen.getByTestId('about-mam-studio-link');
    expect(link).toHaveAttribute('href', '/about');
    expect(link.querySelector('img')).toHaveAttribute('src', '/assets/logo/mam-app-studio-logo.jpg');

    fireEvent.click(link);
    expect(screen.getByText('About MaM Route')).toBeInTheDocument();
  });

  it('displays the same reusable About MaM App Studio link on ForceChangePasswordPage', () => {
    mockAuthState.user = {
      _id: 'u1',
      username: 'staff1',
      role: 'RECEPTIONIST',
    };
    mockAuthState.isAuthenticated = true;

    render(
      <MemoryRouter initialEntries={['/change-password']}>
        <ThemeProvider>
          <Routes>
            <Route path="/change-password" element={<ForceChangePasswordPage />} />
            <Route path="/about" element={<div>About MaM Route</div>} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

    const link = screen.getByTestId('about-mam-studio-link');
    expect(link).toHaveAttribute('href', '/about');
    expect(link).toHaveTextContent('About MaM App Studio');
    expect(link.querySelector('img')).toHaveAttribute('src', '/assets/logo/mam-app-studio-logo.jpg');
  });
});
