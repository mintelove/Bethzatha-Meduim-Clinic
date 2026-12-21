import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import LabTestSelector from '../components/opd/LabTestSelector';
import LabCatalogPage from '../pages/admin/LabCatalogPage';
import { labService } from '../services/lab.service';

vi.mock('../services/lab.service', () => ({
  labService: {
    getCatalog: vi.fn(),
    createCategory: vi.fn(),
    updateCategory: vi.fn(),
    deleteCategory: vi.fn(),
    createTestType: vi.fn(),
    updateTestType: vi.fn(),
    deleteTestType: vi.fn(),
  },
}));

const SAMPLE_CATALOG = {
  categories: [
    { _id: 'cat-cbc', code: 'CBC', nameEn: 'CBC (Complete Blood Count)', departmentType: 'LABORATORY', sortOrder: 1, accentColor: 'rose', isActive: true },
    { _id: 'cat-bact', code: 'BACT', nameEn: 'Bacteriology', departmentType: 'LABORATORY', sortOrder: 4, accentColor: 'emerald', isActive: true },
    { _id: 'cat-urine', code: 'URINE', nameEn: 'Urine Analysis', departmentType: 'LABORATORY', sortOrder: 5, accentColor: 'teal', isActive: true },
    { _id: 'cat-para', code: 'STOOL_EXAM', nameEn: 'Parasitology', departmentType: 'LABORATORY', sortOrder: 7, accentColor: 'blue', isActive: true },
    { _id: 'cat-horm', code: 'HORM', nameEn: 'Hormones', departmentType: 'LABORATORY', sortOrder: 8, accentColor: 'violet', isActive: true },
  ],
  tests: [
    {
      _id: 't-cbc-pkg',
      code: 'CBC',
      categoryId: { _id: 'cat-cbc', nameEn: 'CBC (Complete Blood Count)' },
      nameEn: 'CBC (Complete Blood Count)',
      sampleType: 'BLOOD',
      price: 300,
      isPackage: true,
      individuallySelectable: true,
      includedComponents: ['Total WBC', 'Differential Count (L, E, M, B)', 'Hemoglobin', 'Hematocrit', 'ESR', 'Platelet Count'],
      resolvedIncludedComponents: ['Total WBC', 'Differential Count (L, E, M, B)', 'Hemoglobin', 'Hematocrit', 'ESR', 'Platelet Count'],
      isActive: true,
      parameterTemplates: [],
    },
    {
      _id: 't-cbc-wbc',
      code: 'CBE-WBC',
      categoryId: { _id: 'cat-cbc', nameEn: 'CBC (Complete Blood Count)' },
      nameEn: 'Total WBC',
      sampleType: 'BLOOD',
      price: 0,
      isPackage: false,
      individuallySelectable: false,
      parentPackageId: { _id: 't-cbc-pkg', code: 'CBC', nameEn: 'CBC (Complete Blood Count)' },
      isActive: true,
      parameterTemplates: [],
    },
    {
      _id: 't-morph',
      code: 'CBE-MORPH',
      categoryId: { _id: 'cat-cbc', nameEn: 'CBC (Complete Blood Count)' },
      nameEn: 'Peripheral Morphology',
      sampleType: 'BLOOD',
      price: 300,
      isPackage: false,
      individuallySelectable: true,
      isActive: true,
      parameterTemplates: [],
    },
    {
      _id: 't-bf',
      code: 'CBE-BF',
      categoryId: { _id: 'cat-cbc', nameEn: 'CBC (Complete Blood Count)' },
      nameEn: 'Blood Parasite (BF)',
      sampleType: 'BLOOD',
      price: 500,
      isPackage: false,
      individuallySelectable: true,
      isActive: true,
      parameterTemplates: [],
    },
    {
      _id: 't-bact-pkg',
      code: 'BACT-PKG',
      categoryId: { _id: 'cat-bact', nameEn: 'Bacteriology' },
      nameEn: 'Bacteriology (Complete Package)',
      sampleType: 'SWAB',
      price: 300,
      isPackage: true,
      individuallySelectable: true,
      includedComponents: ['KOH', 'Gram Stain', 'Wet Mount', 'AFB 1', 'AFB 2', 'AFB 3'],
      resolvedIncludedComponents: ['KOH', 'Gram Stain', 'Wet Mount', 'AFB 1', 'AFB 2', 'AFB 3'],
      isActive: true,
      parameterTemplates: [],
    },
    {
      _id: 't-urine-pkg',
      code: 'URINE-PKG',
      categoryId: { _id: 'cat-urine', nameEn: 'Urine Analysis' },
      nameEn: 'Urine Analysis (Complete Package)',
      sampleType: 'URINE',
      price: 300,
      isPackage: true,
      individuallySelectable: true,
      includedComponents: ['Color', 'PH', 'Leukocytes', 'Specific Gravity (SG)', 'Protein', 'Glucose', 'Ketone', 'Bilirubin', 'Nitrate', 'Blood'],
      resolvedIncludedComponents: ['Color', 'PH', 'Leukocytes', 'Specific Gravity (SG)', 'Protein', 'Glucose', 'Ketone', 'Bilirubin', 'Nitrate', 'Blood'],
      isActive: true,
      parameterTemplates: [],
    },
    {
      _id: 't-para-pkg',
      code: 'PARA-PKG',
      categoryId: { _id: 'cat-para', nameEn: 'Parasitology' },
      nameEn: 'Parasitology (Complete Package)',
      sampleType: 'STOOL',
      price: 300,
      isPackage: true,
      individuallySelectable: true,
      includedComponents: ['Stool Consistency', 'O/P', 'Others'],
      resolvedIncludedComponents: ['Stool Consistency', 'O/P', 'Others'],
      isActive: true,
      parameterTemplates: [],
    },
    {
      _id: 't-tsh',
      code: 'TSH',
      categoryId: { _id: 'cat-horm', nameEn: 'Hormones' },
      nameEn: 'TSH',
      sampleType: 'BLOOD',
      price: null,
      isPackage: false,
      individuallySelectable: true,
      isActive: true,
      parameterTemplates: [],
    },
  ],
};

