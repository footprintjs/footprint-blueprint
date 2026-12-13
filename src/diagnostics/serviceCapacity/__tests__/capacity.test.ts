import { expect, test } from 'vitest';
import { createServiceCapacityMonitor } from '../../index.js';

const policy = { operation: 'inventory.lookup', workerLimit: 2, windowMs: 250, minimumCustomers: 3, limitMs: 100 };
const decision = { operation: policy.operation, workerLimit: 2, busyWorkers: 2, reason: 'workers-busy',
  decision: 'queued', requestReference: { namespace: 'test.request', id: 'dispatch-1' } } as const;

function setup() {
  let now = 0;
  const pool = createServiceCapacityMonitor(policy, () => now)!;
  function arrive(key: string, at: number) { now = at; return pool.arrive(key)!; }
  function hold(key: string, at: number) {
    const slot = arrive(key, at);
    slot.admit();
    return slot;
  }
  function checkout(at = 510, key = 'arrival') { return arrive(key, at).atQueue(decision); }
  return { pool, arrive, hold, checkout };
}

test('only distinct customers in a complete comparison with the actual slot holders support a burst', () => {
  const { hold, checkout } = setup();
  hold('earlier', 100).finish();
  hold('earlier', 101).finish();
  hold('buyer-one', 360);
  hold('buyer-two', 485);
  const facts = checkout()!;
  expect(facts.burst).toEqual({ previousCustomers: 1, currentCustomers: 3, windowMs: 250, minimumCustomers: 3 });
  expect(facts.slow).toBeUndefined();
  expect(JSON.stringify(facts)).not.toMatch(/buyer|earlier|arrival/);
  expect(Object.isFrozen(facts.burst)).toBe(true);
});

test('downstream evidence counts live waits on the occupied slots, excluding completed calls and local time', () => {
  const { hold, checkout } = setup();
  const a = hold('one', 10), b = hold('two', 11);
  const end = a.waitForReply()!;
  b.waitForReply();
  end();
  const facts = checkout()!;
  expect(facts.slow).toEqual({ pending: 1, longestMs: 499, limitMs: 100 });
  expect(facts.burst).toBeUndefined();
});

test('a burst and already slow replies can coexist', () => {
  const { hold, checkout } = setup();
  hold('one', 300).waitForReply();
  hold('two', 350).waitForReply();
  const result = checkout()!;
  expect(result.slow).toEqual({ pending: 2, longestMs: 210, limitMs: 100 });
  expect(result.burst?.currentCustomers).toBe(3);
});

test('a clock threshold alone, partial history, retries and an old holder are insufficient', () => {
  for (const kind of ['retry', 'partial', 'old', 'flat', 'budget', 'missing']) {
    const { hold, checkout } = setup();
    if (kind === 'flat') for (const key of ['first', 'second']) hold(key, 100).finish();
    if (kind === 'old') { hold('old', 100); hold('recent', 420).finish(); }
    else hold('one', 420);
    hold(kind === 'retry' ? 'one' : kind === 'missing' ? '' : 'two', 430);
    if (kind === 'budget') {
      const x = setup();
      x.hold('a', 1);
      x.hold('b', 410).waitForReply();
      expect(x.checkout()).toBeUndefined();
    } else expect(checkout(kind === 'partial' ? 490 : 510)).toBeUndefined();
  }
});

test('a wrong operation, wrong limit or second attempt cannot reuse the queue snapshot', () => {
  for (const changed of [{ operation: 'other' }, { workerLimit: 1 }, { busyWorkers: 1 }, { reason: 'other' }]) {
    const { hold, arrive } = setup();
    hold('one', 300);
    hold('two', 360);
    const item = arrive('three', 510);
    expect(item.atQueue({ ...decision, ...changed } as any)).toBeUndefined();
    expect(item.atQueue(decision)).toBeUndefined();
  }
});

test('bad clocks, missing workers and overlapping waits refuse attribution', () => {
  for (const kind of ['backwards', 'one', 'overlap', 'finished', 'broken']) {
    const { hold, checkout } = setup();
    const first = hold('one', 300);
    if (kind !== 'one') hold('two', 360);
    if (kind === 'overlap') { first.waitForReply(); first.waitForReply(); }
    if (kind === 'finished') first.finish();
    expect(checkout(kind === 'backwards' ? 350 : kind === 'broken' ? NaN : 520)).toBeUndefined();
  }
  expect(createServiceCapacityMonitor({ ...policy, minimumCustomers: 1 })).toBeUndefined();
  expect(createServiceCapacityMonitor(policy, () => { throw Error('unavailable'); })).toBeUndefined();
});

test('an overflowing arrival window loses only demand and recovers after a complete new interval', () => {
  const { hold, checkout } = setup();
  for (let i = 0; i < 4097; i++) hold('previous', 100).finish();
  const a = hold('buyerA', 320), b = hold('buyerB', 350);
  const end = a.waitForReply()!;
  const result = checkout()!;
  expect(result.slow?.pending).toBe(1);
  expect(result.burst).toBeUndefined();
  end(); a.finish(); b.finish();
  hold('buyerC', 940);
  hold('buyerD', 950);
  expect(checkout(1030)?.burst?.currentCustomers).toBe(3);
});

test('a monitor closes on a bad clock or if a clock calls the monitor again', () => {
  let calls = 0;
  const pool = createServiceCapacityMonitor(policy, () => {
    if (++calls === 6) pool.arrive('nested');
    return calls * 100;
  })!;
  const a = pool.arrive('a');
  a.admit();
  a.waitForReply();
  pool.arrive('b').admit();
  expect(pool.arrive('c').atQueue(decision)).toBeUndefined();
  expect(calls).toBe(6);
});
