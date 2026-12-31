import { describe, expect, it, vi } from 'vitest';
import { createSimulator } from '../index.js';

const row = { category: 'provider', service: 'Quotes', api: 'Get rate' };
const scenario = { id: 'refused', fault: 'http-400', label: 'Request rejected' };
const faults = { 'http-400': { status: 400 }, timeout: {} };
const make = (run = vi.fn(async () => 'result')) => createSimulator(faults, [{ ...row, cases: [{ ...scenario, run }] }]);

describe('local simulation boundary', () => {
  it('exposes only the frozen menu and isolates intended faults from the observed outcome', async () => {
    const run = vi.fn(async () => ({ observed: 503 }));
    const item = { ...scenario, run, private: 'NOT_FOR_DISPLAY' };
    const sim = createSimulator(faults, [{ ...row, cases: [item] }]);
    item.run = vi.fn();
    expect(sim.catalog).toEqual([{ ...row, ...scenario }]);
    expect(Object.isFrozen(sim.catalog) && Object.isFrozen(sim.catalog[0])).toBe(true);
    expect(await sim.run('refused')).toEqual({ observed: 503 });
    expect(run).toHaveBeenCalledWith({ status: 400 });
    expect(run).toHaveBeenCalledTimes(1);
  });
  it('rejects invalid or ambiguous registrations before dispatch', () => {
    const item = { ...scenario, run: vi.fn() };
    for (const cases of [[], [item, item], [{ ...item, fault: 'constructor' }], [{ ...item, id: '__proto__' }],
      [{ ...item, label: '' }], [{ ...item, run: null }], [{...item}, {...item, id: 'other'}]]) {
      expect(() => createSimulator(faults, [{...row, cases}] as never)).toThrow();
    }
    expect(() => createSimulator(faults, [{...row, cases: [item]}, {...row, api: 'New', cases: [item]}])).toThrow();
    expect(item.run).not.toHaveBeenCalled();
  });
  it('refuses non-data fields and class instances without executing accessors', () => {
    const read = vi.fn(() => 500);
    const run = vi.fn();
    const register = (catalog: unknown) => createSimulator(catalog as never, [{ ...row, cases: [{ ...scenario, run }] }] as never);
    for (const value of [new Date(), { [Symbol()]: { count: 1 } }, Object.defineProperty({}, 'hidden', { value: 1 }),
      Object.defineProperty({}, 'status', { enumerable: true, get: read }), { nested: {} }, [1], { status: Infinity }]) {
      expect(() => register({ 'http-400': value })).toThrow('Invalid simulation');
    }
    expect(() => register(Object.defineProperty({}, 'http-400', { enumerable: true, get: read }))).toThrow();
    expect(read).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });
  it('snapshots the original scalar fields once', async () => {
    const input = { status: 400, retry: false, kind: 'request' };
    const sim = createSimulator({ 'http-400': input }, [{ ...row, cases: [{ ...scenario, run: fault => fault }] }]);
    input.status = 200;
    const reply = await sim.run('refused');
    expect(reply).toEqual({ status: 400, retry: false, kind: 'request' });
    expect(Object.isFrozen(reply)).toBe(true);
  });
  it('never invokes a port for an unknown id, URL, object, or inherited key', async () => {
    const fn = vi.fn(async () => 'ok'), sim = make(fn);
    for (const key of [null, 'constructor', 'missing', 'toString', {id:'refused'}, 'https://invalid.test/', ' refused']) {
      await expect(sim.run(key)).rejects.toThrow('Unknown simulation');
    }
    expect(fn).not.toHaveBeenCalled();
  });
  it('rejects overlapping calls, masks thrown data and releases the slot after failure', async () => {
    let release!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    const run = vi.fn(async () => { await blocked; throw Error('PRIVATE'); });
    const sim = make(run);
    const pending = sim.run('refused');
    await expect(sim.run('refused')).rejects.toThrow('busy');
    release();
    await expect(pending).rejects.toThrow(/^Simulation failed$/);
    await expect(sim.run('refused')).rejects.toThrow(/^Simulation failed$/);
    expect(run).toHaveBeenCalledTimes(2);
  });
});
