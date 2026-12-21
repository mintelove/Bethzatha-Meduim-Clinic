import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import StoreDashboardPage from '../pages/admin/StoreDashboardPage';
import DispensingPage from '../pages/reception/DispensingPage';
import MedicineCatalogPage from '../pages/admin/MedicineCatalogPage';
import SuppliersPurchasesPage from '../pages/admin/SuppliersPurchasesPage';
import PharmacyProfitPage from '../pages/admin/PharmacyProfitPage';
import WalkInPharmacyPosPage from '../pages/reception/WalkInPharmacyPosPage';
import { storeService } from '../services/store.service';
import { receptionService } from '../services/reception.service';

vi.mock('../services/store.service', () => ({
  storeService: {
    getDashboard: vi.fn(),
    listDispensingQueue: vi.fn(),
    getPrescriptionDetail: vi.fn(),
    createManualPrescription: vi.fn(),
    listMedicines: vi.fn(),
    listCategories: vi.fn(),
    listSuppliers: vi.fn(),
    listPurchases: vi.fn(),
    listBatches: vi.fn(),
    initializeDefaultBatches: vi.fn(),
    listLedger: vi.fn(),
    getProfitAnalytics: vi.fn(),
    getMedicineProfitDetails: vi.fn(),
  },
}));

vi.mock('../services/reception.service', () => ({
  receptionService: {
    getStockOverview: vi.fn(),
    searchPatients: vi.fn(),
    getPatientProfile: vi.fn(),
  },
}));

