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
