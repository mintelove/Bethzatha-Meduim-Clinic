import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ClinicLoadingAnimation } from '../components/common/ClinicLoadingAnimation';
import GlassTable from '../components/glass/GlassTable';

describe('ClinicLoadingAnimation & GlassTable loading integration', () => {
  it('renders official clinic logo inside circular orbital ring for all variants', () => {
    const variants = ['full', 'page', 'modal', 'inline', 'sm'];
    for (const v of variants) {
      const { unmount } = render(
        <ClinicLoadingAnimation variant={v} label={`Loading ${v} view...`} />
      );
      const root = screen.getByTestId('clinic-loading-animation');
      expect(root).toHaveAttribute('data-variant', v);
      expect(root).toHaveAttribute('role', 'status');
      expect(root.querySelector('img[src="/assets/logo/official-clinic-logo.png"]')).toBeTruthy();
      expect(root.querySelector('.clinic-loader__arc')).toBeTruthy();
      expect(root.querySelector('.bmc-logo-trace-svg')).toBeTruthy();
      expect(screen.getByText(`Loading ${v} view`)).toBeInTheDocument();
      unmount();
    }
  });

  it('renders styled error state with working Retry button when error prop is provided', () => {
    const onRetry = vi.fn();
    render(
      <ClinicLoadingAnimation
        variant="page"
        error="Network timeout while loading lab queue"
        onRetry={onRetry}
      />
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Network timeout while loading lab queue/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('GlassTable automatically upgrades plain "Loading..." emptyMessage into ClinicLoadingAnimation', () => {
    const columns = [
      { key: 'id', header: 'Request #' },
      { key: 'patient', header: 'Patient' },
    ];
    const { rerender } = render(
      <GlassTable
        columns={columns}
        rows={[]}
        emptyMessage="Loading active investigation requests..."
      />
    );
    expect(screen.getByTestId('clinic-loading-animation')).toBeInTheDocument();
    expect(screen.getByText('Loading active investigation requests')).toBeInTheDocument();

    // Once finished loading with 0 rows, shows normal empty message (no loader)
    rerender(
      <GlassTable
        columns={columns}
        rows={[]}
        emptyMessage="No active investigation requests match your filters."
      />
    );
    expect(screen.queryByTestId('clinic-loading-animation')).not.toBeInTheDocument();
    expect(screen.getByText('No active investigation requests match your filters.')).toBeInTheDocument();
  });

  it('GlassTable supports explicit loading and error/retry props', () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <GlassTable
        columns={[{ key: 'name', header: 'Name' }]}
        rows={[]}
        loading
        loadingLabel="Loading clinic stock"
      />
    );
    expect(screen.getByTestId('clinic-loading-animation')).toBeInTheDocument();
    expect(screen.getByText('Loading clinic stock')).toBeInTheDocument();

    rerender(
      <GlassTable
        columns={[{ key: 'name', header: 'Name' }]}
        rows={[]}
        error="Failed to load stock"
        onRetry={onRetry}
      />
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('applies cl-mobile-scroll-lock ONLY for full-page loaders and removes it on unmount', () => {
    const { unmount: unmountInline } = render(
      <ClinicLoadingAnimation variant="inline" label="Inline loading" />
    );
    expect(document.documentElement.classList.contains('cl-mobile-scroll-lock')).toBe(false);
    expect(document.body.classList.contains('cl-mobile-scroll-lock')).toBe(false);
    unmountInline();

    const { unmount: unmountFull } = render(
      <ClinicLoadingAnimation variant="full" label="Preparing workspace" />
    );
    expect(document.documentElement.classList.contains('cl-mobile-scroll-lock')).toBe(true);
    expect(document.body.classList.contains('cl-mobile-scroll-lock')).toBe(true);
    unmountFull();

    expect(document.documentElement.classList.contains('cl-mobile-scroll-lock')).toBe(false);
    expect(document.body.classList.contains('cl-mobile-scroll-lock')).toBe(false);
  });

  it('GlassTable renders loader inside viewport-centered sticky container outside overflowing table body', () => {
    const { container } = render(
      <GlassTable
        columns={[
          { key: 'a', header: 'Col A' },
          { key: 'b', header: 'Col B' },
          { key: 'c', header: 'Col C' },
        ]}
        rows={[]}
        loading
        loadingLabel="Loading laboratory queue"
      />
    );
    const wrap = container.querySelector('.glass-table-wrap__loader');
    expect(wrap).toBeTruthy();
    expect(wrap.closest('tbody')).toBeNull();
    expect(wrap.querySelector('[data-testid="clinic-loading-animation"]')).toBeTruthy();
  });
});
