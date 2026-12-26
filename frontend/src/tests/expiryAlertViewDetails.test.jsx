import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import AdminTopPriorityAlerts from '../components/admin/AdminTopPriorityAlerts';
import SuppliersPurchasesPage from '../pages/admin/SuppliersPurchasesPage';
import { storeService } from '../services/store.service';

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
    listMedicines: vi.fn(),
    listPurchases: vi.fn(),
    listBatches: vi.fn(),
    getBatchDetails: vi.fn(),
    listLedger: vi.fn(),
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

const BATCH_A = {
  _id: '507f1f77bcf86cd799439011',
  batchId: '507f1f77bcf86cd799439011',
  medicineId: {
    _id: '507f1f77bcf86cd799439001',
    sku: 'MED-AMOX-500',
    medicineName: 'Amoxicillin 500mg',
    genericName: 'Amoxicillin',
    category: 'Antibiotics',
    strength: '500mg',
    dosageForm: 'CAPSULE',
    unit: 'CAP',
    purchasePrice: 120,
    sellingPrice: 185,
  },
  medicineObjectId: '507f1f77bcf86cd799439001',
  medicineName: 'Amoxicillin 500mg',
  medicineSku: 'MED-AMOX-500',
  medicineCategory: 'Antibiotics',
  strength: '500mg',
  dosageForm: 'CAPSULE',
  unit: 'CAP',
  batchNumber: 'AMX-EXP-A1',
  expiryDate: '2026-12-31T00:00:00.000Z',
  expiryYmd: '2026-12-31',
  daysRemaining: 5,
  daysToExpiry: 5,
  expiryStatus: 'CRITICAL',
  isExpired: false,
  isNearExpiry: true,
  isUnverified: false,
  initialQuantity: 50,
  receivedQuantity: 50,
  remainingQuantity: 20,
  availableQuantity: 20,
  purchasePrice: 120,
  unitCost: 120,
  sellingPrice: 185,
  totalPurchaseValueAtRisk: 2400,
  branch: 'Main Clinic Store',
  status: 'ACTIVE',
  receivedAt: '2026-06-01T08:00:00.000Z',
  supplier: {
    _id: 'sup-a',
    supplierCode: 'SUP-A1',
    name: 'Addis Pharma Supply',
    contactPerson: 'Dawit Bekele',
    phone: '0911112233',
    address: 'Bole, Addis Ababa',
  },
  currency: 'ETB',
};

const BATCH_B = {
  _id: '507f1f77bcf86cd799439022',
  batchId: '507f1f77bcf86cd799439022',
  medicineId: {
    _id: '507f1f77bcf86cd799439002',
    sku: 'MED-MET-850',
    medicineName: 'Metformin 850mg',
    genericName: 'Metformin',
    category: 'Endocrine',
    strength: '850mg',
    dosageForm: 'TABLET',
    unit: 'TAB',
    purchasePrice: 45,
    sellingPrice: 90,
  },
  medicineObjectId: '507f1f77bcf86cd799439002',
  medicineName: 'Metformin 850mg',
  medicineSku: 'MED-MET-850',
  medicineCategory: 'Endocrine',
  strength: '850mg',
  dosageForm: 'TABLET',
  unit: 'TAB',
  batchNumber: 'MET-EXP-B2',
  expiryDate: '2027-01-17T00:00:00.000Z',
  expiryYmd: '2027-01-17',
  daysRemaining: 22,
  daysToExpiry: 22,
  expiryStatus: 'URGENT',
  isExpired: false,
  isNearExpiry: true,
  isUnverified: false,
  initialQuantity: 80,
  receivedQuantity: 80,
  remainingQuantity: 40,
  availableQuantity: 40,
  purchasePrice: 45,
  unitCost: 45,
  sellingPrice: 90,
  totalPurchaseValueAtRisk: 1800,
  branch: 'North Wing Pharmacy',
  status: 'ACTIVE',
  receivedAt: '2026-07-15T10:30:00.000Z',
  supplier: {
    _id: 'sup-b',
    supplierCode: 'SUP-B2',
    name: 'EthioMed Wholesale',
    contactPerson: 'Sara Tadesse',
    phone: '0922334455',
    address: 'Piassa, Addis Ababa',
  },
  currency: 'ETB',
};

