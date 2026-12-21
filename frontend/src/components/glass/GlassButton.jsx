import { Loader2 } from 'lucide-react';

export default function GlassButton({
  children,
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  loading = false,
  leftIcon = null,
  rightIcon = null,
  className = '',
  type = 'button',
  disabled = false,
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`glass-btn glass-btn--${variant} ${
        size === 'sm' ? 'glass-btn--sm' : ''
      } ${fullWidth ? 'glass-btn--full' : ''} ${className}`.trim()}
      {...props}
    >
      {loading ? <Loader2 size={17} className="spin" /> : leftIcon}
      <span>{children}</span>
      {!loading ? rightIcon : null}
    </button>
  );
}
