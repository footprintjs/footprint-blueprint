import { FlowChartExecutor } from 'footprintjs';
import { simulatorChart } from './chart.js';
import { register } from './registry.js';
import type { Operation, Run, Simulator } from './types.js';
export type { Operation, SimulationChoice, Simulator } from './types.js';

/** Local testing only. No network sandbox is provided for the application's trusted callbacks. */
export function createSimulator<F extends Record<string, object>, T>(
  faults: F, operations: readonly Operation<F, T>[],
): Simulator<T> {
  const { catalog, ports } = register(faults, operations);
  let busy = false;
  return Object.freeze({
    catalog,
    async run(id: unknown): Promise<T> {
      if (busy) throw new Error('Simulator busy');
      busy = true;
      try {
        const context: Run<T> = { port: typeof id === 'string' ? ports.get(id) : undefined };
        await new FlowChartExecutor(simulatorChart(context)).run();
        if (context.result) return context.result.value;
        throw new Error(context.port ? 'Simulation failed' : 'Unknown simulation');
      } finally {
        busy = false;
      }
    },
  });
}