const EXPIRY_DATA = {
  hasActiveAlerts: true,
  summary: {
    expiredBatchesCount: 0,
    criticalBatchesCount: 1,
    urgentBatchesCount: 1,
    expiringSoonBatchesCount: 0,
    totalAlertBatchesCount: 2,
    totalQuantityAtRisk: 60,
    totalPurchaseValueAtRisk: 4200,
    currency: 'ETB',
  },
  items: [
    {
      _id: BATCH_A._id,
      batchId: BATCH_A._id,
      medicineId: BATCH_A.medicineObjectId,
      medicineName: BATCH_A.medicineName,
      batchNumber: BATCH_A.batchNumber,
      expiryYmd: BATCH_A.expiryYmd,
      daysRemaining: BATCH_A.daysRemaining,
      availableQuantity: BATCH_A.availableQuantity,
      unit: BATCH_A.unit,
      branch: BATCH_A.branch,
      purchaseValueAtRisk: BATCH_A.totalPurchaseValueAtRisk,
      expiryStatus: BATCH_A.expiryStatus,
    },
    {
      _id: BATCH_B._id,
      batchId: BATCH_B._id,
      medicineId: BATCH_B.medicineObjectId,
      medicineName: BATCH_B.medicineName,
      batchNumber: BATCH_B.batchNumber,
      expiryYmd: BATCH_B.expiryYmd,
      daysRemaining: BATCH_B.daysRemaining,
      availableQuantity: BATCH_B.availableQuantity,
      unit: BATCH_B.unit,
      branch: BATCH_B.branch,
      purchaseValueAtRisk: BATCH_B.totalPurchaseValueAtRisk,
      expiryStatus: BATCH_B.expiryStatus,
    },
  ],
};

