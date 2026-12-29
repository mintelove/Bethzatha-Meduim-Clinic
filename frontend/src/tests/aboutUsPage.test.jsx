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

describe('AboutUsPage (MaM App Studio Company Profile)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState.user = null;
    mockAuthState.isAuthenticated = false;
    window.localStorage.clear();
  });

  it('renders complete MaM App Studio profile, founder, mission, vision, all 6 core values, contact info, and MaM logo without Bethzatha clinic logo when signed out', () => {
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

    expect(screen.getByTestId('about-us-page')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /MaM App Studio/i, level: 1 })).toBeInTheDocument();
    expect(screen.getByText(/About MaM App Studio/i)).toBeInTheDocument();
    expect(screen.getByText(/forward-thinking software development and digital innovation company/i)).toBeInTheDocument();

    // Founder & CEO
    expect(screen.getByRole('heading', { name: 'Mintesnot Milkias' })).toBeInTheDocument();
    expect(screen.getByText(/Founder & CEO — MaM App Studio/i)).toBeInTheDocument();

    // Motto
    expect(screen.getAllByText(/Your Vision\. Our Innovation\. Limitless Possibilities\./i).length).toBeGreaterThanOrEqual(2);

    // Mission & Vision
    expect(screen.getByRole('heading', { name: 'Our Mission' })).toBeInTheDocument();
    expect(screen.getByText(/empower businesses and individuals through accessible, innovative, and high-quality digital solutions/i)).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Our Vision' })).toBeInTheDocument();
    expect(screen.getByText(/become a trusted leader in digital innovation/i)).toBeInTheDocument();

    // All 6 core values
    for (const valueTitle of [
      'Innovation',
      'Excellence',
      'Integrity',
      'Creativity',
      'Customer Satisfaction',
      'Continuous Improvement',
    ]) {
      expect(screen.getByRole('heading', { name: valueTitle })).toBeInTheDocument();
    }

    // Contact links
    expect(screen.getByRole('link', { name: '0916733489' })).toHaveAttribute('href', 'tel:0916733489');
    expect(screen.getByRole('link', { name: 'mamappstudio00@gmail.com' })).toHaveAttribute('href', 'mailto:mamappstudio00@gmail.com');

    // Official MaM App Studio logo (and NO Bethzatha clinic logo)
    expect(screen.getByTestId('mam-official-logo')).toHaveAttribute('src', '/assets/logo/mam-app-studio-logo.jpg');
    expect(screen.queryByRole('img', { name: /Bethzatha/i })).not.toBeInTheDocument();

    // Back to Sign In button navigates to /login
    fireEvent.click(screen.getByRole('button', { name: /Back to Sign In/i }));
    expect(screen.getByText('Login Route')).toBeInTheDocument();
  });

  it('renders inside DashboardLayout with Back to Dashboard navigation and no Bethzatha logo inside the company profile when authenticated', () => {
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

    const profileRoot = screen.getByTestId('about-us-page');
    expect(profileRoot).toBeInTheDocument();
    expect(profileRoot.querySelector('img[alt*="Bethzatha" i]')).toBeNull();
    expect(screen.getByTestId('mam-official-logo')).toHaveAttribute('src', '/assets/logo/mam-app-studio-logo.jpg');
    expect(screen.getByRole('link', { name: /Back to Dashboard/i })).toHaveAttribute('href', '/admin');
    expect(screen.getByRole('link', { name: /About Us/i })).toHaveAttribute('href', '/about');
    expect(screen.queryByRole('button', { name: /Back to Sign In/i })).not.toBeInTheDocument();
  });
});
