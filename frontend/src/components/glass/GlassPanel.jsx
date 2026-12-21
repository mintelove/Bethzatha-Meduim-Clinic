export default function GlassPanel({
  children,
  elevated = false,
  tier = null, // 'high' | 'moderate' | 'minimal'
  className = '',
  as: Component = 'section',
  ...props
}) {
  const resolvedTier = tier || (elevated ? 'high' : 'moderate');
  const tierClass =
    resolvedTier === 'high'
      ? 'glass-panel--high'
      : resolvedTier === 'minimal'
      ? 'glass-panel--minimal'
      : 'glass-panel--moderate';

  return (
    <Component
      className={`${
        resolvedTier === 'high' ? 'glass-surface-elevated' : 'glass-surface'
      } ${tierClass} glass-panel ${className}`.trim()}
      {...props}
    >
      {children}
    </Component>
  );
}
