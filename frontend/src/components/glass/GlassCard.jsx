export default function GlassCard({
  children,
  interactive = false,
  className = '',
  as: Component = 'div',
  onClick,
  onKeyDown,
  role,
  tabIndex,
  ...props
}) {
  const isClickable = interactive || typeof onClick === 'function';
  const handleKeyDown = (e) => {
    if (onKeyDown) onKeyDown(e);
    if (isClickable && onClick && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onClick(e);
    }
  };
  return (
    <Component
      className={`glass-surface glass-card ${
        isClickable ? 'glass-card--interactive' : ''
      } ${className}`.trim()}
      onClick={onClick}
      onKeyDown={isClickable ? handleKeyDown : onKeyDown}
      role={isClickable ? role || 'button' : role}
      tabIndex={isClickable ? tabIndex ?? 0 : tabIndex}
      {...props}
    >
      {children}
    </Component>
  );
}
