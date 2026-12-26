import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import fs from 'node:fs';
import path from 'node:path';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import SuppliersPurchasesPage from '../pages/admin/SuppliersPurchasesPage';
import MedicineCatalogPage from '../pages/admin/MedicineCatalogPage';
import { storeService } from '../services/store.service';
import { clearExpiryAlertsCache } from '../services/admin.service';

vi.mock('../context/SocketContext', () => ({
  useSocket: () => ({ socket: null, unreadCount: 0, notifications: [] }),
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'adm-1', username: 'admin', displayName: 'Clinic Admin', role: 'SYSTEM_ADMIN' },
    logout: vi.fn(),
  }),
}));

vi.mock('../services/store.service', () => ({
  storeService: {
    listSuppliers: vi.fn(),
    listCategories: vi.fn(),
    listMedicines: vi.fn(),
    listPurchases: vi.fn(),
    listBatches: vi.fn(),
    listLedger: vi.fn(),
    addDirectBatch: vi.fn(),
    updateBatch: vi.fn(),
    adjustBatch: vi.fn(),
    createSupplier: vi.fn(),
    createPurchase: vi.fn(),
    reconcileLedger: vi.fn(),
  },
}));

vi.mock('../services/admin.service', () => ({
  clearExpiryAlertsCache: vi.fn(),
}));

