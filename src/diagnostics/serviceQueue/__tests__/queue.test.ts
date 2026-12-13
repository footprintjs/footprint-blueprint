import { expect, test } from 'vitest';
import { beginServiceQueue, readServiceQueue } from '../../index.js';

const requestReference = { namespace: 'test.request', id: 'item-8712' };
const input = { operation: 'inventory.lookup', requestReference, decision: 'queued', reason: 'workers-busy',
  workerLimit: 2, busyWorkers: 2 } as const;

test('one actual wait followed by admission and completion, with detached counts and monotonic offsets', () => {
  let time = 10;
  const original = structuredClone(input);
  const observe = beginServiceQueue(original, () => time);
  original.requestReference.id = 'different';
  time += 800;
  observe!.admit();
  time += 80;
  const receipt = observe!.finish();
  expect(receipt).toStrictEqual({ ...input, queuedMs: 800, processingMs: 80, serviceMs: 880 });
  expect(Object.isFrozen(receipt)).toBe(true);
  expect(Object.isFrozen(receipt!.requestReference)).toBe(true);
  expect(observe!.finish()).toBeUndefined();
});

test('a reason requires the decision at enqueue, never just elapsed time or a count', () => {
  for (const change of [{ reason: 'spike' }, { decision: 'refused' }, { decision: 'admitted' }, { decision: undefined },
    { workerLimit: 0, busyWorkers: 0 }, { workerLimit: 3 }, { busyWorkers: 3 }, { busyWorkers: -1 },
    { busyWorkers: 2.5, workerLimit: 2.5 }, { requestReference: null }, { extra: 1 }, { operation: '' }]) {
    expect(beginServiceQueue({ ...input, ...change } as any)).toBeUndefined();
  }
  let calls = 0;
  expect(beginServiceQueue({ ...input, get busyWorkers() { calls++; return 2; } })).toBeUndefined();
  expect(calls).toBe(0);
});

test('an incomplete, duplicate or backwards phase stays unknown and cannot be reopened', () => {
  for (const order of ['finish', 'admit twice', 'backwards', 'instant', 'end early', 'broken']) {
    let time = 10;
    const probe = beginServiceQueue(input, () => time)!;
    if (order === 'finish') expect(probe.finish()).toBeUndefined();
    time = order === 'backwards' ? 9 : order === 'instant' ? 10 : 12;
    probe.admit();
    if (order === 'admit twice') probe.admit();
    time = order === 'end early' ? 11 : order === 'broken' ? NaN : 16;
    expect(probe.finish()).toBeUndefined();
    time++;
    expect(probe.finish()).toBeUndefined();
  }
  expect(beginServiceQueue(input, () => { throw Error('clock unavailable'); })).toBeUndefined();
  expect(readServiceQueue({}, {} as any, [])).toBeUndefined();
});

test('fractional clock boundaries cannot turn a sub-millisecond wait into a measured millisecond', () => {
  let time = 10.99;
  const probe = beginServiceQueue(input, () => time)!;
  time = 11;
  probe.admit();
  time = 100;
  expect(probe.finish()).toBeUndefined();
});

test.each(['admit', 'finish'] as const)('a clock that calls %s again invalidates a pending measurement', method => {
  for (const during of [2, 3]) {
    let calls = 0;
    const probe = beginServiceQueue(input, () => {
      if (++calls === during) probe[method]();
      return calls * 10;
    })!;
    probe.admit();
    expect(probe.finish()).toBeUndefined();
    expect(probe.finish()).toBeUndefined();
  }
});
