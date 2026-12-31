import type { Operation, Run, SimulationChoice } from './types.js';

const key = (value: unknown) => typeof value === 'string' && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value) && value.length <= 64;
const display = (value: unknown) => typeof value === 'string' && value.trim() === value &&
  value.length > 0 && value.length <= 100 && !/[\u0000-\u001f\u007f]/u.test(value);
function reject(): never { throw new TypeError('Invalid simulation catalog'); }

/** Snapshot primitive fields only. Reject invalid data before invoking getters. */
function snapshot(faults: object, fault: string) {
  const entry = Object.getOwnPropertyDescriptor(faults, fault);
  if (!entry?.enumerable || !('value' in entry)) reject();
  const value: unknown = entry.value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) reject();
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== Object.prototype) reject();
  const fields = Object.getOwnPropertyDescriptors(value);
  for (const name of Reflect.ownKeys(fields)) {
    if (typeof name !== 'string') reject();
    const field = fields[name];
    if (!field?.enumerable || !('value' in field)) reject();
    const item: unknown = field.value;
    if (typeof item !== 'boolean' && typeof item !== 'string' && !Number.isFinite(item)) reject();
  }
  return Object.freeze(Object.create(prototype, fields));
}

/** The host registers trusted code here, never a browser-supplied endpoint or fault script. */
export function register<F extends Record<string, object>, T>(faults: F, operations: readonly Operation<F, T>[]) {
  const ports = new Map<string, NonNullable<Run<T>['port']>>();
  const catalog: SimulationChoice[] = [];
  const labels = new Set<string>();
  if (!Array.isArray(operations) || !operations.length || operations.length > 128) reject();
  for (const { category, service, api, cases } of operations as readonly Operation<F, T>[]) {
    if (!key(category) || !display(service) || !display(api) || !Array.isArray(cases) ||
        !cases.length || catalog.length + cases.length > 256) reject();
    for (const { id, fault, label, run } of cases) {
      const address = JSON.stringify([category, service, api, label]);
      if (!key(id) || ports.has(id) || !key(fault) || !Object.hasOwn(faults, fault) ||
          typeof run !== 'function' || !display(label) || labels.has(address)) reject();
      const input = snapshot(faults, fault);
      ports.set(id, () => run(input));
      labels.add(address);
      catalog.push(Object.freeze({ id, category, service, api, fault, label }));
    }
  }
  return { ports, catalog: Object.freeze(catalog) };
}
