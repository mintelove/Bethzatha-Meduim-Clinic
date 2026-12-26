import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import LabCatalogPage from '../pages/admin/LabCatalogPage';
import GlassTable from '../components/glass/GlassTable';
import { labService } from '../services/lab.service';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'adm-1', username: 'admin', displayName: 'Clinic Admin', role: 'SYSTEM_ADMIN' },
    logout: vi.fn(),
  }),
}));

vi.mock('../services/lab.service', () => ({
  labService: {
    getCatalog: vi.fn(),
    updateTestType: vi.fn(),
    createTestType: vi.fn(),
    deleteTestType: vi.fn(),
    createCategory: vi.fn(),
    updateCategory: vi.fn(),
    deleteCategory: vi.fn(),
  },
}));

const mockMatchMedia = (isMobile) => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query) => ({
      matches: isMobile && /max-width:\s*768px/.test(query),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
};

const SAMPLE_CATALOG = {
  categories: [
    { _id: 'cat-1', code: 'HEM', nameEn: 'Hematology', nameAm: 'ሄማቶሎጂ', departmentType: 'LABORATORY', isActive: true },
  ],
  tests: [
    {
      _id: 'tst-1',
      code: 'CBC',
      nameEn: 'Complete Blood Count (CBC)',
      nameAm: 'ሲቢሲ',
      categoryId: { _id: 'cat-1', nameEn: 'Hematology', departmentType: 'LABORATORY' },
      sampleType: 'BLOOD',
      price: 250,
      isActive: true,
      isPackage: true,
      individuallySelectable: true,
      includedComponents: ['WBC', 'RBC', 'Hemoglobin', 'Platelets'],
      parameterTemplates: [{ key: 'wbc', labelEn: 'WBC', unit: '10^9/L', minNormal: 4, maxNormal: 11 }],
    },
  ],
};

describe('Admin Mobile Responsive Suite — Lab Pricing & Catalog + Universal GlassTable Mobile Cards', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    vi.clearAllMocks();
    labService.getCatalog.mockResolvedValue(SAMPLE_CATALOG);
    labService.updateTestType.mockResolvedValue({ ...SAMPLE_CATALOG.tests[0], price: 320 });
  });

  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: originalMatchMedia,
    });
  });

  it('renders dedicated Lab Pricing & Catalog mobile cards at <=768px with immediate Edit/Price, Deactivate, and Delete actions and working price update', async () => {
    mockMatchMedia(true);

    render(
      <MemoryRouter>
        <ThemeProvider>
          <LabCatalogPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    const cardsContainer = await screen.findByTestId('lab-catalog-mobile-cards');
    expect(cardsContainer).toBeInTheDocument();

    const cbcCard = screen.getByTestId('lab-catalog-card-CBC');
    expect(cbcCard).toHaveTextContent('Complete Blood Count (CBC)');
    expect(cbcCard).toHaveTextContent('250 ETB');
    expect(cbcCard).toHaveTextContent('Hematology');

    // Immediate Edit / Price, Deactivate, and Delete buttons inside the card (no horizontal scroll)
    const editBtn = within(cbcCard).getByRole('button', { name: /Edit \/ Price/i });
    expect(editBtn).toBeInTheDocument();
    expect(within(cbcCard).getByRole('button', { name: /Deactivate/i })).toBeInTheDocument();
    expect(within(cbcCard).getByRole('button', { name: /Delete/i })).toBeInTheDocument();

    // Open Edit modal directly from mobile card, update price, and save
    fireEvent.click(editBtn);
    expect(await screen.findByText(/Edit Complete Blood Count \(CBC\)/i)).toBeInTheDocument();

    const priceInput = screen.getByLabelText(/Package Price \(ETB\)/i);
    fireEvent.change(priceInput, { target: { value: '320' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Test/i }));

    await waitFor(() => {
      expect(labService.updateTestType).toHaveBeenCalledWith(
        'tst-1',
        expect.objectContaining({ price: 320 })
      );
    });
  });

  it('preserves standard desktop table layout for Lab Pricing & Catalog at >768px', async () => {
    mockMatchMedia(false);

    const { container } = render(
      <MemoryRouter>
        <ThemeProvider>
          <LabCatalogPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Complete Blood Count (CBC)')).toBeInTheDocument();
    expect(container.querySelector('table.glass-table')).toBeInTheDocument();
    expect(screen.queryByTestId('lab-catalog-mobile-cards')).not.toBeInTheDocument();
  });

  it('automatically converts Admin GlassTable rows into accessible mobile cards with bottom action bars at <=768px and preserves desktop table at >768px', () => {
    const onEdit = vi.fn();
    const cols = [
      { key: 'username', header: 'Username' },
      { key: 'role', header: 'Role' },
      { key: 'isActive', header: 'Status', render: (r) => (r.isActive ? 'ACTIVE' : 'INACTIVE') },
      {
        key: 'actions',
        header: 'Actions',
        render: (r) => (
          <button type="button" onClick={() => onEdit(r._id)}>
            Edit User
          </button>
        ),
      },
    ];
    const rows = [{ _id: 'u-1', username: 'opd1', role: 'OPD_DOCTOR', isActive: true }];

    // Mobile <=768px -> renders responsive cards with immediately clickable actions
    mockMatchMedia(true);
    const { container, unmount } = render(<GlassTable columns={cols} rows={rows} rowKey="_id" />);
    expect(screen.getByTestId('glass-table-mobile-cards')).toBeInTheDocument();
    expect(container.querySelector('table.glass-table')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit User' }));
    expect(onEdit).toHaveBeenCalledWith('u-1');
    unmount();

    // Desktop >768px -> renders standard desktop table with zero duplicate nodes
    mockMatchMedia(false);
    const desktop = render(<GlassTable columns={cols} rows={rows} rowKey="_id" />);
    expect(desktop.container.querySelector('table.glass-table')).toBeInTheDocument();
    expect(screen.queryByTestId('glass-table-mobile-cards')).not.toBeInTheDocument();
  });
});
