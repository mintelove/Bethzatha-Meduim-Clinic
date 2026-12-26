import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import DrugStockProfitReportPage from '../pages/admin/DrugStockProfitReportPage';
import { adminService } from '../services/admin.service';

vi.mock('../services/admin.service', () => ({
  adminService: {
    getDrugStockProfitReport: vi.fn(),
    downloadDrugStockProfitReport: vi.fn(),
    migrateDrugCostSnapshots: vi.fn(),
  },
}));

const sampleReport = {
  reportTitle: 'Profit Gain from Drug Stock',
  currency: 'ETB',
  dateWindow: {
    preset: 'THIS_MONTH',
    startDate: '2026-12-01',
    endDate: '2026-12-25',
    timezone: 'Africa/Addis_Ababa',
  },
  availableCategories: ['Analgesic', 'Antibiotic'],
  availableBranches: ['Main Clinic', 'Branch 2'],
  summary: {
    totalDrugSalesRevenue: 3200,
    totalDrugPurchaseCost: 2800,
    profitGainFromDrugStock: 400,
    profitMarginPercent: 12.5,
    totalQuantitySold: 9,
    completedTransactionsCount: 3,
    completedBatchLinesCount: 3,
    profitableCount: 1,
    zeroProfitCount: 1,
    lossCount: 1,
    totalLossAmount: 100,
    missingCostTransactionsCount: 1,
    missingCostSalesRevenue: 600,
    excludedTransactionsCount: 1,
    refundedTransactionsCount: 1,
    currency: 'ETB',
  },
  transactions: [
    {
      id: 'tx-1',
      transactionId: 'STK-20261225-0001',
      referenceNumber: 'INV-20261225-0001',
      transactionDate: '2026-12-25T10:00:00.000Z',
      drugName: 'Paracetamol 500mg',
      sku: 'MED-PARA-500',
      drugCategory: 'Analgesic',
      batchNumber: 'PARA-B1',
      branch: 'Main Clinic',
      allocationSequence: 1,
      allocationBatchCount: 2,
      isMultiBatchSplit: true,
      quantitySold: 5,
      effectiveQuantitySold: 5,
      purchasePricePerUnit: 300,
      sellingPricePerUnit: 400,
      totalPurchaseCost: 1500,
      totalSellingRevenue: 2000,
      profitGain: 500,
      profitMarginPercent: 25,
      hasCostData: true,
      profitState: 'PROFIT',
      transactionStatus: 'COMPLETED',
      includedInProfitTotals: true,
      patientName: 'Abebe',
    },
    {
      id: 'tx-2',
      transactionId: 'STK-20261225-0002',
      referenceNumber: 'INV-20261225-0002',
      transactionDate: '2026-12-25T10:30:00.000Z',
      drugName: 'ORS Sachet 20g',
      sku: 'MED-ORS-01',
      drugCategory: 'Analgesic',
      batchNumber: 'ORS-B1',
      branch: 'Branch 2',
      allocationSequence: 1,
      allocationBatchCount: 1,
      isMultiBatchSplit: false,
      quantitySold: 2,
      effectiveQuantitySold: 2,
      purchasePricePerUnit: 300,
      sellingPricePerUnit: 300,
      totalPurchaseCost: 600,
      totalSellingRevenue: 600,
      profitGain: 0,
      profitMarginPercent: 0,
      hasCostData: true,
      profitState: 'ZERO_PROFIT',
      transactionStatus: 'COMPLETED',
      includedInProfitTotals: true,
      patientName: 'Walk-in Customer',
    },
    {
      id: 'tx-3',
      transactionId: 'STK-20261225-0003',
      referenceNumber: 'INV-20261225-0003',
      transactionDate: '2026-12-25T11:00:00.000Z',
      drugName: 'Discounted Syrup 100ml',
      sku: 'MED-LOSS-01',
      drugCategory: 'Antibiotic',
      batchNumber: 'LOSS-B1',
      branch: 'Branch 2',
      allocationSequence: 1,
      allocationBatchCount: 1,
      isMultiBatchSplit: false,
      quantitySold: 2,
      effectiveQuantitySold: 2,
      purchasePricePerUnit: 350,
      sellingPricePerUnit: 300,
      totalPurchaseCost: 700,
      totalSellingRevenue: 600,
      profitGain: -100,
      profitMarginPercent: -16.7,
      hasCostData: true,
      profitState: 'LOSS',
      transactionStatus: 'COMPLETED',
      includedInProfitTotals: true,
      patientName: 'Walk-in Customer',
    },
    {
      id: 'tx-4',
      transactionId: 'STK-20261225-0004',
      referenceNumber: 'INV-20261225-0004',
      transactionDate: '2026-12-25T11:30:00.000Z',
      drugName: 'Legacy Ibuprofen',
      sku: 'MED-IBU-400',
      drugCategory: 'Analgesic',
      batchNumber: 'LEGACY-01',
      branch: 'Main Clinic',
      allocationSequence: 1,
      allocationBatchCount: 1,
      isMultiBatchSplit: false,
      quantitySold: 2,
      effectiveQuantitySold: 2,
      purchasePricePerUnit: null,
      sellingPricePerUnit: 300,
      totalPurchaseCost: null,
      totalSellingRevenue: 600,
      profitGain: null,
      profitMarginPercent: null,
      hasCostData: false,
      profitState: 'MISSING_COST',
      transactionStatus: 'COMPLETED',
      includedInProfitTotals: true,
      patientName: 'Walk-in Customer',
    },
  ],
};

