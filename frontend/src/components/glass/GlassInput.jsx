import { forwardRef, useId } from 'react';
import { Search } from 'lucide-react';

const SEARCH_HINT = /(search|filter by|name, amharic|card id \(|\(bmc-|ፈልግ|ይፈልጉ)/i;

function detectSearch(props, leftIcon, label) {
  if (props['data-search'] === false) return false;
  if (props['data-search'] === true || props.type === 'search' || props.role === 'searchbox') return true;
  const iconName = leftIcon?.type?.displayName || leftIcon?.type?.name || '';
  if (/search/i.test(iconName)) return true;
  const text = `${props.placeholder || ''} ${typeof label === 'string' ? label : ''} ${props['aria-label'] || ''}`;
  return SEARCH_HINT.test(text);
}

const GlassInput = forwardRef(function GlassInput(
  {
    label,
    error,
    leftIcon = null,
    rightAction = null,
    className = '',
    id,
    ...props
  },
  ref
) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const isSearch = detectSearch(props, leftIcon, label);
  const resolvedLeftIcon = leftIcon || (isSearch ? <Search size={15} /> : null);
  const { ['data-search']: _ignoredSearchFlag, ...inputProps } = props;

  return (
    <div className={`glass-field ${isSearch ? 'glass-field--search' : ''}`.trim()}>
      {label && (
        <label htmlFor={inputId} className="glass-field__label">
          {label}
        </label>
      )}
      <div className="glass-field__control-wrap">
        {resolvedLeftIcon && <span className="glass-field__icon-left">{resolvedLeftIcon}</span>}
        <input
          ref={ref}
          id={inputId}
          className={`glass-input ${resolvedLeftIcon ? 'glass-input--with-left' : ''} ${
            rightAction ? 'glass-input--with-right' : ''
          } ${isSearch ? 'glass-input--search' : ''} ${error ? 'glass-input--error' : ''} ${className}`
            .replace(/\s+/g, ' ')
            .trim()}
          aria-invalid={Boolean(error)}
          {...inputProps}
        />
        {rightAction}
      </div>
      {error && (
        <span className="glass-field__error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
});

export default GlassInput;
