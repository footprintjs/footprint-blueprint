# Service queue

This module observes one enqueue, admission and finish on the receiver. It validates the reason and delegates the original transport join to the service timing reader through the diagnostics facade. The observer never schedules or retries work. See [the public capture guide](../../../docs/queue.md).
