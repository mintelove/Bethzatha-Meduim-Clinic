import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, X } from 'lucide-react';

const PARTICLE_INDICES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

export default function TransferSuccessOverlay({ notification, isClosing = false, onClose }) {
  useEffect(() => {
    if (!notification || !onClose || typeof window === 'undefined') return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [notification, onClose]);

  if (!notification) return null;

  const titleText = String(notification.title || 'DATA SENT SUCCESSFULLY!').trim();
  const badgeText =
    titleText.toUpperCase() === 'DATA SENT SUCCESSFULLY!'
      ? 'TRANSFER CONFIRMED'
      : 'DATA SENT SUCCESSFULLY!';
  const metaItems = Array.isArray(notification.meta) ? notification.meta.slice(0, 3) : [];
  const durationMs = Number(notification.durationMs) > 0 ? Number(notification.durationMs) : 2600;

  const content = (
    <div
      className={`transfer-success-backdrop${isClosing ? ' is-closing' : ''}`}
      data-testid="transfer-success-overlay"
      role="status"
      aria-live="assertive"
      aria-atomic="true"
      onClick={() => onClose?.()}
    >
      <div
        className={`transfer-success-card${isClosing ? ' is-closing' : ''}`}
        style={{ '--transfer-duration': `${durationMs}ms` }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="transfer-success-particles" aria-hidden="true">
          {PARTICLE_INDICES.map((idx) => (
            <span key={idx} className="transfer-success-particle" />
          ))}
        </div>

        {onClose && (
          <button
            type="button"
            className="transfer-success-close"
            onClick={onClose}
            aria-label="Close success notification"
          >
            <X size={17} />
          </button>
        )}

        <div className="transfer-success-emblem" aria-hidden="true">
          <span className="transfer-success-pulse" />
          <span className="transfer-success-pulse transfer-success-pulse--delay" />
          <div className="transfer-success-circle">
            <svg viewBox="0 0 52 52" className="transfer-success-check-svg">
              <path d="M13 27 L22 36 L40 17" className="transfer-success-check-path" />
            </svg>
          </div>
        </div>

        <div className="transfer-success-kicker">
          <Sparkles size={13} aria-hidden="true" />
          <span>{badgeText}</span>
        </div>

        <h2 className="transfer-success-title">{titleText}</h2>

        {notification.description && (
          <p className="transfer-success-description">{notification.description}</p>
        )}

        {metaItems.length > 0 && (
          <div className="transfer-success-meta">
            {metaItems.map((item) => (
              <span key={`${item.label}:${item.value}`} className="transfer-success-chip">
                <strong>{item.label}:</strong> {item.value}
              </span>
            ))}
          </div>
        )}

        <div className="transfer-success-progress-track" aria-hidden="true">
          <div key={notification.id} className="transfer-success-progress-bar" />
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }
  return content;
}
