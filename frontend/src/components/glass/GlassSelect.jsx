import { useId } from 'react';

export default function GlassSelect({
  label,
  error,
  options = [],
  className = '',
  id,
  ...props
}) {
  const generatedId = useId();
  const selectId = id || generatedId;

  return (
    <div className="glass-field">
      {label && (
        <label htmlFor={selectId} className="glass-field__label">
          {label}
        </label>
      )}
      <select
        id={selectId}
        className={`glass-select ${error ? 'glass-select--error' : ''} ${className}`.trim()}
        aria-invalid={Boolean(error)}
        {...props}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {error && (
        <span className="glass-field__error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
