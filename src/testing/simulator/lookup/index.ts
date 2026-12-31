import type { Run, SimulationScope } from '../types.js';
export function lookup<T>(run: Run<T>) {
  return (scope: SimulationScope) => { scope.registered = typeof run.port === 'function'; };
}
