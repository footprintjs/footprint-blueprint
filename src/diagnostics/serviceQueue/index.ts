import { readBoundaryRequestReference } from '../requestReference.js';
import type { BoundaryRequestReference } from '../types.js';
import type { ServiceTiming, ServiceTimingReceipt, ServiceTimingSelection } from '../serviceTiming/index.js';

/** Facts from the receiving scheduler at the instant it actually queues this read. */
export interface QueueDecision {
  readonly operation: string;
  readonly requestReference: BoundaryRequestReference;
  readonly decision: 'queued';
  readonly reason: 'workers-busy';
  readonly busyWorkers: number;
  readonly workerLimit: number;
}
export interface QueueObservation extends QueueDecision {
  readonly serviceMs: number;
  readonly queuedMs: number;
  readonly processingMs: number;
}
export interface QueueObserver {
  admit(): void;
  finish(): QueueObservation | undefined;
}
/** Private attachment. Caller and receiver identifiers remain separate until checked. */
export interface ServiceQueueReceipt extends ServiceTimingSelection {
  readonly startedAt: number;
  readonly durationMs: number;
  readonly httpStatus: number;
  readonly observation: QueueObservation;
}
export interface ServiceQueue extends ServiceTiming {
  readonly reason: 'workers-busy';
  readonly busyWorkers: number;
  readonly workerLimit: number;
}

const decisionFields = ['operation', 'requestReference', 'decision', 'reason', 'busyWorkers', 'workerLimit'];
const reportFields = [...decisionFields, 'queuedMs', 'processingMs', 'serviceMs'];

function valid(input: QueueDecision, keys: string[]) {
  return input && !Array.isArray(input) && Object.keys(input).length === keys.length
    && keys.every(key => Object.hasOwn(input, key))
    && input.decision === 'queued' && input.reason === 'workers-busy'
    && Number.isSafeInteger(input.workerLimit) && input.workerLimit > 0 && input.workerLimit === input.busyWorkers
    && typeof input.operation === 'string' && input.operation.length > 0 && input.operation.length <= 1024
    && !/[\p{C}\s]/u.test(input.operation);
}

/** Only called after plain-data validation. Never enqueue, allocate, await, or cancel work. */
export function observeQueue(input: QueueDecision, now: () => number): QueueObserver | undefined {
  if (!valid(input, decisionFields)) return;
  const requestReference = readBoundaryRequestReference(input.requestReference);
  if (!requestReference) return;
  const { operation, workerLimit, busyWorkers } = input;
  const start = now();
  if (!Number.isFinite(start) || start < 0 || start > Number.MAX_SAFE_INTEGER) return;
  let state: 'waiting' | 'reading' | 'closed' = 'waiting';
  let received = start;
  return Object.freeze({
    admit() {
      const waiting = state === 'waiting';
      state = 'closed';
      if (!waiting) return;
      try {
        received = now();
        if (Number.isFinite(received) && Math.floor(received) > Math.floor(start)) state = 'reading';
      } catch { /* No measurement available. */ }
    },
    finish(): QueueObservation | undefined {
      const reading = state === 'reading';
      state = 'closed';
      if (!reading) return;
      try {
        const end = now();
        if (!Number.isFinite(end) || end < received || end > Number.MAX_SAFE_INTEGER) return;
        return Object.freeze({ operation, requestReference, decision: 'queued', reason: 'workers-busy',
          busyWorkers, workerLimit, queuedMs: Math.floor(received) - Math.floor(start),
          processingMs: Math.floor(end) - Math.floor(received), serviceMs: Math.floor(end) - Math.floor(start) });
      } catch { return; }
    },
  });
}

export function projectQueue(receipt: ServiceQueueReceipt,
  check: (timing: ServiceTimingReceipt) => ServiceTiming | undefined): ServiceQueue | undefined {
  if (!receipt || !Object.hasOwn(receipt, 'observation') || Object.hasOwn(receipt, 'version')) return;
  const { observation, ...transport } = receipt;
  if (!valid(observation, reportFields) || observation.operation !== transport.operation || !(observation.queuedMs > 0)) return;
  const { requestReference, serviceMs, queuedMs, processingMs, busyWorkers, workerLimit } = observation;
  if (Object.keys(transport).length !== 12) return;
  const timing = check({ ...transport, version: 1, requestReference, serviceMs, queuedMs, processingMs });
  return timing && Object.freeze({ ...timing, reason: 'workers-busy', workerLimit, busyWorkers });
}
