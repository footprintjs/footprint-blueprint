# Finding where one service request spent its time

Use `readServiceTiming(recording, selected, receipts)` from `footprint-blueprint/diagnostics` when you own or can verify the receiving service's measurements. The function is a local reader. It makes no requests, stores no data and never starts a retry. It adds no work to a recorder callback.

## Record once

1. The caller records a physical read with `observePhysical`, including a unique request reference, transport start time, duration, completion phase and HTTP status. Preserve the native attempt and the boundary rows.
2. The receiving service measures the interval from receiving the request through finishing its work. Record two adjacent, non-overlapping phases on that service's own clock. Use a monotonic clock and consistent integer millisecond boundaries. A completed queue stage and a completed processing stage can supply these durations. A missing stage end cannot establish zero elapsed time. If the phases overlap, leave gaps, or include unknown work, withhold the report.
3. The host authorizes the selected store, flow, run and exact physical attempt. Retrieve the independently retained service record by its own request reference within the allowed account and time range. Require a unique match. Do not copy the caller's request ID onto an otherwise unlinked report. Attach the original caller coordinates and HTTP facts when admitting the service measurement, then protect this private attachment alongside the recording.

## Read after storage

```ts
import { readServiceTiming, type ServiceTimingSelection, type ServiceTimingReceipt } from 'footprint-blueprint/diagnostics';

function inspect(recording: unknown, selected: ServiceTimingSelection, receipts: readonly ServiceTimingReceipt[]) {
  return readServiceTiming(recording, selected, receipts);
}
```

Supply **all** matching receipts for that selection. A single matching completed read with a 2xx, 4xx or 5xx response returns four durations in milliseconds. For a 900 ms request, a service might report 800 ms queued and 80 ms processing. That leaves 20 ms unattributed. Neither the transport path nor the reason the queue formed follows from this subtraction. The caller's start time stays on its own clock.

Unavailable evidence yields `undefined`. Preserve the original diagnosis, any proven wait or retry, and show the internal split as unknown. This reader supports root recordings with complete boundary accounting. It cannot authenticate the host, recover an omitted request ID, or detect coordinated edits to all trusted inputs. A third party's request ID alone supplies no server timings. Keep all identifiers private.

## Metrics and tests

An aggregate can reveal a slowdown across many calls. Keep observed attempts separate from the enclosing logical calls when calculating latency. The adjacent tests use a virtual clock with real flowchart recorders. They show equal caller timings with different service timings, zero versus missing queue measurements, a single failure without a retry and a separate retry response. These are deterministic checks, not a production benchmark.
