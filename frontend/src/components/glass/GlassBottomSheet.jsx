import { useEffect } from 'react';
import { X } from 'lucide-react';
import GlassButton from './GlassButton';

/**
 * Responsive Glassmorphism Sheet:
 * - On mobile (<768px), slides up from the bottom edge as a thumb-friendly bottom sheet.
 * - On desktop (>=768px), displays cleanly as a centered frosted dialog/sheet.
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
}) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && onClose) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="glass-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <div
        className="glass-surface-elevated glass-bottom-sheet"
        style={{ '--sheet-max-width': maxWidth }}
      >
        <div className="glass-bottom-sheet__handle" aria-hidden="true" />
        <div className="glass-bottom-sheet__header">
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 style={{ fontSize: '1.08rem', fontWeight: 800, lineHeight: 1.25 }}>{title}</h2>
            {subtitle && (
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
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
}