const setViewport = (width) => {
  Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: width });
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query) => ({
      matches: width <= 768 && /max-width:\s*(767|768)px/.test(query),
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

describe('Expiry Alert View Details — End-to-End Navigation, Isolation, Direct URL Refresh & Error Handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storeService.listSuppliers.mockResolvedValue([BATCH_A.supplier, BATCH_B.supplier]);
    storeService.listMedicines.mockResolvedValue({
      medicines: [BATCH_A.medicineId, BATCH_B.medicineId],
    });
    storeService.listPurchases.mockResolvedValue({ data: { purchases: [] } });
    storeService.listBatches.mockResolvedValue([BATCH_A, BATCH_B]);
    storeService.listLedger.mockResolvedValue({ data: { transactions: [] } });
    storeService.getBatchDetails.mockImplementation(async (batchId) => {
      if (batchId === BATCH_A._id) {
        return {
          batch: BATCH_A,
          stockHistory: [
            {
              _id: 'tx-a1',
              transactionNumber: 'STK-A-0001',
              transactionType: 'PURCHASE',
              previousQuantity: 0,
              quantityChange: 50,
              newQuantity: 50,
              occurredAt: '2026-06-01T08:00:00.000Z',
              reason: 'Received Amoxicillin batch',
            },
          ],
        };
      }
      if (batchId === BATCH_B._id) {
        return {
          batch: BATCH_B,
          stockHistory: [
            {
              _id: 'tx-b1',
              transactionNumber: 'STK-B-0001',
              transactionType: 'PURCHASE',
              previousQuantity: 0,
              quantityChange: 80,
              newQuantity: 80,
              occurredAt: '2026-07-15T10:30:00.000Z',
              reason: 'Received Metformin batch',
            },
          ],
        };
      }
      const err = new Error('Not found');
      err.response = {
        status: 404,
        data: { message: 'The requested medicine batch could not be found.' },
      };
      throw err;
    });
  });

  afterEach(() => {
    setViewport(1280);
  });

  const renderApp = (initialEntry = '/admin') =>
    render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <ThemeProvider>
          <Routes>
            <Route path="/admin" element={<AdminTopPriorityAlerts expiryData={EXPIRY_DATA} />} />
            <Route path="/admin/store/purchases" element={<SuppliersPurchasesPage />} />
            <Route path="/admin/store/batches/:batchId" element={<SuppliersPurchasesPage />} />
          </Routes>
        </ThemeProvider>
      </MemoryRouter>
    );

  it('opens Medicine A exact batch when clicking Medicine A alert -> View Details, then switches cleanly to Medicine B without leaking Medicine A details (desktop 1280px)', async () => {
    setViewport(1280);
    renderApp('/admin');

    // Step 1: Click expiry alert for Medicine A, then click top View Details
    fireEvent.click(screen.getByTestId('priority-expiry-item-AMX-EXP-A1'));
    fireEvent.click(screen.getByTestId('priority-expiry-view-details'));

    // Verify exact Medicine A details panel loaded from backend
    const panelA = await screen.findByTestId('selected-batch-details-panel');
    await waitFor(() => {
      expect(storeService.getBatchDetails).toHaveBeenCalledWith(BATCH_A._id, {
        medicineId: BATCH_A.medicineObjectId,
      });
    });

    expect(within(panelA).getByTestId('selected-batch-medicine-name')).toHaveTextContent('Amoxicillin 500mg');
    expect(within(panelA).getByTestId('selected-batch-number')).toHaveTextContent('AMX-EXP-A1');
    expect(within(panelA).getByTestId('selected-batch-expiry-date')).toHaveTextContent('2026-12-31');
    expect(within(panelA).getByTestId('selected-batch-remaining-qty')).toHaveTextContent('20 CAP');
    expect(within(panelA).getByTestId('selected-batch-received-qty')).toHaveTextContent('50 CAP');
    expect(within(panelA).getByTestId('selected-batch-purchase-price')).toHaveTextContent('120.00 ETB');
    expect(within(panelA).getByTestId('selected-batch-value-at-risk')).toHaveTextContent('2,400.00 ETB');
    expect(within(panelA).getByTestId('selected-batch-selling-price')).toHaveTextContent('185.00 ETB');
    expect(within(panelA).getByTestId('selected-batch-supplier')).toHaveTextContent('Addis Pharma Supply');
    expect(within(panelA).getByText('STK-A-0001')).toBeInTheDocument();
    expect(within(panelA).queryByText('Metformin 850mg')).not.toBeInTheDocument();

    // Return to Admin Dashboard
    fireEvent.click(within(panelA).getByRole('button', { name: /Back to Admin Dashboard/i }));

    // Step 2: Click expiry alert for Medicine B, then click View Details
    fireEvent.click(await screen.findByTestId('priority-expiry-item-MET-EXP-B2'));
    fireEvent.click(screen.getByTestId('priority-expiry-view-details'));

    const panelB = await screen.findByTestId('selected-batch-details-panel');
    await waitFor(() => {
      expect(within(panelB).getByTestId('selected-batch-medicine-name')).toHaveTextContent('Metformin 850mg');
    });

    expect(within(panelB).getByTestId('selected-batch-number')).toHaveTextContent('MET-EXP-B2');
    expect(within(panelB).getByTestId('selected-batch-expiry-date')).toHaveTextContent('2027-01-17');
    expect(within(panelB).getByTestId('selected-batch-remaining-qty')).toHaveTextContent('40 TAB');
    expect(within(panelB).getByTestId('selected-batch-purchase-price')).toHaveTextContent('45.00 ETB');
    expect(within(panelB).getByTestId('selected-batch-value-at-risk')).toHaveTextContent('1,800.00 ETB');
    expect(within(panelB).getByTestId('selected-batch-supplier')).toHaveTextContent('EthioMed Wholesale');
    expect(within(panelB).getByText('STK-B-0001')).toBeInTheDocument();
    // Must NOT show Medicine A details
    expect(within(panelB).queryByText('Amoxicillin 500mg')).not.toBeInTheDocument();
    expect(within(panelB).queryByText('AMX-EXP-A1')).not.toBeInTheDocument();
    expect(within(panelB).queryByText('STK-A-0001')).not.toBeInTheDocument();

    // Return to Admin Dashboard and test the SMALL per-card View Details button directly on Medicine B
    fireEvent.click(within(panelB).getByRole('button', { name: /Back to Admin Dashboard/i }));
    fireEvent.click(await screen.findByTestId('priority-expiry-view-details-MET-EXP-B2'));

    const panelBFromCard = await screen.findByTestId('selected-batch-details-panel');
    await waitFor(() => {
      expect(within(panelBFromCard).getByTestId('selected-batch-medicine-name')).toHaveTextContent('Metformin 850mg');
    });
    expect(within(panelBFromCard).getByTestId('selected-batch-number')).toHaveTextContent('MET-EXP-B2');
  });

  it('supports direct URL access / browser refresh on mobile (360px) and shows a clear error banner when batch is not found', async () => {
    setViewport(360);

    // Direct URL access / refresh with no prior state using /admin/store/batches/:batchId
    const { unmount } = renderApp(`/admin/store/batches/${BATCH_B._id}?medicineId=${BATCH_B.medicineObjectId}`);
    const panel = await screen.findByTestId('selected-batch-details-panel');
    await waitFor(() => {
      expect(within(panel).getByTestId('selected-batch-medicine-name')).toHaveTextContent('Metformin 850mg');
    });
    expect(within(panel).getByTestId('selected-batch-number')).toHaveTextContent('MET-EXP-B2');
    expect(screen.getByTestId('selected-batch-badge-MET-EXP-B2')).toHaveTextContent('Selected');
    unmount();

    // Non-existent batch ID renders clear error message instead of blank page
    renderApp('/admin/store/purchases?tab=BATCHES&batchId=507f1f77bcf86cd799439999');
    expect(await screen.findByText(/Medicine Batch Not Found/i)).toBeInTheDocument();
    expect(screen.getByText(/The requested medicine batch could not be found/i)).toBeInTheDocument();
  });
});
