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
          <h2 style={{ fontSize: '1.1rem', fontWeight: 700, minWidth: 0, wordBreak: 'break-word' }}>{title}</h2>
          {onClose && (
            <GlassButton
              variant="ghost"
              size="sm"
              onClick={onClose}
              aria-label={closeLabel}
              style={{ flexShrink: 0 }}
            >
              <X size={18} />
            </GlassButton>
          )}
        </div>
        <div className="glass-modal__body">{children}</div>
        {footer && (
          <div className="glass-modal__footer">
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
