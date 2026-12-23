import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from '../context/ThemeContext';
import { SocketProvider } from '../context/SocketContext';
import ReceptionQuickAccessPanel from '../components/admin/ReceptionQuickAccessPanel';

const mockNavigate = vi.fn();

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

describe('Admin Direct Reception Access Panel', () => {
  it('renders all key Reception, Cashier, Dispensing, POS, and Reports shortcuts and navigates directly', () => {
    mockNavigate.mockClear();
    render(
      <MemoryRouter>
        <ThemeProvider>
          <SocketProvider>
            <ReceptionQuickAccessPanel />
          </SocketProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(screen.getByText('Direct Reception & Cashier Access')).toBeInTheDocument();
    const expectedLabels = [
      'Reception Dashboard',
      'Patient Registration',
      'Returning Patients',
      'Patient Queue',
      'Appointments',
      'Cashier & Payments',
      'Prescription Dispensing',
      'Pharmacy POS / Walk-In',
      'Financial Reports',
    ];
    for (const label of expectedLabels) {
      expect(screen.getByRole('button', { name: new RegExp(label, 'i') })).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('button', { name: /Patient Registration/i }));
    expect(mockNavigate).toHaveBeenCalledWith('/reception/register');

    fireEvent.click(screen.getByRole('button', { name: /Cashier & Payments/i }));
    expect(mockNavigate).toHaveBeenCalledWith('/reception/cashier');

    fireEvent.click(screen.getByRole('button', { name: /Financial Reports/i }));
    expect(mockNavigate).toHaveBeenCalledWith('/admin/reports?tab=FINANCE');
  });
});
