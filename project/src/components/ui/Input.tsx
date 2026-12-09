import { forwardRef, type InputHTMLAttributes } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
  id: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, hint, id, className = '', ...rest }, ref) => {
    const errorId = `${id}-error`;
    const hintId = `${id}-hint`;
    return (
      <div className={className}>
        <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink">
          {label}
        </label>
        <input
          ref={ref}
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : hint ? hintId : undefined}
          className={`block w-full rounded-lg border bg-forest-900 px-3 py-2 text-sm text-ink placeholder:text-ink-faint transition-colors duration-150 ${
            error ? 'border-error/60 focus:border-error' : 'border-forest-700 focus:border-lilac-300'
          } focus:outline-none focus:ring-2 focus:ring-lilac-300/40`}
          {...rest}
        />
        {hint && !error && (
          <p id={hintId} className="mt-1.5 text-xs text-ink-faint">
            {hint}
          </p>
        )}
        {error && (
          <p id={errorId} role="alert" className="mt-1.5 text-xs text-error">
            {error}
          </p>
        )}
      </div>
    );
  },
);
Input.displayName = 'Input';
