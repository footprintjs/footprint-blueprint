import { decideFromFacts } from 'footprintjs';
import { readBoundaryRequestReference } from '../requestReference.js';
import type { QueueObservation } from '../serviceQueue/index.js';
import type { CustomerBurst, SlowReplies, ServiceCapacity, ServiceCapacityReceipt } from './types.js';

export const maxSamples = 4096;
export const maxInterval = 86_400_000;
export const positive = (n: number, ceiling: number) => Number.isSafeInteger(n) && n >= 1 && n <= ceiling;
export function exact(value: unknown, keys: string[]) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Reflect.ownKeys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
}

export function isBurst(b: CustomerBurst, slots: number) {
  return exact(b, ['windowMs','previousCustomers','currentCustomers','minimumCustomers'])
    && positive(b.windowMs, maxInterval) && positive(b.minimumCustomers, maxSamples) && b.minimumCustomers >= 2
    && positive(b.currentCustomers, maxSamples) && Number.isSafeInteger(b.previousCustomers) && b.previousCustomers >= 0
    && b.currentCustomers + b.previousCustomers <= maxSamples
    && b.currentCustomers >= Math.max(b.minimumCustomers, slots + 1, 2 * b.previousCustomers);
}

export function isSlow(s: SlowReplies, slots: number) {
  return exact(s, ['pending', 'longestMs', 'limitMs']) && positive(s.pending, slots) && positive(s.limitMs, maxInterval)
    && positive(s.longestMs, Number.MAX_SAFE_INTEGER) && s.longestMs > s.limitMs;
}

/** Validate the private receiver report after the normal caller-side queue join has succeeded. */
export function projectCapacity(queue: QueueObservation, input: unknown): ServiceCapacity | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype || input.length !== 1
    || !Object.hasOwn(input, 0) || Reflect.ownKeys(input).length !== 2) return;
  const r: ServiceCapacityReceipt = input[0];
  if (!r) return;
  const burst = Object.hasOwn(r, 'burst'), slow = Object.hasOwn(r, 'slow');
  if (!exact(r, ['version', 'operation', 'requestReference', 'workerLimit', ...(burst ? ['burst'] : []), ...(slow ? ['slow'] : [])])
    || r.version !== 1 || r.operation !== queue.operation || r.workerLimit !== queue.workerLimit) return;
  const ref = readBoundaryRequestReference(r.requestReference);
  if (!positive(r.workerLimit, maxSamples) || !ref || ref.namespace !== queue.requestReference.namespace || ref.id !== queue.requestReference.id
    || (burst && !isBurst(r.burst!, r.workerLimit)) || (slow && !isSlow(r.slow!, r.workerLimit))) return;
  // All holders in a burst arrived within this window. Their own waits cannot predate it.
  if (burst && slow && r.slow!.longestMs >= r.burst!.windowMs) return;
  const { branch } = decideFromFacts([
    { when: { burst: { eq: true }, slow: { eq: true } }, then: 'both', label: 'busy-arrivals-and-waits' },
    { when: { burst: { eq: true } }, then: 'customer-burst', label: 'busy-arrivals' },
    { when: { slow: { eq: true } }, then: 'slow-downstream', label: 'busy-waits' },
  ] as const, { burst, slow }, 'unknown');
  if (branch !== 'customer-burst' && branch !== 'slow-downstream' && branch !== 'both') return;
  return Object.freeze({ signal: branch, ...(burst && { burst: Object.freeze({ ...r.burst! }) }),
    ...(slow && { slow: Object.freeze({ ...r.slow! }) }) });
}
