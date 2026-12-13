import { refusedLocally } from '../observedDecision.js';
import type { BoundaryEvidence, FailureDiagnosis, FailureNativeNode, FailureNativeSnapshot, FailureRecording } from '../types.js';
import type { ServiceWaitMatch, ServiceWaitWitness, ServiceWalk } from './types.js';
import { bindVisit, failedVisit } from './visit.js';

const matchKeys = ['runtimeStageId', 'parentAttemptId', 'operation', 'source', 'openedAt', 'stoppedAt', 'waitMs', 'decision'];
const links = Object.freeze(['deadline-selected', 'stopped-on-deadline', 'retry-of', 'reply-to-retry'] as const);

function successful(row: BoundaryEvidence): boolean {
  return row.outcome === 'ok' && row.category === 'ok' && row.code === undefined && row.causedBy === undefined;
}

/** The shared diagnostic reader already checked native identities, unique IDs and sequences, and the
 * physical reports against their native records. Require complete, unambiguous evidence for one read. */
export function captureWait(recording: FailureRecording, diagnosis: FailureDiagnosis, node: FailureNativeNode | undefined,
  match: ServiceWaitMatch): ServiceWaitWitness | undefined {
  const { nativeSnapshot, boundaryEvidence: rows, physicalEvidence: observations, coverage, diagnostics } = recording;
  if (Array.isArray(match) || Object.keys(match).length !== matchKeys.length || matchKeys.some(key => !Object.hasOwn(match, key))
    || !nativeSnapshot || diagnosis.coverage.attemptBinding !== 'complete' || diagnosis.coverage.attemptsTruncated
    || diagnostics.persistence !== 'stored' || diagnostics.observer !== 'ok' || !coverage
    || coverage.logicalCalls !== 1 || coverage.physicalObservations !== 2 || coverage.inFlightCalls !== 0
    || coverage.droppedEvents !== 0 || coverage.unboundObservations !== 0 || coverage.lateReports !== 0
    || coverage.omittedObservations !== 0 || rows.length !== 3 || observations?.length !== 2) return;
  const [first, second, parent] = rows, [attempt, retry] = observations;
  if (!first || !second || !parent || !attempt || !retry || parent.attemptId !== match.parentAttemptId
    || rows.some(row => row.runtimeStageId !== match.runtimeStageId || row.operation !== match.operation || row.effect !== 'none')
    || observations.some((item, i) => item.source !== match.source || item.phase !== 'response-complete'
      || item.parentAttemptId !== parent.attemptId || item.reportedAttempt !== i + 1)
    || first.attemptId !== attempt.attemptId || second.attemptId !== retry.attemptId
    || first.sequence >= second.sequence || second.sequence >= parent.sequence
    || refusedLocally(first) || first.httpStatus !== 504 || (first.outcome !== 'failed' && first.outcome !== 'timeout')
    // The recorder attaches a successful HTTP status to the transport observation alone.
    || !successful(second) || second.httpStatus === undefined || !successful(parent) || parent.httpStatus !== undefined
    || !failedVisit(nativeSnapshot, match.runtimeStageId, false)) return;
  return bindVisit(nativeSnapshot, node, match, second.httpStatus);
}

/** Compare the native coordinates again after persistence. Never return identifiers, labels, absolute
 * timestamps, external effect claims or provider metadata in the display projection. */
export function reopenWait(snapshot: FailureNativeSnapshot, node: FailureNativeNode | undefined,
  witness: ServiceWaitWitness): ServiceWalk | undefined {
  if (Array.isArray(witness) || !failedVisit(snapshot, witness.runtimeStageId, true)) return;
  const expected = bindVisit(snapshot, node, witness, witness.replyStatus);
  if (!expected || Object.keys(expected).length !== Object.keys(witness).length
    || Object.entries(expected).some(([key, value]) => !Object.hasOwn(witness, key) || witness[key as keyof ServiceWaitWitness] !== value)) return;
  const { startedAt, stoppedAt, timeoutAt, retryAt, repliedAt, waitMs } = expected;
  return Object.freeze({ version: 1, waitMs, stoppedMs: stoppedAt - startedAt, timeoutMs: timeoutAt - startedAt,
    retryMs: retryAt - startedAt, replyMs: repliedAt - startedAt, links });
}
