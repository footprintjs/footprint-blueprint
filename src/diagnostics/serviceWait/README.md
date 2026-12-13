# Reading a recorded service wait

`captureServiceWait(recording, match)` accepts one read with two complete transport observations. The component that owns the timer supplies the deadline decision, the configured wait, and the times it opened and stopped the wait. The reader checks those facts against the stored recording and returns a private `ServiceWaitWitness`. Keep it with the original application record.

The first attempt must report a 504. A second attempt in the same series must report a 2xx response. The logical call must succeed. Its target is the operation or a single adapter label followed by a dot and the operation. The first native observation may say `stop` even when the adapter later reports a retry. The walk makes no claim about the adapter's retry policy, the cause of the delay, or any external effect.

After an authorized `readStoredCapture` returns an acknowledged history, pass `result.history` and the private witness to `readServiceWalk`. The reader checks the root run, failed visit, commit position and native attempts again. The host owns storage verification and the application identity checks. Keep the original timer observation available to compare with the witness. Native attempts alone cannot authenticate the host's timer decision or HTTP statuses.

The returned `ServiceWalk` contains the configured `waitMs` and four elapsed times in milliseconds from the first transport start. Its links distinguish choosing the deadline, stopping the wait, retrying the read and receiving that retry's reply. A late reply leaves the earlier decision intact. Missing, incomplete, contradictory or unsupported records yield `undefined`. Leave the explanation unavailable in that case.
