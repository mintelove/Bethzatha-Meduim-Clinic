import { ClinicLoadingAnimation } from '../common/ClinicLoadingAnimation';

const isLoadingText = (val) =>
  typeof val === 'string' && /^(loading\b|searching\b|preparing\b|በመጫን ላይ)/i.test(val.trim());

export default function GlassTable({
  columns = [],
  rows = [],
  emptyMessage = 'No records available.',
  rowKey = 'id',
  loading = false,
  loadingLabel = '',
  loadingVariant = 'modal',
  error = null,
  onRetry = null,
}) {
  const showLoader =
    Boolean(loading) || (rows.length === 0 && !error && isLoadingText(emptyMessage));
  const resolvedLabel =
    loadingLabel || (isLoadingText(emptyMessage) ? emptyMessage : 'Loading records');

  const hasLoaderOrError = (error && rows.length === 0) || (showLoader && rows.length === 0);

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
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              rows.map((row, idx) => (
                <tr key={row[rowKey] ?? idx}>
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
