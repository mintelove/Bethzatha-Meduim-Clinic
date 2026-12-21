import { useEffect } from 'react';
import { CheckCircle2, AlertTriangle, AlertCircle, Info, X } from 'lucide-react';
import GlassButton from './GlassButton';

const TOAST_ICONS = {
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: AlertCircle,
  info: Info,
};

export default function GlassToast({
  isOpen,
  type = 'success',
  title,
  message,
  details = [],
  durationMs = 5500,
  action = null,
  onClose,
}) {
  useEffect(() => {
    if (!isOpen || !durationMs || !onClose) return undefined;
    const timer = setTimeout(() => onClose(), durationMs);
    return () => clearTimeout(timer);
  }, [isOpen, durationMs, onClose, title, message]);

  if (!isOpen) return null;

  const Icon = TOAST_ICONS[type] || CheckCircle2;

  return (
    <div
      className={`glass-toast glass-toast--${type} glass-surface`}
      role="status"
      aria-live="polite"
    >
      <div className="glass-toast__icon-wrap">
        <Icon size={24} className="glass-toast__icon" />
      </div>

      <div className="glass-toast__body">
        {title && <div className="glass-toast__title">{title}</div>}
        {message && <div className="glass-toast__message">{message}</div>}
        {details.length > 0 && (
          <div className="glass-toast__details">
            {details.map((item) => (
              <span key={item.label} className="glass-toast__chip">
                <strong>{item.label}:</strong> {item.value}
              </span>
            ))}
          </div>
        )}
        {action && (
          <div style={{ marginTop: '0.55rem' }}>
            <GlassButton size="sm" variant="secondary" onClick={action.onClick}>
              {action.label}
            </GlassButton>
          </div>
        )}
      </div>

      {onClose && (
        <button
          type="button"
          className="glass-toast__close"
          onClick={onClose}
          aria-label="Dismiss notification"
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
}
