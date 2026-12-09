import { ApiError } from '@/api/errors';
import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';

/** Maps a normalized API error onto React Hook Form field errors.
 * Backend 422 details arrive as `fieldErrors`; 409 (e.g. email already
 * registered) is placed on the conflicting field. Unknown fields fall
 * back to the form-level error. */
export function applyApiErrorToForm<TValues extends FieldValues>(
  err: unknown,
  setError: UseFormSetError<TValues>,
  setRoot: (message: string) => void,
  knownFields: readonly Path<TValues>[],
  fallbackField?: Path<TValues>,
): void {
  if (err instanceof ApiError) {
    if (err.fieldErrors) {
      let applied = false;
      for (const [field, message] of Object.entries(err.fieldErrors)) {
        const key = field as Path<TValues>;
        if (knownFields.includes(key)) {
          setError(key, { message }, { shouldFocus: key === fallbackField });
          applied = true;
        }
      }
      if (applied) return;
    }
    if (fallbackField && (err.status === 409 || err.status === 422)) {
      setError(fallbackField, { message: err.message }, { shouldFocus: true });
      return;
    }
    setRoot(err.isRateLimited && err.retryAfterSeconds
      ? `${err.message} You can try again in ${err.retryAfterSeconds}s.`
      : err.message);
    return;
  }
  setRoot('Unexpected error. Please try again.');
}
