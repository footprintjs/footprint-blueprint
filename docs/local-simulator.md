# Local service simulation

Register a small list of operations at startup, then provide the frozen public catalog to the practice screen. The caller sends only a case ID. A fresh flowchart checks the registry, admits one case or refuses it, and invokes the registered local port once. Each run owns its result. A busy simulator refuses a second request until that run settles.

The intended fault is a test input. Only actual response observations from a separately bound run can support a finding. Never hand a case label, expected status, simulated payment outcome or raw provider error to the Why reader. A failed write may already have reached the service.

The host owns isolation. Use synthetic stores, loopback only and vetted in-process adapters. This helper does not sandbox a callback. Exclude the route and module from production. Operator-facing labels are public and must contain no private data.

Define each fault as a plain record of enumerable string keys with string, boolean or finite number values. The registry snapshots the fields once. It rejects class instances, arrays, nested objects, hidden fields, symbols and accessors. Use trusted plain data only. A JavaScript proxy can still intercept inspection.

## A local example

```ts
import { createSimulator } from 'footprint-blueprint/testing/simulator';

const sample = createSimulator(
  { unavailable: { status: 503 } },
  [{
    category: 'infrastructure',
    service: 'Inventory',
    api: 'Read item',
    cases: [{
      id: 'inventory-unavailable',
      fault: 'unavailable',
      label: 'Service unavailable',
      run: async fault => ({ observedStatus: fault.status }),
    }],
  }],
);
console.log(sample.catalog);
console.log(await sample.run('inventory-unavailable'));
```

This example models a reply entirely in memory. For an application test, route the callback through the real local handler with a disposable dependency and record what the handler returns. Keep the menu separate from the resulting evidence.