describe('DrugStockProfitReportPage — Profit Gain from Drug Stock UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    adminService.getDrugStockProfitReport.mockResolvedValue(sampleReport);
    adminService.downloadDrugStockProfitReport.mockResolvedValue(new Blob(['ok']));
    adminService.migrateDrugCostSnapshots.mockResolvedValue({
      dryRun: true,
      totalDispensingTransactions: 4,
      alreadyRecordedCount: 3,
      backfillableFromPurchaseCount: 1,
      unverifiedMissingCostCount: 0,
      backfilledCount: 0,
      markedMissingCount: 0,
    });
    window.URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    window.URL.revokeObjectURL = vi.fn();
  });

  it('renders Profit Gain from Drug Stock KPIs, formula strip, multi-batch badge, break-even, loss, and missing cost banner', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/reports/drug-stock-profit']}>
        <DrugStockProfitReportPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Paracetamol 500mg')).toBeInTheDocument();
    });

    // Main title & formula reconciliation
    expect(screen.getByRole('heading', { name: /Profit Gain from Drug Stock/i })).toBeInTheDocument();
    expect(screen.getByTestId('formula-profit-total')).toHaveTextContent('+400.00 ETB');

    // Missing cost banner
    expect(screen.getByText(/Missing Historical Purchase Cost Detected/i)).toBeInTheDocument();

    // Multi-batch indicator, Profit, Break-even, Loss, Missing Cost badges
    expect(screen.getByText(/Batch 1\/2/i)).toBeInTheDocument();
    expect(screen.getByText('+500.00 ETB')).toBeInTheDocument();
    expect(screen.getByText('Break-even')).toBeInTheDocument();
    expect(screen.getByText('-100.00 ETB')).toBeInTheDocument();
    expect(screen.getByText('Loss')).toBeInTheDocument();
    expect(screen.getAllByText(/Missing Cost/i).length).toBeGreaterThanOrEqual(2);
  });

  it('triggers filters, Excel/PDF exports, and Audit Legacy Costs migration modal', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/reports/drug-stock-profit']}>
        <DrugStockProfitReportPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Paracetamol 500mg')).toBeInTheDocument();
    });

    // Filter by Branch 2
    fireEvent.change(screen.getByLabelText(/Filter by branch/i), { target: { value: 'Branch 2' } });
    await waitFor(() => {
      expect(adminService.getDrugStockProfitReport).toHaveBeenLastCalledWith(
        expect.objectContaining({ branch: 'Branch 2' })
      );
    });

    // Export to Excel & PDF (including A4 Portrait switch)
    fireEvent.click(screen.getByRole('button', { name: /A4 Portrait/i }));
    expect(screen.getByTestId('a4-print-header')).toBeInTheDocument();
    expect(screen.getByAltText(/Bethzatha Medium Clinic Official Logo/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Export to Excel/i }));
    await waitFor(() => {
      expect(adminService.downloadDrugStockProfitReport).toHaveBeenCalledWith(
        expect.objectContaining({ branch: 'Branch 2' }),
        'xlsx'
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Export to PDF/i }));
    await waitFor(() => {
      expect(adminService.downloadDrugStockProfitReport).toHaveBeenCalledWith(
        expect.objectContaining({ branch: 'Branch 2', orientation: 'portrait' }),
        'pdf'
      );
    });

    // Audit Legacy Costs modal
    fireEvent.click(screen.getByRole('button', { name: /Audit Legacy Costs/i }));
    await waitFor(() => {
      expect(adminService.migrateDrugCostSnapshots).toHaveBeenCalledWith({ dryRun: true });
    });
    expect(screen.getByText(/Historical Drug Purchase Cost Audit & Migration/i)).toBeInTheDocument();
  });
});
