# Explaining a wait for a worker

An owned scheduler can report why a particular read waited. At its real enqueue decision, record the service request reference, operation, reason, busy worker count and worker limit. Record the point when a worker admits the request, then completion. The observer uses one monotonic clock. It never controls the queue or starts another request.

```ts
import { beginServiceQueue, readServiceQueue } from 'footprint-blueprint/diagnostics';

// Inside the actual branch that puts this request in line because all slots are taken.
const watch = beginServiceQueue({
  operation, requestReference, decision: 'queued', reason: 'workers-busy', busyWorkers, workerLimit,
});
// The scheduler calls admit at grant time, immediately before it releases the waiter.
await waitForWorker({ onGrant: () => watch?.admit() });
const response = await readResource();
const observation = watch?.finish();
```

Use a request reference issued for that particular send and independently observed on the caller's completed response. Keep the observation in the receiving service's private record. The host authenticates the receiver, matches within the authorized account, request, time and operation, and attaches the caller's original coordinates to each matching observation. All matching records must be supplied. Never replace the receiver's reference with one from the caller. Do not expose private request references to users or assistants.

```ts
const receipts = matched.map(observation => ({
  ...originalSelection, startedAt, durationMs, httpStatus, observation,
}));
const queue = readServiceQueue(savedRecording, selected, receipts);
```

The selection uses the same store, flow, run, stage, operation, target, source, parent and physical attempt as `readServiceTiming`. This version supports completed root reads with full attempt accounting. The clock must advance by a measurable millisecond before admission. A missing or repeated phase, local block, zero wait, mismatched timing, incomplete response, missing decision or ambiguous match gives no explanation. Keep the original timeline and show the reason as unknown.

A successful match supplies only counts, a reason and durations. The counts establish what the scheduler reported when this request entered the queue. They cannot distinguish a surge of arrivals from a slow worker or a reduced limit. A gap outside the measured phases has no assigned cause. A supplier request ID by itself is insufficient. Hosts own authorization, authenticity, retention, and protection against changes to stored evidence. The reader cannot detect coordinated rewrites of all trusted inputs.

## What was occupying the workers?

Use one `createServiceCapacityMonitor` per authorized receiver pool, tenant, operation and capacity policy. Start it before serving requests on an empty pool. Track all arrivals, slot grants and releases, including calls that do not queue. The monitor observes the scheduler. The scheduler alone reserves slots and performs I/O.

```ts
import { createServiceCapacityMonitor } from 'footprint-blueprint/diagnostics';

const pool = createServiceCapacityMonitor({
  operation: 'inventory.lookup', workerLimit: 4,
  windowMs: 10_000, minimumCustomers: 8, limitMs: 400,
});
```

Instrument the scheduler's existing lifecycle. Pass a short-lived, opaque customer key from the trusted host, stable across retries in the comparison period. Never pass names, email addresses or credentials. Use 1–96 ASCII letters, digits, underscores, periods or hyphens. An absent key makes the affected comparison unavailable.

```ts
const visit = pool?.arrive(customerKey);
// Only if the scheduler actually enqueues this request due to full occupancy,
// before any await or other arrival, and with the same decision as beginServiceQueue.
const snapshot = decision?.decision === 'queued' ? visit?.atQueue(decision) : undefined;
// Save snapshot privately alongside the original observation if both exist.

// At the actual slot grant, including immediate grants.
visit?.admit();
try {
  // Wrap only the time the worker holds a slot awaiting this dependency.
  const settle = visit?.waitForReply();
  try { return await readDependency(); }
  finally { settle?.(); }
} finally {
  visit?.finish(); // Also release the slot separately through the scheduler.
}
```

For a cancelled visit, call `finish()` without a grant. One worker can have one awaited call at a time. Stop tracking the wait at settlement, even on error. For fan-out without one unambiguous wait, omit that timing. Authorization, origin, request-reference uniqueness and completeness are host responsibilities. The monitor cannot detect omitted arrivals or fabricated keys. Never join using only a timestamp.

Pass all matching private receiver snapshots as the fourth argument to `readServiceQueue(savedRecording, selection, receipts, snapshots)`. An absent, ambiguous, malformed or unrelated snapshot cannot erase an otherwise valid queue result. Read the optional `capacity` field.

| Signal | Recorded basis at enqueue |
| --- | --- |
| `customer-burst` | The distinct customer count in the most recent window including this arrival reached the configured minimum and at least doubled the count in the preceding equal window. All current slot holders also arrived in that recent window, each for a distinct customer different from this arrival. |
| `slow-downstream` | At least one actual slot holder was awaiting a reply past the chosen target, measured in complete milliseconds. The count and longest elapsed wait concern still-pending calls. |
| `both` | Both measurements qualify on this enqueue. |
| Absent | There was no supported signal. Keep the cause of occupancy unknown. |

Neither signal excludes the other. A burst describes the observed interval. It does not establish sustained demand or insufficient capacity. A pending call can include transport and scheduling time. It does not establish slow processing inside another service. Use that service's own linked evidence to investigate further.

The window ranges are `(now − 2W, now − W]` and `(now − W, now]`. A full two-window history is required. A fixed 4,096-entry ring bounds arrival storage. If it overwrites a still-relevant arrival, demand is unavailable until coverage resumes. Live reply measurement remains independent. Active slots are capped at 4,096. Windows and reply targets are positive integer milliseconds up to one day. The minimum count is between 2 and 4,096. The queue snapshot examines at most the current ring and active slots. The monitor never starts a background task.

Keys remain in memory until overwritten or cleared. Call `close()` on idle retirement, missed events, scope changes or clock resets. Discard old tickets and start a fresh monitor on an empty pool. An invalid clock, overlapping waits or an impossible slot lifecycle retires observation. No request IDs or customer keys appear in the capacity projection.
