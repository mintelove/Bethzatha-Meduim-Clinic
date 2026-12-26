import { ClinicLoadingAnimation } from '../common/ClinicLoadingAnimation';
import { useIsMobile } from '../../hooks/useIsMobile';

const isLoadingText = (val) =>
  typeof val === 'string' && /^(loading\b|searching\b|preparing\b|በመጫን ላይ)/i.test(val.trim());

const isActionColumn = (col) =>
  col?.key === 'actions' || /^actions?$/i.test(String(col?.header || '').trim());

const isStatusColumn = (col) =>
  ['status', 'isActive', 'paymentStatus', 'workflowStatus', 'admissionStatus', 'reportStatus', 'currentStatus'].includes(
    col?.key
  );

export default function GlassTable({
  columns = [],
  rows = [],
  emptyMessage = 'No records available.',
  emptyText = '',
  rowKey = 'id',
  loading = false,
  loadingLabel = '',
  loadingVariant = 'modal',
  error = null,
  onRetry = null,
  mobileMode = 'cards', // 'cards' | 'scroll'
  mobileBreakpoint = 768,
}) {
  const isMobile = useIsMobile(mobileBreakpoint);
  const resolvedEmpty = emptyText || emptyMessage;
  const showLoader =
    Boolean(loading) || (rows.length === 0 && !error && isLoadingText(resolvedEmpty));
  const resolvedLabel =
    loadingLabel || (isLoadingText(resolvedEmpty) ? resolvedEmpty : 'Loading records');

  const hasLoaderOrError = (error && rows.length === 0) || (showLoader && rows.length === 0);

  // Mobile Card Layout (eliminates horizontal scrolling to reach Edit/Delete/Action buttons)
  if (isMobile && mobileMode === 'cards' && columns.length > 0) {
    const actionCols = columns.filter(isActionColumn);
    const nonActionCols = columns.filter((c) => !isActionColumn(c));
    const statusCol = nonActionCols.find(isStatusColumn) || null;
    const primaryCol = nonActionCols.find((c) => c !== statusCol) || nonActionCols[0] || null;
    const detailCols = nonActionCols.filter((c) => c !== primaryCol && c !== statusCol);

    return (
      <div className="glass-table-mobile-wrap" data-testid="glass-table-mobile-cards">
        {hasLoaderOrError ? (
          <div className="glass-surface glass-table-wrap__loader" style={{ borderRadius: '14px' }}>
            {error && rows.length === 0 ? (
              <ClinicLoadingAnimation variant={loadingVariant} error={error} onRetry={onRetry} />
            ) : (
              <ClinicLoadingAnimation variant={loadingVariant} label={resolvedLabel} />
            )}
          </div>
        ) : rows.length === 0 ? (
          <div
            className="glass-surface"
            style={{
              textAlign: 'center',
              padding: '1.35rem 0.9rem',
              borderRadius: '14px',
              color: 'var(--text-muted)',
              fontSize: '0.84rem',
            }}
          >
            {resolvedEmpty}
          </div>
        ) : (
          <div className="glass-table-mobile-cards">
            {rows.map((row, idx) => (
              <div key={row[rowKey] ?? row._id ?? idx} className="glass-surface glass-table-card">
                {(primaryCol || statusCol) && (
                  <div className="glass-table-card__head">
                    {primaryCol && (
                      <div className="glass-table-card__primary">
                        {primaryCol.header && (
                          <span className="glass-table-card__label">{primaryCol.header}</span>
                        )}
                        <div className="glass-table-card__primary-val">
                          {primaryCol.render ? primaryCol.render(row) : row[primaryCol.key]}
                        </div>
                      </div>
                    )}
                    {statusCol && (
                      <div className="glass-table-card__status">
                        {statusCol.render ? statusCol.render(row) : row[statusCol.key]}
                      </div>
                    )}
                  </div>
                )}

                {detailCols.length > 0 && (
                  <div className="glass-table-card__grid">
                    {detailCols.map((col) => (
                      <div key={col.key} className="glass-table-card__field">
                        <span className="glass-table-card__label">{col.header}</span>
                        <div className="glass-table-card__value">
                          {col.render ? col.render(row) : (row[col.key] ?? '—')}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {actionCols.length > 0 && (
                  <div className="glass-table-card__actions">
                    {actionCols.map((col) => (
                      <div key={col.key} className="glass-table-card__action-group">
                        {col.render ? col.render(row) : row[col.key]}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Desktop & Print Standard Table (unchanged)
  return (
    <div className="glass-surface glass-table-wrap">
      <table className="glass-table">
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key}>{col.header}</th>
            ))}
          </tr>
        </thead>
        {!hasLoaderOrError && (
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length || 1}
                  style={{ textAlign: 'center', padding: '1.75rem', color: 'var(--text-muted)' }}
                >
                  {resolvedEmpty}
                </td>
              </tr>
            ) : (
              rows.map((row, idx) => (
                <tr key={row[rowKey] ?? row._id ?? idx}>
                  {columns.map((col) => (
                    <td key={col.key}>
                      {col.render ? col.render(row) : row[col.key]}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        )}
      </table>
      {hasLoaderOrError && (
        <div className="glass-table-wrap__loader">
          {error && rows.length === 0 ? (
            <ClinicLoadingAnimation
              variant={loadingVariant}
              error={error}
              onRetry={onRetry}
            />
          ) : (
            <ClinicLoadingAnimation
              variant={loadingVariant}
              label={resolvedLabel}
            />
          )}
        </div>
      )}
    </div>
  );
}