describe('Phase 6 Frontend: Store Dashboard, Pharmacy Catalog & Reception Dispensing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    receptionService.getStockOverview.mockResolvedValue({ items: [], categories: [] });
  });

  it('renders StoreDashboardPage with all 8 live KPIs and low-stock/expiry alert sections', async () => {
    storeService.getDashboard.mockResolvedValue({
      kpis: {
        totalMedicineTypes: 45,
        totalCategories: 15,
        totalStockQuantity: 450,
        verifiedStockQuantity: 0,
        unverifiedStockQuantity: 450,
        lowStockCount: 45,
        outOfStockCount: 0,
        expiringCount: 0,
        expiredCount: 0,
        unverifiedCount: 45,
        recentPurchasesCount: 0,
        recentDispensingCount: 0,
        inventoryValuation: { costValue: 0, sellingValue: 135000, currency: 'ETB' },
      },
      alerts: {
        lowStockAlerts: [
          { medicineId: 'm1', sku: 'MED-0001', genericName: 'Amoxicillin', availableQuantity: 0, reorderLevel: 5, unit: 'CAP' },
        ],
        nearExpiryAlerts: [],
        expiredAlerts: [],
        unverifiedAlerts: [
          { batchId: 'b1', batchNumber: 'UNVERIFIED-INIT-MED-0001', remainingQuantity: 10, medicine: { genericName: 'Paracetamol' } },
        ],
      },
      recentPurchases: [],
      recentDispensing: [],
    });

    render(
      <MemoryRouter initialEntries={['/admin/store']}>
        <StoreDashboardPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('450')).toBeInTheDocument();
    });
    expect(screen.getByText(/Amoxicillin/)).toBeInTheDocument();
    expect(screen.getByText(/135000.00 ETB/)).toBeInTheDocument();
    expect(screen.getByText(/Unverified Sample Batches/i)).toBeInTheDocument();
  });

  it('renders DispensingPage prescription queue and paid/unpaid FEFO details', async () => {
    storeService.listDispensingQueue.mockResolvedValue({
      data: {
        prescriptions: [
          {
            _id: 'rx1',
            prescriptionNumber: 'RX-20261210-0001',
            sourceType: 'DIGITAL',
            patientId: { fullName: 'Hanna Tesfaye', patientCode: 'BMC-000010' },
            visitId: { visitNumber: 'VIS-20261210-0001' },
            paymentStatus: 'PAID',
            dispenseStatus: 'PENDING',
            invoiceId: { invoiceNumber: 'INV-001', status: 'PAID', balanceAmount: 0 },
          },
        ],
      },
    });

    render(
      <MemoryRouter>
        <DispensingPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('RX-20261210-0001')).toBeInTheDocument();
    });
    expect(screen.getByText('Hanna Tesfaye')).toBeInTheDocument();

    // Switch to Manual Handwritten Prescription Entry mode
    fireEvent.click(screen.getByRole('button', { name: /Manual Prescription Entry/i }));
    await waitFor(() => {
      expect(screen.getByText(/Manual \/ Handwritten Prescription Entry/i)).toBeInTheDocument();
    });
  });

  it('renders Admin MedicineCatalogPage with 200/300 pricing, live profit preview & category counts', async () => {
    storeService.listMedicines.mockResolvedValue({
      medicines: [
        {
          _id: 'med1',
          sku: 'MED-0001',
          medicineName: 'Amoxicillin 500 mg',
          genericName: 'Amoxicillin',
          brandName: 'Amoxil',
          manufacturer: 'Julphar',
          strength: '500 mg',
          dosageForm: 'CAPSULE',
          category: 'Antibiotics',
          unit: 'CAP',
          sellingPrice: 300,
          purchasePrice: 200,
          profitPerUnit: 100,
          reorderLevel: 5,
          availableQuantity: 0,
          unverifiedQuantity: 10,
          totalQuantity: 10,
          primaryBatchNumber: 'UNVERIFIED-INIT-MED-0001',
          unverifiedBatch: { _id: 'ub1', batchNumber: 'UNVERIFIED-INIT-MED-0001', remainingQuantity: 10 },
          stockStatus: 'UNVERIFIED_SAMPLE',
          isActive: true,
        },
      ],
      expiryAlertDays: 60,
    });
    storeService.listCategories.mockResolvedValue([
      { _id: 'c1', code: 'ABX', nameEn: 'Antibiotics', medicineCount: 3, isActive: true },
      { _id: 'c2', code: 'ANALG', nameEn: 'Analgesics and Pain Relief', medicineCount: 3, isActive: true },
    ]);
    storeService.listSuppliers.mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/admin/store/catalog']}>
        <MedicineCatalogPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Amoxicillin 500 mg')).toBeInTheDocument();
    });
    expect(screen.getByText('+100.00 ETB')).toBeInTheDocument();
    expect(screen.getByText('UNVERIFIED_SAMPLE')).toBeInTheDocument();

    // Row actions replaced by a single compact Manage button (no stacked row CRUD buttons)
    expect(screen.queryByRole('button', { name: /Verify Batch/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /View Profit/i })).not.toBeInTheDocument();
    const manageBtn = screen.getByRole('button', { name: /^Manage$/i });
    expect(manageBtn).toBeInTheDocument();

    // Clicking Manage opens action sheet containing all 8 CRUD operations
    fireEvent.click(manageBtn);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /View Details/i })).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Edit Medicine/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add Stock \/ New Batch/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Manage Batches/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Verify Batch/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View Profit/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Delete Medicine/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Close/i }));

    // Open Add Medicine sheet & verify default 200/300 ETB -> +100.00 ETB profit preview
    fireEvent.click(screen.getByRole('button', { name: /Add Medicine/i }));
    await waitFor(() => {
      expect(screen.getByText(/Gross Profit \/ Unit: \+100.00 ETB/i)).toBeInTheDocument();
    });
  });

  it('renders mobile medicine cards and sliding Manage bottom sheet at 375px width', async () => {
    const origWidth = window.innerWidth;
    window.innerWidth = 375;
    try {
      storeService.listMedicines.mockResolvedValue({
        medicines: [
          {
            _id: 'med1',
            sku: 'MED-0001',
            medicineName: 'Paracetamol 500 mg',
            genericName: 'Paracetamol',
            strength: '500 mg',
            dosageForm: 'TABLET',
            category: 'Analgesics & Antipyretics',
            unit: 'TAB',
            sellingPrice: 300,
            purchasePrice: 200,
            profitPerUnit: 100,
            reorderLevel: 5,
            availableQuantity: 0,
            unverifiedQuantity: 10,
            totalQuantity: 10,
            unverifiedBatch: { _id: 'ub1', batchNumber: 'UNVERIFIED-INIT-MED-0001', remainingQuantity: 10 },
            stockStatus: 'UNVERIFIED_SAMPLE',
            isActive: true,
          },
        ],
        expiryAlertDays: 60,
      });
      storeService.listCategories.mockResolvedValue([
        { _id: 'c1', code: 'ANALG', nameEn: 'Analgesics & Antipyretics', medicineCount: 3, isActive: true },
      ]);
      storeService.listSuppliers.mockResolvedValue([]);

      render(
        <MemoryRouter initialEntries={['/admin/store/catalog']}>
          <MedicineCatalogPage />
        </MemoryRouter>
      );

      await waitFor(() => {
        expect(screen.getByText('Paracetamol 500 mg')).toBeInTheDocument();
      });
      // Mobile card view uses cards instead of desktop <table>
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(screen.getByText(/Verification required/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Add Medicine$/i })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /^Manage$/i }));
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /View Details/i })).toBeInTheDocument();
      });
      expect(screen.getByRole('button', { name: /Manage Batches/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Verify Batch/i })).toBeInTheDocument();
    } finally {
      window.innerWidth = origWidth;
    }
  });

  it('renders SuppliersPurchasesPage live purchase cost, expected sales & profit summary', async () => {
    storeService.listSuppliers.mockResolvedValue([{ _id: 's1', supplierCode: 'SUP-01', name: 'EPSS', phone: '0911', isActive: true }]);
    storeService.listMedicines.mockResolvedValue({
      medicines: [{ _id: 'm1', sku: 'MED-0001', medicineName: 'Paracetamol 500 mg', genericName: 'Paracetamol', strength: '500 mg', purchasePrice: 200, sellingPrice: 300 }],
    });
    storeService.listPurchases.mockResolvedValue({ data: { purchases: [] } });
    storeService.listBatches.mockResolvedValue([]);
    storeService.listLedger.mockResolvedValue({ data: { transactions: [] } });

    render(
      <MemoryRouter initialEntries={['/admin/store/purchases']}>
        <SuppliersPurchasesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Register Purchase/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Register Purchase/i }));
    await waitFor(() => {
      expect(screen.getByText('Total Purchase Cost')).toBeInTheDocument();
    });
    expect(screen.getAllByText('2000.00 ETB').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('3000.00 ETB').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('+1000.00 ETB')).toBeInTheDocument();
  });

  it('renders Admin PharmacyProfitPage with summary KPIs and Medicine Profit Drilldown', async () => {
    storeService.getProfitAnalytics.mockResolvedValue({
      filterWindow: { preset: 'THIS_MONTH', startDate: '2026-12-01', endDate: '2026-12-31' },
      summary: {
        totalSalesRevenue: 2400,
        totalCostOfGoodsSold: 1660,
        grossProfit: 740,
        grossMarginPercent: 30.8,
        totalUnitsSold: 8,
        completedDispensingCount: 1,
        distinctMedicinesSold: 1,
        potentialOnHandGrossProfit: 560,
        currency: 'ETB',
        bestPerformingMedicine: { medicineId: 'm1', medicineName: 'Cefuroxime 500 mg', grossProfit: 740 },
        lowestPerformingMedicine: { medicineId: 'm1', medicineName: 'Cefuroxime 500 mg', grossProfit: 740 },
      },
      trends: {
        daily: [{ date: '2026-12-15', label: '2026-12-15', revenue: 2400, cogs: 1660, profit: 740 }],
        monthly: [{ month: '2026-12', label: '2026-12', revenue: 2400, cogs: 1660, profit: 740 }],
      },
      charts: {
        profitByCategory: [{ label: 'Antibiotics', value: 740 }],
        bestSellingMedicines: [{ label: 'Cefuroxime 500 mg', value: 8 }],
        highestProfitMedicines: [{ label: 'Cefuroxime 500 mg', value: 740 }],
      },
      medicines: [
        {
          medicineId: 'm1',
          sku: 'MED-0100',
          medicineName: 'Cefuroxime 500 mg',
          category: 'Antibiotics',
          currentPurchasePrice: 220,
          currentSellingPrice: 300,
          unitsSold: 8,
          sellingRevenue: 2400,
          cogs: 1660,
          grossProfit: 740,
          grossMarginPercent: 30.8,
          remainingStock: 7,
          availableVerifiedStock: 7,
        },
      ],
    });
    storeService.getMedicineProfitDetails.mockResolvedValue({
      medicine: { _id: 'm1', medicineName: 'Cefuroxime 500 mg', category: 'Antibiotics' },
      totals: {
        totalUnitsPurchased: 15,
        totalPurchaseCost: 3200,
        totalUnitsDispensed: 8,
        remainingVerifiedStock: 7,
        totalRemainingStock: 7,
        totalSalesRevenue: 2400,
        totalCostOfGoodsSold: 1660,
        grossProfit: 740,
        grossMarginPercent: 30.8,
      },
      batches: [
        {
          _id: 'b1',
          batchNumber: 'BATCH-CEFU-1',
          supplierName: 'EPSS',
          initialQuantity: 5,
          soldQuantity: 5,
          remainingQuantity: 0,
          purchaseCost: 200,
          sellingPrice: 300,
          profitPerUnit: 100,
          expiryDate: '2027-06-30',
        },
      ],
      dispensingHistory: [
        {
          transactionId: 'tx1',
          occurredAt: '2026-12-15T10:00:00.000Z',
          prescriptionNumber: 'RX-0001',
          invoiceNumber: 'INV-01',
          batchNumber: 'BATCH-CEFU-1',
          quantitySold: 5,
          cogs: 1000,
          sellingRevenue: 1500,
          grossProfit: 500,
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/admin/store/profit']}>
        <PharmacyProfitPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/740\.00 ETB/).length).toBeGreaterThan(0);
    });
    expect(screen.getByText(/Medicine-by-Medicine Profit Breakdown/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /View Details/i }));
    await waitFor(() => {
      expect(screen.getByText(/Batch-by-Batch Costing & Expiry/i)).toBeInTheDocument();
    });
  });

  it('renders WalkInPharmacyPosPage, blocks unverified stock, checks out verified cart, and displays receipt', async () => {
    storeService.listWalkInSales = vi.fn().mockResolvedValue({ sales: [] });
    storeService.createWalkInSale = vi.fn().mockResolvedValue({
      invoice: { _id: 'inv-pos-1', invoiceNumber: 'INV-POS-1', totalAmount: 300 },
      payment: { paymentNumber: 'PAY-POS-1' },
      receipt: {
        _id: 'rcp-pos-1',
        snapshotData: {
          clinicNameEn: 'Betezata Medium Clinic',
          currency: 'ETB',
          receiptNumber: 'RCP-POS-1',
          invoiceNumber: 'INV-POS-1',
          patientCode: 'WALK-IN',
          patientName: 'Abebe Walk-In',
          paymentMethod: 'CASH',
          cashierName: 'Reception',
          paymentDate: new Date().toISOString(),
          items: [{ descriptionEn: 'Amoxicillin 500 mg (CAP)', quantity: 1, lineTotal: 300 }],
          totalAmount: 300,
          amountPaidNow: 300,
          balanceRemaining: 0,
        },
      },
    });
    receptionService.getBillingPolicy = vi.fn().mockResolvedValue({
      currency: 'ETB',
      enabledPaymentMethods: ['CASH', 'TELEBIRR'],
    });
    receptionService.getStockOverview.mockResolvedValue({
      items: [
        {
          _id: 'm1',
          medicineName: 'Amoxicillin 500 mg',
          category: 'Antibiotics',
          dosageForm: 'CAPSULE',
          unit: 'CAP',
          sellingPrice: 300,
          availableQuantity: 10,
          availableVerifiedQuantity: 10,
          unverifiedQuantity: 0,
          expiredQuantity: 0,
        },
        {
          _id: 'm2',
          medicineName: 'Unverified Cough Syrup',
          category: 'Respiratory',
          dosageForm: 'SYRUP',
          unit: 'BOTTLE',
          sellingPrice: 300,
          availableQuantity: 0,
          availableVerifiedQuantity: 0,
          unverifiedQuantity: 10,
          expiredQuantity: 0,
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/reception/pharmacy-pos']}>
        <WalkInPharmacyPosPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Amoxicillin 500 mg')).toBeInTheDocument();
      expect(screen.getByText(/UNVERIFIED STOCK \(Blocked\)/i)).toBeInTheDocument();
    });

    const addButtons = screen.getAllByRole('button', { name: /^Add$/i });
    expect(addButtons[0]).not.toBeDisabled();
    expect(addButtons[1]).toBeDisabled();

    fireEvent.click(addButtons[0]);
    fireEvent.change(screen.getByPlaceholderText('Walk-in Customer'), { target: { value: 'Abebe Walk-In' } });

    const submitBtn = screen.getByRole('button', { name: /Collect 300\.00 ETB & Print Receipt/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(storeService.createWalkInSale).toHaveBeenCalledWith(
        expect.objectContaining({
          customerType: 'WALK_IN',
          walkInCustomerName: 'Abebe Walk-In',
          items: [{ medicineId: 'm1', quantity: 1 }],
        }),
        expect.any(String)
      );
      expect(screen.getAllByText(/RCP-POS-1/).length).toBeGreaterThan(0);
    });
  });

  it('renders DispensingPage itemized multi-medicine table and combined total ETB for 3+ medicines', async () => {
    storeService.listDispensingQueue.mockResolvedValue({
      data: {
        prescriptions: [
          {
            _id: 'rx-multi-disp',
            prescriptionNumber: 'RX-MULTI-3',
            sourceType: 'DIGITAL',
            patientId: { fullName: 'Multi Patient', patientCode: 'BMC-000099' },
            visitId: { visitNumber: 'VIS-000099' },
            paymentStatus: 'PAID',
            dispenseStatus: 'PENDING',
            invoiceId: { _id: 'inv99', invoiceNumber: 'INV-099', status: 'PAID', balanceAmount: 0 },
          },
        ],
      },
    });
    storeService.getPrescriptionDetail.mockResolvedValue({
      _id: 'rx-multi-disp',
      prescriptionNumber: 'RX-MULTI-3',
      sourceType: 'DIGITAL',
      patientId: { fullName: 'Multi Patient', patientCode: 'BMC-000099' },
      visitId: { visitNumber: 'VIS-000099' },
      paymentStatus: 'PAID',
      dispenseStatus: 'PENDING',
      invoiceId: { _id: 'inv99', invoiceNumber: 'INV-099', status: 'PAID', balanceAmount: 0 },
      items: [
        { _id: 'i1', medicineId: { _id: 'm1', sellingPrice: 300 }, unitPriceSnapshot: 300, medicineName: 'Amoxicillin 500 mg', strength: '500 mg', dosage: '1 Cap', frequency: 'TID', durationDays: 5, quantity: 3, dispensedQuantity: 0, route: 'ORAL', itemStatus: 'PENDING', availableNonExpired: 20, fefoBatches: [{ batchNumber: 'B1', expiryDate: new Date(Date.now() + 86400000 * 60).toISOString(), remainingQuantity: 20 }] },
        { _id: 'i2', medicineId: { _id: 'm2', sellingPrice: 300 }, unitPriceSnapshot: 300, medicineName: 'Paracetamol 500 mg', strength: '500 mg', dosage: '1 Tab', frequency: 'PRN', durationDays: 3, quantity: 2, dispensedQuantity: 0, route: 'ORAL', itemStatus: 'PENDING', availableNonExpired: 20, fefoBatches: [{ batchNumber: 'B2', expiryDate: new Date(Date.now() + 86400000 * 60).toISOString(), remainingQuantity: 20 }] },
        { _id: 'i3', medicineId: { _id: 'm3', sellingPrice: 300 }, unitPriceSnapshot: 300, medicineName: 'Omeprazole 20 mg', strength: '20 mg', dosage: '1 Cap', frequency: 'OD', durationDays: 7, quantity: 5, dispensedQuantity: 0, route: 'ORAL', itemStatus: 'PENDING', availableNonExpired: 20, fefoBatches: [{ batchNumber: 'B3', expiryDate: new Date(Date.now() + 86400000 * 60).toISOString(), remainingQuantity: 20 }] },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/reception/dispensing']}>
        <DispensingPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('RX-MULTI-3')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /View Details/i }));

    await waitFor(() => {
      expect(screen.getByText(/Amoxicillin 500 mg/)).toBeInTheDocument();
      expect(screen.getByText(/Paracetamol 500 mg/)).toBeInTheDocument();
      expect(screen.getByText(/Omeprazole 20 mg/)).toBeInTheDocument();
      expect(screen.getByText(/Combined Prescription Total \(3 medicine line\(s\)\)/i)).toBeInTheDocument();
      expect(screen.getByText('3000.00 ETB')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Complete Dispensing & Finish Visit/i })).toBeInTheDocument();
    });
  });

  it('renders MedicineCatalogPage with batch #, mfg/exp dates, verification badges, selling price & batch initialization trigger', async () => {
    storeService.listCategories.mockResolvedValue([
      { _id: 'c1', code: 'ANTIBIOTICS', nameEn: 'Antibiotics', isActive: true, medicineCount: 2 },
    ]);
    storeService.listMedicines.mockResolvedValue({
      medicines: [
        {
          _id: 'med-amox',
          sku: 'MED-0009',
          medicineName: 'Amoxicillin',
          category: 'Antibiotics',
          strength: '500 mg',
          dosageForm: 'CAPSULE',
          unit: 'CAP',
          purchasePrice: 200,
          sellingPrice: 300,
          profitPerUnit: 100,
          availableQuantity: 0,
          unverifiedQuantity: 10,
          totalQuantity: 10,
          primaryBatchNumber: 'UNVERIFIED-INIT-MED-0009',
          primaryManufactureDate: '2026-01-01T00:00:00.000Z',
          displayExpiryDate: '2028-06-01T00:00:00.000Z',
          unverifiedBatch: {
            _id: 'bat-9',
            batchNumber: 'UNVERIFIED-INIT-MED-0009',
            remainingQuantity: 10,
            manufactureDate: '2026-01-01T00:00:00.000Z',
            expiryDate: '2028-06-01T00:00:00.000Z',
          },
          stockStatus: 'UNVERIFIED_SAMPLE',
          isActive: true,
        },
        {
          _id: 'med-ambx',
          sku: 'MED-0047',
          medicineName: 'Ambroxol Syrup',
          category: 'Respiratory',
          strength: '30 mg/5 mL',
          dosageForm: 'SYRUP',
          unit: 'BOTTLE',
          purchasePrice: 200,
          sellingPrice: 300,
          profitPerUnit: 100,
          availableQuantity: 10,
          unverifiedQuantity: 0,
          totalQuantity: 10,
          primaryBatchNumber: '020120',
          primaryManufactureDate: '2026-12-10T00:00:00.000Z',
          earliestExpiry: '2027-10-15T00:00:00.000Z',
          stockStatus: 'IN_STOCK',
          isActive: true,
        },
      ],
      expiryAlertDays: 60,
    });
    storeService.initializeDefaultBatches.mockResolvedValue({
      defaultManufactureDate: '2026-01-01',
      defaultExpiryDate: '2028-06-01',
      updatedBatchesCount: 0,
      preservedDefaultsCount: 1,
      flaggedExistingDifferentDatesCount: 1,
    });

    render(
      <MemoryRouter initialEntries={['/admin/store/medicines']}>
        <MedicineCatalogPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Amoxicillin')).toBeInTheDocument();
      expect(screen.getByText('Ambroxol Syrup')).toBeInTheDocument();
    });

    expect(screen.getByText(/Batch: UNVERIFIED-INIT-MED-0009 · Mfg: 2026-01-01 · Exp: 2028-06-01 \(Unverified\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Batch: 020120 · Mfg: 2026-12-10 · Exp: 2027-10-15/i)).toBeInTheDocument();
    expect(screen.getAllByText(/300\.00 ETB/).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole('button', { name: /Initialize Batch Dates/i }));
    await waitFor(() => {
      expect(storeService.initializeDefaultBatches).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Batch initialization complete/i)).toBeInTheDocument();
    });
  });
});
