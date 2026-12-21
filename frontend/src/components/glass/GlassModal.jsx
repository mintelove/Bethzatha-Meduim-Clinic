import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import GlassButton from './GlassButton';

export default function GlassModal({
  isOpen,
  onClose,
  title,
  children,
  footer = null,
  closeLabel = 'Close',
  size = 'md',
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

  const sizeClass = size === 'lg' ? 'glass-modal--lg' : size === 'xl' ? 'glass-modal--xl' : '';

  const modalNode = (
    <div
      className="glass-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <div className={`glass-surface-elevated glass-modal ${sizeClass}`.trim()}>
        <div className="glass-modal__header">
          <h2 style={{ fontSize: '1.15rem', fontWeight: 700 }}>{title}</h2>
          {onClose && (
            <GlassButton
              variant="ghost"
              size="sm"
              onClick={onClose}
              aria-label={closeLabel}
            >
              <X size={18} />
            </GlassButton>
          )}
        </div>
        <div>{children}</div>
        {footer && (
          <div style={{ marginTop: '1.25rem', display: 'flex', justifyContent: 'flex-end', gap: '0.65rem', flexWrap: 'wrap' }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
