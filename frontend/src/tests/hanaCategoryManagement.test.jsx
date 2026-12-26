import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import CategoryManagementPanel from '../components/admin/CategoryManagementPanel';
import { storeService } from '../services/store.service';

vi.mock('../services/store.service', () => ({
  storeService: {
    createCategory: vi.fn(),
    updateCategory: vi.fn(),
    reassignCategory: vi.fn(),
    deleteCategory: vi.fn(),
  },
}));

const sampleCategories = [
  {
    _id: 'cat-abx',
    code: 'ABX',
    nameEn: 'Antibiotics',
    description: 'Broad and narrow-spectrum antibacterial therapies.',
    icon: 'capsule',
    color: '#168BFF',
    isActive: true,
    medicineCount: 22,
    activeMedicineCount: 22,
    totalStock: 410,
    lowStockCount: 2,
  },
  {
    _id: 'cat-analg',
    code: 'ANALG',
    nameEn: 'Analgesics & Antipyretics',
    description: 'Pain relief and fever reduction.',
    icon: 'pill',
    color: '#FF6A00',
    isActive: true,
    medicineCount: 12,
    activeMedicineCount: 12,
    totalStock: 240,
    lowStockCount: 0,
  },
  {
    _id: 'cat-empty',
    code: 'H_TOYS',
    nameEn: 'Toys',
    description: '',
    icon: 'heart',
    color: '#16A36A',
    isActive: true,
    medicineCount: 0,
    activeMedicineCount: 0,
    totalStock: 0,
    lowStockCount: 0,
  },
  {
    _id: 'cat-arch',
    code: 'GI',
    nameEn: 'Gastrointestinal',
    description: 'Archived legacy clinic category.',
    icon: 'pill',
    color: '#168BFF',
    isActive: false,
    medicineCount: 3,
    activeMedicineCount: 0,
    totalStock: 0,
    lowStockCount: 0,
  },
];

describe('Hana Drug Shop Category Management UI in Bethzatha', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders KPI cards, active Hana category cards with colors/pills, search, filter, sort & View Drugs action', () => {
    const onViewCategoryDrugs = vi.fn();
    render(
      <MemoryRouter>
        <CategoryManagementPanel
          categories={sampleCategories}
          onRefresh={vi.fn()}
          onViewCategoryDrugs={onViewCategoryDrugs}
          onFeedback={vi.fn()}
        />
      </MemoryRouter>
    );

    // KPIs exclude archived legacy category
    expect(screen.getByText('Total Categories')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('34')).toBeInTheDocument(); // 22 + 12 + 0
    expect(screen.getByText('2 low')).toBeInTheDocument();

    // Archived hidden by default
    expect(screen.queryByText('Gastrointestinal')).not.toBeInTheDocument();

    // Search narrows cards
    fireEvent.change(screen.getByLabelText(/Search pharmacy categories/i), {
      target: { value: 'Antibiotics' },
    });
    expect(screen.getByText('Antibiotics')).toBeInTheDocument();
    expect(screen.queryByText('Toys')).not.toBeInTheDocument();

    // Clear search and test View Drugs
    fireEvent.click(screen.getByRole('button', { name: /Clear search/i }));
    const viewBtns = screen.getAllByRole('button', { name: /View Drugs/i });
    fireEvent.click(viewBtns[1]); // Antibiotics (alphabetically 2nd)
    expect(onViewCategoryDrugs).toHaveBeenCalledWith('Antibiotics');

    // Filter to Empty Categories
    fireEvent.change(screen.getByLabelText(/Filter categories/i), {
      target: { value: 'empty' },
    });
    expect(screen.getByText('Toys')).toBeInTheDocument();
    expect(screen.queryByText('Antibiotics')).not.toBeInTheDocument();

    // Filter to Archived Categories
    fireEvent.change(screen.getByLabelText(/Filter categories/i), {
      target: { value: 'archived' },
    });
    expect(screen.getByText('Gastrointestinal')).toBeInTheDocument();
  });

  it('supports adding a category with icon & color swatch pickers', async () => {
    storeService.createCategory.mockResolvedValue({ _id: 'cat-new', nameEn: 'Dermatology' });
    const onRefresh = vi.fn().mockResolvedValue();
    const onFeedback = vi.fn();

    render(
      <MemoryRouter>
        <CategoryManagementPanel
          categories={sampleCategories}
          onRefresh={onRefresh}
          onViewCategoryDrugs={vi.fn()}
          onFeedback={onFeedback}
        />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /Add Category/i }));
    fireEvent.change(screen.getByPlaceholderText(/e\.g\., Antibiotics/i), {
      target: { value: 'Dermatology' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Short description/i), {
      target: { value: 'Skin care medicines.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Antibiotics \/ Capsules/i }));
    fireEvent.click(screen.getByRole('button', { name: /Vibrant Orange/i }));
    fireEvent.click(screen.getByRole('button', { name: /Create Category/i }));

    await waitFor(() => {
      expect(storeService.createCategory).toHaveBeenCalledWith(
        expect.objectContaining({
          nameEn: 'Dermatology',
          description: 'Skin care medicines.',
          icon: 'capsule',
          color: '#FF6A00',
        })
      );
      expect(onRefresh).toHaveBeenCalled();
    });
  });

  it('supports editing a category and safe deletion (safety-block reassignment vs empty delete)', async () => {
    storeService.updateCategory.mockResolvedValue({ _id: 'cat-abx' });
    storeService.reassignCategory.mockResolvedValue({ movedCount: 22 });
    storeService.deleteCategory.mockResolvedValue({ message: 'Deleted' });
    const onRefresh = vi.fn().mockResolvedValue();

    render(
      <MemoryRouter>
        <CategoryManagementPanel
          categories={sampleCategories}
          onRefresh={onRefresh}
          onViewCategoryDrugs={vi.fn()}
          onFeedback={vi.fn()}
        />
      </MemoryRouter>
    );

    // Edit category
    fireEvent.click(screen.getByRole('button', { name: 'Edit Antibiotics' }));
    fireEvent.change(screen.getByDisplayValue('Antibiotics'), {
      target: { value: 'Antibiotics Plus' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Medical Green/i }));
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(storeService.updateCategory).toHaveBeenCalledWith(
        'cat-abx',
        expect.objectContaining({
          nameEn: 'Antibiotics Plus',
          color: '#16A36A',
        })
      );
    });

    // Safe delete on empty category (no safety block)
    fireEvent.click(screen.getByRole('button', { name: 'Delete Toys' }));
    expect(screen.getByText(/0 assigned drugs/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Delete Category$/i }));

    await waitFor(() => {
      expect(storeService.deleteCategory).toHaveBeenCalledWith('cat-empty');
      expect(storeService.reassignCategory).not.toHaveBeenCalled();
    });

    // Safe delete on non-empty category triggers Safety Block + Reassign & Delete
    fireEvent.click(screen.getByRole('button', { name: 'Delete Antibiotics' }));
    expect(screen.getByText(/Safety Block:/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Reassign & Delete Category/i }));

    await waitFor(() => {
      expect(storeService.reassignCategory).toHaveBeenCalledWith(
        'cat-abx',
        expect.objectContaining({ targetCategoryId: 'cat-analg' })
      );
      expect(storeService.deleteCategory).toHaveBeenCalledWith('cat-abx');
    });
  });
});
