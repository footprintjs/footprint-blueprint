import { decide } from 'footprintjs';
import type { SimulationScope } from '../types.js';
export function authorize(scope: SimulationScope) {
  return decide(scope, [{ when: { registered: { eq: true } }, then: 'run', label: 'Registered local example' }], 'refuse');
}
