import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import GlassButton from './GlassButton';

/**
 * Centered Responsive Glassmorphism Dialog:
 * - Portaled directly to document.body so parent transforms/animations never shift centering.
 * - Centered horizontally & vertically on BOTH mobile (320px–768px) and desktop (>768px).
 * - Internal body scrolling only with fixed header & always-accessible Close button.
 */
export default function GlassBottomSheet({
  isOpen,
  onClose,
  title,
  subtitle = '',
  children,
  footer = null,
  closeLabel = 'Close',
  maxWidth = '620px',
  zIndex = null,
}) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && onClose) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const dialogNode = (
    <div
      className="glass-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={zIndex ? { zIndex } : undefined}
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <div
        className="glass-surface-elevated glass-bottom-sheet"
        style={{ '--sheet-max-width': maxWidth }}
      >
        <div className="glass-bottom-sheet__header">
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 800, lineHeight: 1.25, wordBreak: 'break-word' }}>
              {title}
            </h2>
            {subtitle && (
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.2rem', wordBreak: 'break-word' }}>
                {subtitle}
              </div>
            )}
          </div>
          {onClose && (
            <GlassButton
              variant="ghost"
              size="sm"
              onClick={onClose}
              aria-label={closeLabel}
              className="glass-bottom-sheet__close"
            >
              <X size={18} />
            </GlassButton>
          )}
        </div>
        <div className="glass-bottom-sheet__body">{children}</div>
        {footer && <div className="glass-bottom-sheet__footer">{footer}</div>}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(dialogNode, document.body) : dialogNode;
}
