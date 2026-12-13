# Service capacity

- `index.ts` observes a single receiving pool. One monotonic clock orders arrivals and active, blocking calls. The ring holds up to 4,096 arrivals. Never persist its opaque customer keys.
- `types.ts` defines the observation port and the aggregate receipt.
- `facts.ts` validates the receipt against the admitted queue observation and chooses the supported signal. Neither a deadline nor elapsed queue time is a classification input.
- `__tests__` covers the receiver lifecycle. The service timing integration tests cross the serialization boundary and require the original verified dispatch.

The [capture guide](../../../docs/queue.md) sets out the trust and coverage requirements.