const mockMobileMatchMedia = (isMobile) => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query) => ({
      matches: isMobile && /max-width:\s*(767|768)px/.test(query),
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

const INITIAL_BATCH = {
  _id: 'batch-101',
  batchNumber: 'AMX-2026-01',
  expiryDate: '2027-01-10T00:00:00.000Z',
  manufactureDate: '2025-01-10T00:00:00.000Z',
  initialQuantity: 40,
  remainingQuantity: 25,
  unitCost: 120,
  sellingPrice: 180,
  status: 'ACTIVE',
  isUnverified: false,
  isExpired: false,
  isNearExpiry: true,
  daysToExpiry: 15,
  medicineId: {
    _id: 'med-1',
    sku: 'MED-AMOX-500',
    medicineName: 'Amoxicillin 500mg',
    genericName: 'Amoxicillin',
    sellingPrice: 180,
  },
  supplierId: {
    _id: 'sup-1',
    name: 'Addis Pharma Supply',
    supplierCode: 'SUP-001',
  },
};

describe('Admin Batch Management — Edit Existing Batch Expiry Date & Mobile Responsive View', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    vi.clearAllMocks();
    storeService.listSuppliers.mockResolvedValue([
      { _id: 'sup-1', name: 'Addis Pharma Supply', supplierCode: 'SUP-001', isActive: true },
    ]);
    storeService.listMedicines.mockResolvedValue({ medicines: [INITIAL_BATCH.medicineId] });
    storeService.listPurchases.mockResolvedValue({ data: { purchases: [] } });
    storeService.listBatches.mockResolvedValue([INITIAL_BATCH]);
    storeService.listLedger.mockResolvedValue({ data: { transactions: [] } });
  });

  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: originalMatchMedia,
    });
  });

  it('renders mobile batch cards at <=768px with search, filter, immediate Edit Batch button, and saves updated expiry date without altering unchanged quantity', async () => {
    mockMobileMatchMedia(true);

    const updatedBatch = {
      ...INITIAL_BATCH,
      expiryDate: '2028-12-31T00:00:00.000Z',
      isNearExpiry: false,
      daysToExpiry: 735,
    };
    storeService.updateBatch.mockResolvedValue(updatedBatch);

    render(
      <MemoryRouter>
        <ThemeProvider>
          <SuppliersPurchasesPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    // Switch to BATCHES tab
    const batchesTab = await screen.findByRole('button', { name: 'BATCHES' });
    fireEvent.click(batchesTab);

    // Mobile cards render (no wide horizontal table)
    expect(await screen.findByTestId('glass-table-mobile-cards')).toBeInTheDocument();
    expect(screen.getByText('Amoxicillin 500mg')).toBeInTheDocument();
    expect(screen.getByText('AMX-2026-01')).toBeInTheDocument();

    // Search & filter work cleanly
    const searchInput = screen.getByPlaceholderText(/Medicine name, SKU, batch/i);
    fireEvent.change(searchInput, { target: { value: 'AMX-2026-01' } });
    expect(screen.getByText('AMX-2026-01')).toBeInTheDocument();

    // Click Edit Batch directly inside the mobile card
    fireEvent.click(screen.getByTestId('edit-batch-btn-AMX-2026-01'));
    expect(await screen.findByTestId('edit-batch-form')).toBeInTheDocument();

    // Change expiry date & add audit note, leave quantity/cost untouched
    const expiryInput = screen.getByTestId('edit-batch-expiry-input');
    expect(expiryInput.value).toBe('2027-01-10');
    fireEvent.change(expiryInput, { target: { value: '2028-12-31' } });
    fireEvent.change(screen.getByTestId('edit-batch-reason-input'), {
      target: { value: 'Updated carton expiry date' },
    });

    // Save changes -> updates existing batch by ID, preserves quantity, clears expiry alerts cache
    storeService.listBatches.mockResolvedValue([updatedBatch]);
    fireEvent.click(screen.getByTestId('edit-batch-save-btn'));

    await waitFor(() => {
      expect(storeService.updateBatch).toHaveBeenCalledWith(
        'batch-101',
        expect.objectContaining({
          batchNumber: 'AMX-2026-01',
          expiryDate: '2028-12-31',
          unitCost: 120,
          reason: 'Updated carton expiry date',
        })
      );
      // Unchanged remainingQuantity is NOT sent in payload
      const sentPayload = storeService.updateBatch.mock.calls[0][1];
      expect(sentPayload.remainingQuantity).toBeUndefined();
      expect(clearExpiryAlertsCache).toHaveBeenCalled();
    });

    expect(await screen.findByText(/Batch AMX-2026-01 updated/i)).toBeInTheDocument();
  });

  it('centers Batches & Stock History popup in document.body on mobile (no bottom-sheet anchoring) and supports Batches tab, Stock History tab, Add New Batch, and Edit Batch', async () => {
    mockMobileMatchMedia(true);
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 360 });

    storeService.listSuppliers.mockResolvedValue([
      { _id: 'sup-1', name: 'Addis Pharma Supply' },
    ]);
    storeService.listCategories.mockResolvedValue([
      { _id: 'cat-1', code: 'ABX', nameEn: 'Antibiotics', isActive: true, medicineCount: 1 },
    ]);
    storeService.listMedicines.mockResolvedValue({
      medicines: [
        {
          ...INITIAL_BATCH.medicineId,
          category: 'Antibiotics',
          strength: '500mg',
          dosageForm: 'CAPSULE',
          unit: 'CAP',
          purchasePrice: 120,
          sellingPrice: 180,
          availableQuantity: 25,
          totalQuantity: 25,
          stockStatus: 'IN_STOCK',
          isActive: true,
        },
      ],
    });
    storeService.listBatches.mockResolvedValue([INITIAL_BATCH]);
    storeService.listLedger.mockResolvedValue({
      data: {
        transactions: [
          {
            _id: 'tx-1',
            transactionNumber: 'STK-20261226-0001',
            transactionType: 'PURCHASE',
            quantityChange: 25,
            newQuantity: 25,
            occurredAt: new Date().toISOString(),
            batchId: { batchNumber: 'AMX-2026-01' },
            reason: 'Initial stock receipt',
          },
        ],
      },
    });

    const updatedBatch = {
      ...INITIAL_BATCH,
      expiryDate: '2029-06-15T00:00:00.000Z',
      isNearExpiry: false,
      daysToExpiry: 900,
    };
    storeService.updateBatch.mockResolvedValue(updatedBatch);

    // 1. Verify CSS guarantees centered modal positioning on mobile (no align-items: flex-end)
    const glassCss = fs.readFileSync(path.resolve(__dirname, '../styles/glass.css'), 'utf8');
    expect(glassCss).not.toMatch(/\.glass-sheet-backdrop\s*\{[^}]*align-items:\s*flex-end/i);
    expect(glassCss).toContain('.batch-history-toolbar');
    expect(glassCss).toContain('max-height: min(88vh, 88dvh)');

    render(
      <MemoryRouter>
        <ThemeProvider>
          <MedicineCatalogPage />
        </ThemeProvider>
      </MemoryRouter>
    );

    // Open Manage action modal -> Manage Batches -> Batches & Stock History centered modal
    const manageBtn = await screen.findByRole('button', { name: /^Manage$/i });
    fireEvent.click(manageBtn);
    fireEvent.click(await screen.findByRole('button', { name: /Manage Batches/i }));

    // Modal is portaled directly into document.body with centered backdrop
    const batchDialog = await screen.findByRole('dialog', { name: /Batches & Stock History/i });
    expect(batchDialog.parentElement).toBe(document.body);
    expect(batchDialog).toHaveClass('glass-sheet-backdrop');

    // Switch to Stock History tab and back to Batches tab
    fireEvent.click(screen.getByRole('tab', { name: /Stock History \(1\)/i }));
    expect(await screen.findByText('STK-20261226-0001')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Batches \(1\)/i }));

    // Open Add New Batch centered dialog (z-index layered above Batches & Stock History)
    fireEvent.click(screen.getByRole('button', { name: /Add New Batch/i }));
    const addDialog = await screen.findByRole('dialog', { name: /Receive Stock Batch/i });
    expect(addDialog.parentElement).toBe(document.body);
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));

    // Open Edit Batch centered dialog, update expiry date, and save
    fireEvent.click(screen.getByTestId('med-edit-batch-btn-AMX-2026-01'));
    expect(await screen.findByTestId('edit-batch-form')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('edit-batch-expiry-input'), { target: { value: '2029-06-15' } });
    fireEvent.click(screen.getByTestId('edit-batch-save-btn'));

    await waitFor(() => {
      expect(storeService.updateBatch).toHaveBeenCalledWith(
        'batch-101',
        expect.objectContaining({ expiryDate: '2029-06-15' })
      );
    });
  });
});
