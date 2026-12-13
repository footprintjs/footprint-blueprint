import type { FailureNativeAttempt, FailureNativeNode, FailureNativeSnapshot } from '../types.js';
import type { ServiceWaitMatch, ServiceWaitWitness } from './types.js';

type Root = {
  runId: string;
  logAddress: { logRunId: string; drillPath: readonly unknown[] };
  commits: { from: number; to: number };
};

type History = FailureNativeSnapshot & {
  capture: Root & { version: number; scope: string; boundary: {
    status: string; failure: { stage: { runId: string; runtimeStageId: string } };
  } };
  receipt: Root & { version: number; durability: string; digest: string };
};

function sameRoot(part: Root, snapshot: FailureNativeSnapshot): boolean {
  return part.runId === snapshot.runId && part.logAddress.logRunId === snapshot.runId
    && Array.isArray(part.logAddress.drillPath) && part.logAddress.drillPath.length === 0
    && part.commits.from === 0 && part.commits.to === snapshot.commitLog.length;
}

/** Only the host can authorize the history and verify its storage receipt. These are identity checks. */
export function failedVisit(snapshot: FailureNativeSnapshot, runtimeStageId: string, reopened: boolean): boolean {
  const { capture, receipt, subflowResults } = snapshot as History;
  // This witness has no mount path. Never select among nested logs using the root's stage ID.
  if (subflowResults !== undefined && (!subflowResults || typeof subflowResults !== 'object'
    || Array.isArray(subflowResults) || Object.keys(subflowResults).length !== 0)) return false;
  if (reopened && (receipt.version !== 1 || receipt.durability !== 'durable' || !sameRoot(receipt, snapshot)
    || typeof receipt.digest !== 'string' || !/^[a-f0-9]{64}$/.test(receipt.digest))) return false;
  // A redacted attempt snapshot can predate capture metadata. The reopened history must always have it.
  if (!reopened && !Object.hasOwn(snapshot, 'capture')) return true;
  const boundary = capture.boundary;
  return capture.version === 2 && capture.scope === 'root-log' && sameRoot(capture, snapshot)
    && boundary.status === 'failed' && boundary.failure.stage.runId === snapshot.runId
    && boundary.failure.stage.runtimeStageId === runtimeStageId;
}

const millis = (value: number) => Number.isSafeInteger(value) && value >= 0;

function answered(attempt: FailureNativeAttempt): boolean {
  return attempt.outcome === 'ok' && attempt.next === 'done' && (attempt.reason === 'answered' || attempt.reason === 'succeeded')
    && attempt.category === undefined && !Object.hasOwn(attempt, 'error');
}

/** The native decision on an observed report describes the engine interpretation only. The timer
 * decision is supplied independently. A 504, a retry or a successful parent cannot substitute for it. */
export function bindVisit(snapshot: FailureNativeSnapshot, node: FailureNativeNode | undefined,
  match: ServiceWaitMatch, replyStatus: number): ServiceWaitWitness | undefined {
  const { runtimeStageId, parentAttemptId, operation, source, decision, openedAt, stoppedAt, waitMs } = match;
  if (!node || node.attempts?.length !== 3 || !Object.hasOwn(snapshot, 'runId')
    || typeof snapshot.runId !== 'string' || !snapshot.runId || decision !== 'deadline'
    || typeof operation !== 'string' || !operation || typeof source !== 'string' || !source
    || !Number.isInteger(replyStatus) || replyStatus < 200 || replyStatus >= 300) return;
  const [first, retry, call] = node.attempts;
  if (!first || !retry || !call || first.kind !== 'observed' || retry.kind !== 'observed' || call.kind !== 'call'
    || first.attempt !== 1 || retry.attempt !== 2 || first.series !== retry.series
    || first.of !== retry.of || first.source !== source || retry.source !== source
    || call.attempt !== 1 || `${call.series}@${call.attempt}` !== parentAttemptId
    || !answered(call) || !answered(retry)
    || (first.outcome !== 'failed' && first.outcome !== 'timeout')
    || node.attempts.some(attempt => attempt.effect !== undefined || attempt.target !== call.target || !millis(attempt.durationMs))) return;
  const target = call.target;
  // This narrow reader supports operations carried verbatim by the target, optionally under one adapter label.
  if (typeof target !== 'string' || (target !== operation && target.slice(target.indexOf('.') + 1) !== operation)) return;
  const startedAt = first.startedAt, timeoutAt = startedAt + first.durationMs;
  const retryAt = retry.startedAt, repliedAt = retryAt + retry.durationMs;
  const callEndedAt = call.startedAt + call.durationMs;
  if (![call.startedAt, startedAt, openedAt, waitMs, openedAt + waitMs, stoppedAt, timeoutAt, retryAt, repliedAt, callEndedAt].every(millis)
    || waitMs === 0 || call.startedAt > startedAt || startedAt > openedAt || openedAt + waitMs > stoppedAt
    || stoppedAt > timeoutAt || timeoutAt > retryAt || retryAt >= repliedAt || repliedAt > callEndedAt) return;

  let commitIdx = -1;
  for (const [index, entry] of snapshot.commitLog.entries()) {
    const commit = entry as { runtimeStageId?: string; idx?: number };
    if (commit.runtimeStageId !== runtimeStageId) continue;
    if (commitIdx !== -1 || (commit.idx !== undefined && commit.idx !== index)) return;
    commitIdx = index;
  }
  if (commitIdx === -1) return;
  return Object.freeze({ version: 1, runId: snapshot.runId, commitIdx, runtimeStageId, parentAttemptId, operation,
    source, decision, openedAt, stoppedAt, waitMs, nativeTarget: target, observedSeries: first.series,
    callStartedAt: call.startedAt, callEndedAt, startedAt, timeoutAt, retryAt, repliedAt,
    timeoutStatus: 504, replyStatus, timeoutOutcome: first.outcome });
}
