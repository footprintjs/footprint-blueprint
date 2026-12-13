import { readBoundaryRequestReference } from '../requestReference.js';
import type { QueueDecision } from '../serviceQueue/index.js';
import { exact, isBurst, isSlow, maxInterval, maxSamples, positive } from './facts.js';
import type { CapacityPolicy, CapacityTicket, ServiceCapacityMonitor, ServiceCapacityReceipt } from './types.js';
export { projectCapacity } from './facts.js';
export type * from './types.js';

type Arrival = { at: number; key?: string };
type Slot = Arrival & { pending?: number };
const inert: CapacityTicket = Object.freeze({ atQueue: () => undefined, admit() {}, waitForReply: () => undefined, finish() {} });

/** Same monotonic clock, one pool, one operation. Publish only aggregate observations. */
export function monitor(policy: CapacityPolicy, now: () => number, validate: (v: unknown) => void): ServiceCapacityMonitor | undefined {
  if (!exact(policy, ['operation', 'workerLimit', 'windowMs', 'minimumCustomers', 'limitMs'])) return;
  const { operation, workerLimit, windowMs, minimumCustomers, limitMs } = policy;
  if (typeof operation !== 'string' || !operation.length || operation.length > 1024 || /[\p{C}\s]/u.test(operation)
    || !positive(workerLimit, maxSamples) || !positive(windowMs, maxInterval) || !positive(limitMs, maxInterval)
    || !positive(minimumCustomers, maxSamples) || minimumCustomers < 2) return;

  const slots = new Set<Slot>();
  const arrivals: Arrival[] = [];
  // Reuse fixed storage. If an arrival falls out while it is still in range,
  // only the comparison is unavailable, until both windows are covered again.
  let next = 0, overwritten = -Infinity;
  let last = 0, reading = false, closed = false, sequence = 0;
  function close() { closed = true; arrivals.length = 0; slots.clear(); }
  function tick() {
    if (reading || closed) { close(); return; }
    reading = true;
    try {
      const t = now();
      if (closed || !Number.isFinite(t) || t < last || t > Number.MAX_SAFE_INTEGER) { close(); return; }
      last = t;
      sequence++;
      return t;
    } catch { close(); return; } finally { reading = false; }
  }
  const start = tick();
  if (start === undefined) return;
  const started = start;

  function snapshot(at: number, key: string | undefined, input: QueueDecision): ServiceCapacityReceipt | undefined {
    const originalSequence = sequence;
    try {
      validate(input);
      if (slots.size !== workerLimit || !exact(input, ['operation','requestReference','decision','reason','workerLimit','busyWorkers'])
        || input.operation !== operation || input.workerLimit !== workerLimit || input.busyWorkers !== workerLimit
        || input.decision !== 'queued' || input.reason !== 'workers-busy') return;
      const requestReference = readBoundaryRequestReference(input.requestReference);
      if (!requestReference || closed || originalSequence !== sequence) return;
      const split = at - windowMs;
      let complete = !!key && at - started >= 2 * windowMs && overwritten <= at - 2 * windowMs;
      let pending = 0, longestMs = 0;
      const holders = new Set([key]);
      for (const slot of slots) {
        if (!slot.key || slot.at <= split || holders.has(slot.key)) complete = false;
        holders.add(slot.key);
        const elapsed = slot.pending === undefined ? 0 : Math.floor(at - slot.pending);
        if (elapsed > limitMs) { pending++; longestMs = Math.max(longestMs, elapsed); }
      }
      const previous = new Set<string>(), current = new Set<string>();
      if (complete) for (const arrival of arrivals) {
        if (arrival.at <= at - 2 * windowMs) continue;
        if (!arrival.key) { complete = false; break; }
        (arrival.at <= split ? previous : current).add(arrival.key);
      }
      const burst = { previousCustomers: previous.size, currentCustomers: current.size, windowMs, minimumCustomers };
      const slow = { pending, longestMs, limitMs };
      const crowded = complete && isBurst(burst, workerLimit), waiting = isSlow(slow, workerLimit);
      if (!crowded && !waiting) return;
      return Object.freeze({ version: 1, operation, workerLimit, requestReference,
        ...(crowded && { burst: Object.freeze(burst) }), ...(waiting && { slow: Object.freeze(slow) }) });
    } catch { return; }
  }

  function arrive(customerKey?: string): CapacityTicket {
    const at = tick();
    if (at === undefined) return inert;
    const key = typeof customerKey === 'string' && /^[A-Za-z0-9_.-]{1,96}$/.test(customerKey) ? customerKey : undefined;
    const ordinal = sequence;
    const slot: Slot = { at, key };
    if (arrivals[next]) overwritten = arrivals[next]!.at;
    arrivals[next] = { at, key };
    next = (next + 1) % maxSamples;
    let state: 'new' | 'waiting' | 'active' | 'done' = 'new';
    return Object.freeze({
      atQueue(input: QueueDecision) {
        if (state !== 'new' || ordinal !== sequence) return;
        state = 'waiting';
        const t = tick();
        if (t === undefined || t - at >= windowMs) return;
        return snapshot(t, key, input);
      },
      admit() {
        if (tick() === undefined) return;
        if ((state !== 'new' && state !== 'waiting') || slots.size >= workerLimit) return close();
        state = 'active';
        slots.add(slot);
      },
      waitForReply() {
        const opened = tick();
        if (opened === undefined) return;
        if (state !== 'active' || slot.pending !== undefined) { close(); return; }
        slot.pending = opened;
        let ended = false;
        return () => {
          if (tick() === undefined) return;
          if (ended || state !== 'active' || slot.pending !== opened) return close();
          ended = true;
          delete slot.pending;
        };
      },
      finish() {
        if (tick() === undefined) return;
        if (state === 'done' || slot.pending !== undefined) return close();
        state = 'done';
        slots.delete(slot);
        delete slot.key;
      },
    });
  }
  return Object.freeze({ arrive, close });
}
