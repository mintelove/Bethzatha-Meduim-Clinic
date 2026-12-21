import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n';
import BackupsPage from '../pages/admin/BackupsPage';
import { adminService } from '../services/admin.service';

vi.mock('../services/admin.service', () => ({
  adminService: {
    listBackups: vi.fn(),
  },
}));

describe('Phase 9 Frontend: Backups & Verified Restoration Console', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders BackupsPage with backup schedule policy and verified snapshot status', async () => {
    adminService.listBackups.mockResolvedValue({
      policy: {
        schedule: 'Daily 02:00 EAT',
        retentionCount: 30,
        storageLocation: 'Encrypted Atlas + Restricted backend/backups/',
      },
      backups: [
        {
          _id: 'b1',
          backupNumber: 'BKP-20261210-0001',
          fileName: 'BKP-20261210-0001.json.gz',
          totalDocuments: 84,
          sizeBytes: 12288,
          sha256: 'abc123def4567890',
          status: 'VERIFIED_RESTORABLE',
          createdAt: new Date().toISOString(),
        },
      ],
    });

    render(
      <MemoryRouter>
        <BackupsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('BKP-20261210-0001')).toBeInTheDocument();
    });
    expect(screen.getByText('VERIFIED_RESTORABLE')).toBeInTheDocument();
    expect(screen.getByText('Verify Restore')).toBeInTheDocument();
  });
});
