import type { FailureNativeAttempt } from './types.js';

/** Both current and previously stored success labels require a completed, error-free attempt. */
export function answered(attempt: FailureNativeAttempt): boolean {
  return attempt.outcome === 'ok' && attempt.next === 'done' && (attempt.reason === 'answered' || attempt.reason === 'succeeded')
    && attempt.category === undefined && !Object.hasOwn(attempt, 'error');
}

/** The engine interprets an observed failure without a reported maximum as exhausted.
 * This says nothing about whether the external adapter chose to make another request. */
export function failedObservation(attempt: FailureNativeAttempt): attempt is FailureNativeAttempt & {
  readonly kind: 'observed'; readonly outcome: 'failed' | 'timeout';
} {
  if (attempt.kind !== 'observed' || (attempt.outcome !== 'failed' && attempt.outcome !== 'timeout')) return false;
  return attempt.of !== undefined && attempt.attempt < attempt.of
    ? attempt.next === 'retry' && attempt.reason === 'retryable'
    : attempt.next === 'stop' && attempt.reason === 'exhausted';
}
