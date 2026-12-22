import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import LabCatalogPage from '../pages/admin/LabCatalogPage';
import { labService } from '../services/lab.service';
import { inferInterpretationMode } from '../utils/labInterpretationDefaults';

vi.mock('../services/lab.service', () => ({
  labService: {
    getCatalog: vi.fn(),
    createTestType: vi.fn(),
    updateTestType: vi.fn(),
    deleteTestType: vi.fn(),
    createCategory: vi.fn(),
    updateCategory: vi.fn(),
    deleteCategory: vi.fn(),
  },
}));

describe('LabCatalogPage Reference Ranges & Clinical Interpretation Templates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    labService.getCatalog.mockResolvedValue({
      categories: [
        { _id: 'cat-cbc', code: 'CBC', nameEn: 'CBC (Complete Blood Count)', departmentType: 'LABORATORY', isActive: true },
        { _id: 'cat-chem', code: 'CHEM', nameEn: 'Clinical Chemistry', departmentType: 'LABORATORY', isActive: true },
      ],
      tests: [
        {
          _id: 't-cbc',
          code: 'CBC-01',
          categoryId: { _id: 'cat-cbc', code: 'CBC', nameEn: 'CBC (Complete Blood Count)', departmentType: 'LABORATORY' },
          nameEn: 'Complete Blood Count',
          sampleType: 'BLOOD',
          price: 300,
          isActive: true,
          interpretationMode: 'WHOLE_TEST',
          parameterTemplates: [
            { key: 'hgb', labelEn: 'Hemoglobin', unit: 'g/dL', minNormal: 12, maxNormal: 16, referenceRangeText: '12 - 16', inputType: 'NUMBER', sexRanges: [] },
          ],
        },
      ],
    });
  });

  it('infers WHOLE_TEST vs PER_PARAMETER modes consistently', () => {
    expect(inferInterpretationMode({ category: { nameEn: 'CBC' } })).toBe('WHOLE_TEST');
    expect(inferInterpretationMode({ category: { nameEn: 'Bacteriology' } })).toBe('WHOLE_TEST');
    expect(inferInterpretationMode({ category: { nameEn: 'Urine Analysis' } })).toBe('WHOLE_TEST');
    expect(inferInterpretationMode({ category: { nameEn: 'Microscopy' } })).toBe('WHOLE_TEST');
    expect(inferInterpretationMode({ category: { nameEn: 'Parasitology' } })).toBe('WHOLE_TEST');
    expect(inferInterpretationMode({ category: { nameEn: 'Clinical Chemistry' } })).toBe('PER_PARAMETER');
    expect(inferInterpretationMode({ category: { nameEn: 'Radiology' } })).toBe('PER_PARAMETER');
  });

  it('hides Admin-only controls for LABORATORY role and displays editable range + interpretation preview', async () => {
    render(
      <MemoryRouter>
        <LabCatalogPage roleMode="LABORATORY" />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Complete Blood Count')).toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: /Add Category/i })).not.toBeInTheDocument();
    expect(screen.queryByTitle('Delete Unused Test')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Edit/i }));

    await waitFor(() => {
      expect(screen.getByText(/Reference Range Configuration/i)).toBeInTheDocument();
      expect(screen.getByTestId('catalog-report-preview')).toBeInTheDocument();
      expect(screen.getByText(/Final Report Format Preview \(Whole-Test Mode\)/i)).toBeInTheDocument();
    });

    const priceInput = screen.getByLabelText(/Price \(ETB — Managed by Admin\)/i);
    expect(priceInput).toBeDisabled();
    expect(priceInput).toHaveAttribute('readonly');
  });
});