describe('OPD Collapsible Investigation Selector & Admin Package Control Panel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('starts categories collapsed, expands multiple categories, locks package components, and computes 1,700 ETB total', () => {
    const onChangeSelectedIds = vi.fn();
    const { rerender } = render(
      <ThemeProvider>
        <LabTestSelector
          catalog={SAMPLE_CATALOG}
          selectedTestIds={[]}
          onChangeSelectedIds={onChangeSelectedIds}
          priority="ROUTINE"
          onPriorityChange={vi.fn()}
          clinicalNotes=""
          onClinicalNotesChange={vi.fn()}
          onSubmit={vi.fn()}
          submitting={false}
        />
      </ThemeProvider>
    );

    // Horizontal category cards start collapsed (aria-expanded=false)
    const cbcCard = screen.getByTestId('inv-category-card-CBC');
    const urineCard = screen.getByTestId('inv-category-card-URINE');
    expect(cbcCard).toHaveAttribute('aria-expanded', 'false');
    expect(urineCard).toHaveAttribute('aria-expanded', 'false');

    // Click horizontal category cards to expand CBC and Urine Analysis simultaneously
    fireEvent.click(cbcCard);
    fireEvent.click(urineCard);
    expect(cbcCard).toHaveAttribute('aria-expanded', 'true');
    expect(urineCard).toHaveAttribute('aria-expanded', 'true');

    // Package components render read-only without individual checkboxes
    expect(screen.queryByRole('checkbox', { name: /Total WBC/i })).not.toBeInTheDocument();
    expect(screen.getByText('Total WBC')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Peripheral Morphology/i })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Blood Parasite \(BF\)/i })).toBeInTheDocument();

    // Selecting CBC package passes ONLY CBC package ID (not Peripheral Morphology or BF)
    fireEvent.click(screen.getByRole('checkbox', { name: /Select CBC \(Complete Blood Count\)/i }));
    expect(onChangeSelectedIds).toHaveBeenCalledWith(['t-cbc-pkg']);

    // Re-render with 5 selected items -> 1,700 ETB and collapse CBC again
    rerender(
      <ThemeProvider>
        <LabTestSelector
          catalog={SAMPLE_CATALOG}
          selectedTestIds={['t-cbc-pkg', 't-urine-pkg', 't-bact-pkg', 't-morph', 't-bf']}
          onChangeSelectedIds={onChangeSelectedIds}
          priority="ROUTINE"
          onPriorityChange={vi.fn()}
          clinicalNotes=""
          onClinicalNotesChange={vi.fn()}
          onSubmit={vi.fn()}
          submitting={false}
        />
      </ThemeProvider>
    );

    fireEvent.click(cbcCard);
    expect(cbcCard).toHaveAttribute('aria-expanded', 'false');

    // Selected count & summary stay visible on horizontal card & sticky panel even while category is collapsed
    expect(screen.getByText(/1,100 ETB/i)).toBeInTheDocument();
    expect(screen.getByText(/Selected Investigations \(5\)/i)).toBeInTheDocument();
    expect(screen.getByTestId('inv-estimated-total')).toHaveTextContent('1,700 ETB');

    fireEvent.click(screen.getByLabelText('Remove Blood Parasite (BF)'));
    expect(onChangeSelectedIds).toHaveBeenCalledWith(['t-cbc-pkg', 't-urine-pkg', 't-bact-pkg', 't-morph']);
  });

  it('LabCatalogPage supports package type filtering and creating/configuring a Complete Package', async () => {
    labService.getCatalog.mockResolvedValue(SAMPLE_CATALOG);
    labService.createTestType.mockResolvedValue({ ...SAMPLE_CATALOG.tests[0], _id: 't-new-pkg' });

    render(
      <MemoryRouter>
        <ThemeProvider>
          <LabCatalogPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Laboratory & Radiology Catalog')).toBeInTheDocument();
    });

    expect(screen.getAllByText('PACKAGE').length).toBeGreaterThanOrEqual(4);
    expect(screen.getByText(/IN CBC/i)).toBeInTheDocument();

    // Filter to Packages Only
    fireEvent.change(screen.getByLabelText('Selection Mode'), { target: { value: 'PACKAGE' } });
    expect(screen.getByText('Urine Analysis (Complete Package)')).toBeInTheDocument();
    expect(screen.queryByText('Peripheral Morphology')).not.toBeInTheDocument();

    // Open Add Test modal and configure a new Complete Package
    fireEvent.click(screen.getByRole('button', { name: /Add Test/i }));
    fireEvent.change(screen.getByLabelText('Code *'), { target: { value: 'LIPID-PKG' } });
    fireEvent.change(screen.getByLabelText('Test / Package Name (English) *'), {
      target: { value: 'Lipid Profile Package' },
    });
    fireEvent.change(screen.getByLabelText('Investigation Type & Pricing Behavior'), {
      target: { value: 'PACKAGE' },
    });
    fireEvent.change(screen.getByLabelText(/Package Price/i), { target: { value: '600' } });
    fireEvent.change(screen.getByPlaceholderText(/Add included component label/i), {
      target: { value: 'Triglycerides' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add Component/i }));
    fireEvent.click(screen.getByRole('button', { name: /Create Test/i }));

    await waitFor(() => {
      expect(labService.createTestType).toHaveBeenCalledWith(
        expect.objectContaining({
          code: 'LIPID-PKG',
          nameEn: 'Lipid Profile Package',
          isPackage: true,
          individuallySelectable: true,
          price: 600,
          includedComponents: ['Triglycerides'],
        })
      );
    });
  });
});
