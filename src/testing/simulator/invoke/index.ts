import type { Run, SimulationScope } from '../types.js';
export function refuse(scope: SimulationScope) { scope.returned = false; }
export function invoke<T>(run: Run<T>) {
  return async (scope: SimulationScope) => {
    if (!run.port) return refuse(scope);
    try {
      const value = await run.port();
      run.result = { value };
      scope.returned = true;
    } catch {
      // An exercise may legitimately return a failed transaction. A thrown adapter
      // error is different and must never expose private data as its explanation.
      refuse(scope);
    }
  };
}
