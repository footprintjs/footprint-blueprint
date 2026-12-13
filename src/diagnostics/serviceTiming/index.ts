import { answered, failedObservation, refusedLocally, successful } from '../observedDecision.js';
import type { BoundaryRequestReference, FailureNativeAttempt, FailureRecording } from '../types.js';

/** Host selection from one authorized recording, never a model-supplied lookup. */
export interface ServiceTimingSelection {
  readonly storeId: string;
  readonly flowId: string;
  readonly runId: string;
  readonly runtimeStageId: string;
  readonly operation: string;
  readonly nativeTarget: string;
  readonly source: string;
  readonly parentAttemptId: string;
  readonly attemptId: string;
}

/**
 * Private host attachment to one physical dispatch. The receiver supplies its own request
 * reference and two measured, disjoint intervals. startedAt and durationMs belong to the
 * original transport. Never subtract wall times from clocks on different machines.
 */
export interface ServiceTimingReceipt extends ServiceTimingSelection {
  readonly version: 1;
  readonly requestReference: BoundaryRequestReference;
  readonly startedAt: number;
  readonly durationMs: number;
  readonly httpStatus: number;
  /** Independently measured receive-to-finish interval, including both phases. */
  readonly serviceMs: number;
  readonly queuedMs: number;
  readonly processingMs: number;
}

export interface ServiceTiming {
  readonly attemptMs: number;
  readonly queuedMs: number;
  readonly processingMs: number;
  readonly unattributedMs: number;
}

const keys = ['storeId', 'flowId', 'runId', 'runtimeStageId', 'operation', 'nativeTarget', 'source', 'parentAttemptId', 'attemptId'] as const;
const fields = [...keys, 'version', 'requestReference', 'startedAt', 'durationMs', 'httpStatus', 'serviceMs', 'queuedMs', 'processingMs'];
const exact = (value: unknown, names: readonly string[]) =>
  !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === names.length
  && names.every(key => Object.hasOwn(value, key));
const millis = (n: number) => Number.isSafeInteger(n) && n >= 0;
const same = (ref: BoundaryRequestReference | undefined, target: BoundaryRequestReference) =>
  ref?.namespace === target.namespace && ref?.id === target.id;

type Attempts = ReadonlyMap<string, { record: FailureNativeAttempt }>;

/** Input shape and native row joins have already passed the shared diagnostics admission. */
export function joinServiceTiming(record: FailureRecording, attempts: Attempts,
  selected: ServiceTimingSelection, reports: unknown): ServiceTiming | undefined {
  if (!exact(selected, keys) || !Array.isArray(reports) || reports.length !== 1 || !Object.hasOwn(reports, 0)) return;
  const receipt = reports[0] as ServiceTimingReceipt;
  if (!exact(receipt, fields) || receipt.version !== 1 || !exact(receipt.requestReference, ['namespace', 'id'])
    || !keys.every(key => typeof selected[key] === 'string' && selected[key] === receipt[key])
    || selected.storeId !== record.storeId || selected.runId !== record.runId || selected.flowId !== record.flowId) return;
  const { coverage, diagnostics, boundaryEvidence, physicalEvidence } = record;
  if (!coverage || !physicalEvidence || diagnostics.persistence !== 'stored' || diagnostics.observer !== 'ok'
    || coverage.inFlightCalls !== 0 || coverage.droppedEvents !== 0 || coverage.unboundObservations !== 0
    || coverage.lateReports !== 0 || coverage.omittedObservations !== 0
    || coverage.physicalObservations !== physicalEvidence.length
    || coverage.logicalCalls + coverage.physicalObservations !== boundaryEvidence.length) return;
  // Counts alone cannot establish coverage. Each call needs its own boundary row, and
  // each observation must be represented by a validated physical attachment.
  const bound = new Set(boundaryEvidence.map(item => item.attemptId));
  const observed = new Set(physicalEvidence.map(item => item.attemptId));
  let calls = 0;
  for (const [id, { record: row }] of attempts) {
    if (row.kind === 'call') {
      if (!bound.has(id)) return;
      calls++;
    }
    if (row.kind === 'observed' && !observed.has(id)) return;
  }
  if (calls !== coverage.logicalCalls) return;

  const { attemptId, parentAttemptId, runtimeStageId, operation, nativeTarget, source } = selected;
  const physical = physicalEvidence.find(item => item.attemptId === attemptId);
  const row = boundaryEvidence.find(item => item.attemptId === attemptId);
  const parent = boundaryEvidence.find(item => item.attemptId === parentAttemptId);
  const call = attempts.get(parentAttemptId)?.record;
  const attempt = attempts.get(attemptId)?.record;
  if (!physical?.requestReference || !row || !parent || !call || !attempt || physical.phase !== 'response-complete'
    || physical.parentAttemptId !== parentAttemptId || physical.source !== source || row.runtimeStageId !== runtimeStageId
    || refusedLocally(row) || refusedLocally(parent) || row.outcome !== attempt.outcome || parent.outcome !== call.outcome
    || row.operation !== operation || row.effect !== 'none' || parent.effect !== 'none'
    || (call.outcome === 'ok' && (!answered(call) || !successful(parent) || parent.httpStatus !== undefined))
    || call.effect !== undefined || attempt.effect !== undefined || row.sequence >= parent.sequence
    || call.target !== nativeTarget || (nativeTarget !== operation && nativeTarget.slice(nativeTarget.indexOf('.') + 1) !== operation)
    || !same(physical.requestReference, receipt.requestReference)
    || physicalEvidence.filter(item => same(item.requestReference, receipt.requestReference)).length !== 1) return;
  const { startedAt, durationMs, serviceMs, queuedMs, processingMs, httpStatus } = receipt;
  if (startedAt !== physical.startedAt || durationMs !== physical.durationMs || row.httpStatus !== httpStatus
    || ![startedAt, durationMs, serviceMs, queuedMs, processingMs, startedAt + durationMs, call.startedAt, call.durationMs,
      call.startedAt + call.durationMs].every(millis)
    || startedAt < call.startedAt || startedAt + durationMs > call.startedAt + call.durationMs
    || serviceMs > durationMs || queuedMs > serviceMs || processingMs !== serviceMs - queuedMs) return;
  const success = httpStatus >= 200 && httpStatus < 300 && answered(attempt) && successful(row);
  const failure = httpStatus >= 400 && httpStatus <= 599 && failedObservation(attempt);
  if (!success && !failure) return;
  return Object.freeze({ attemptMs: durationMs, queuedMs, processingMs, unattributedMs: durationMs - serviceMs });
}
