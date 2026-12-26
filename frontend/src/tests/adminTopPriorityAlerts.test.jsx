import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AdminTopPriorityAlerts from '../components/admin/AdminTopPriorityAlerts';

const mockNavigate = vi.fn();

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

describe('AdminTopPriorityAlerts (Main Admin Dashboard)', () => {
  it('renders BOTH separate red-glowing banners in priority order (Expiry #1, Stock #2) with live details and click routing', () => {
    mockNavigate.mockClear();
    const { container } = render(
      <MemoryRouter>
        <AdminTopPriorityAlerts
          expiryData={{
            hasActiveAlerts: true,
            summary: {
              expiredBatchesCount: 1,
              criticalBatchesCount: 1,
              urgentBatchesCount: 1,
              expiringSoonBatchesCount: 2,
              totalAlertBatchesCount: 5,
              totalQuantityAtRisk: 42,
              totalPurchaseValueAtRisk: 8400,
              currency: 'ETB',
            },
            items: [
              {
                _id: 'e1',
                batchId: 'e1',
                medicineId: 'med-amox-1',
                medicineName: 'Amoxicillin 500 mg',
                batchNumber: 'B-EXP-99',
                expiryYmd: '2026-12-10',
                daysRemaining: -14,
                availableQuantity: 10,
                unit: 'CAP',
                branch: 'Main Clinic Store',
                purchaseValueAtRisk: 2000,
                expiryStatus: 'EXPIRED',
              },
            ],
          }}
          inventory={{
            outOfStockCount: 2,
            lowStockCount: 3,
            lowStockList: [
              {
                _id: 'm1',
                nameEn: 'Paracetamol',
                strength: '500 mg',
                availableQty: 0,
                reorderLevel: 10,
                unit: 'TAB',
                stockStatus: 'OUT_OF_STOCK',
              },
              {
                _id: 'm2',
                nameEn: 'Ibuprofen',
                strength: '400 mg',
                availableQty: 4,
                reorderLevel: 15,
                unit: 'TAB',
                stockStatus: 'LOW_STOCK',
              },
            ],
          }}
        />
      </MemoryRouter>
    );

    const expiryBanner = screen.getByTestId('priority-expiry-banner');
    const stockBanner = screen.getByTestId('priority-stock-banner');

    // Strict priority order: Expiry (#1) BEFORE Stock (#2)
    expect(
      expiryBanner.compareDocumentPosition(stockBanner) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    // Dynamic titles & key details
    expect(screen.getByText('CRITICAL MEDICINE EXPIRY ALERT — 5 ITEMS')).toBeInTheDocument();
    expect(screen.getByText('OUT OF STOCK & LOW STOCK ALERT — 5 MEDICINES')).toBeInTheDocument();
    expect(screen.getByText('B-EXP-99')).toBeInTheDocument();
    expect(screen.getByText(/8,400\.00 ETB/)).toBeInTheDocument();
    expect(screen.getByText(/Paracetamol \(500 mg\)/)).toBeInTheDocument();
    expect(container.querySelectorAll('.bmc-priority-alert').length).toBe(2);

    // Clicking Expiry large View Details AND small card View Details open the exact batch details page
    fireEvent.click(screen.getByTestId('priority-expiry-view-details'));
    expect(mockNavigate).toHaveBeenCalledWith('/admin/store/purchases?tab=BATCHES&batchId=e1&medicineId=med-amox-1');

    fireEvent.click(screen.getByTestId('priority-expiry-view-details-B-EXP-99'));
    expect(mockNavigate).toHaveBeenCalledWith('/admin/store/purchases?tab=BATCHES&batchId=e1&medicineId=med-amox-1');

    // Clicking Stock large View Details opens STOCK_ALERTS (includes both Out of Stock & Low Stock)
    fireEvent.click(screen.getByTestId('priority-stock-view-details'));
    expect(mockNavigate).toHaveBeenCalledWith('/admin/store/catalog?availability=STOCK_ALERTS');

    // Clicking a specific stock alert card's View Details includes medicineId
    fireEvent.click(screen.getByTestId('priority-stock-view-details-m1'));
    expect(mockNavigate).toHaveBeenCalledWith('/admin/store/catalog?availability=STOCK_ALERTS&medicineId=m1');

    // Clicking banners navigates to the right pages
    fireEvent.click(expiryBanner);
    expect(mockNavigate).toHaveBeenCalledWith('/admin/expiry-alerts');

    fireEvent.click(stockBanner);
    expect(mockNavigate).toHaveBeenCalledWith('/admin/store/catalog?availability=STOCK_ALERTS');

    fireEvent.click(screen.getByRole('button', { name: /Out of Stock \(2\)/i }));
    expect(mockNavigate).toHaveBeenCalledWith('/admin/store/catalog?availability=OUT_OF_STOCK');
  });

  it('renders nothing when neither expiry nor stock alerts exist', () => {
    const { container } = render(
      <MemoryRouter>
        <AdminTopPriorityAlerts
          expiryData={{ hasActiveAlerts: false, summary: { totalAlertBatchesCount: 0 }, items: [] }}
          inventory={{ outOfStockCount: 0, lowStockCount: 0, lowStockList: [] }}
        />
      </MemoryRouter>
    );
    expect(container.firstChild).toBeNull();
  });
});
