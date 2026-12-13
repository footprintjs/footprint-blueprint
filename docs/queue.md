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
