import { AlertCircle, CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';
import GlassButton from './GlassButton';

const ICON_MAP = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: AlertCircle,
};

export default function GlassNotification({
  type = 'info',
  title,
  message,
  action = null,
  onDismiss,
  className = '',
}) {
  const Icon = ICON_MAP[type] || Info;

  return (
    <div
      className={`glass-surface glass-notification glass-notification--${type} ${className}`.trim()}
      role="status"
    >
      <Icon size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
      <div style={{ flex: 1 }}>
        {title && <div style={{ fontWeight: 700, marginBottom: '0.18rem' }}>{title}</div>}
        {message && <div style={{ color: 'var(--text-secondary)', fontSize: '0.86rem' }}>{message}</div>}
      </div>
      {action && (
        <GlassButton size="sm" variant="secondary" onClick={action.onClick}>
          {action.label}
        </GlassButton>
      )}
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--text-muted)',
            cursor: 'pointer',
            padding: '0.15rem',
          }}
          aria-label="Dismiss"
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
}
