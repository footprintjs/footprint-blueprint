import { test, expect, vi } from 'vitest';
import { FlowChartExecutor, MetricRecorder, flowChart } from 'footprintjs';
import { attempts } from 'footprintjs/recorders';
import { createBoundaryRecorder } from '../../runtime.js';
import { readServiceTiming, diagnoseFailureRecording, type FailureRecording } from '../../index.js';

const logger = { info() {}, log() {}, warn() {}, error() {}, debug() {} };
const operation = 'inventory.lookup', nativeTarget = 'adapter.inventory.lookup', source = 'local.http';
const ref = (number: number) => ({ namespace: 'test.request', id: 'dispatch-' + number });

// Deterministic virtual milliseconds, actual stage hooks. No service name, scenario
// name or fault injection setting is given to the reader.
async function recorded(queued: number, retry = true) {
  let now = 1_800_000_000_000;
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
  try {
    const serviceMetrics = new MetricRecorder();
    const service = flowChart('Wait for a slot', () => { now += queued; }, 'queue')
      .addFunction('Look up inventory', () => { now += 880 - queued; }, 'work').setLogger(logger).build();
    const server = new FlowChartExecutor(service);
    server.attachScopeRecorder(serviceMetrics);

    const observer = createBoundaryRecorder();
    const transport = attempts();
    let serviceMs = 0;
    const caller = flowChart('Read inventory', async scope => {
      await observer.run(scope, { system: 'inventory', operation, target: nativeTarget, effect: 'read' }, async context => {
        const start = Date.now();
        now += 10;
        const receivedAt = Date.now();
        await server.run();
        serviceMs = Date.now() - receivedAt;
        now += 10;
        context.observePhysical({ source, phase: 'response-complete', startedAt: start, durationMs: Date.now() - start,
          outcome: 'failed', httpStatus: 504, attempt: 1, requestReference: ref(1) });
        if (!retry) throw Object.assign(new Error('Timed out'), { status: 504 });
        now += 150;
        const next = Date.now();
        now += 850;
        context.observePhysical({ source, phase: 'response-complete', startedAt: next, durationMs: Date.now() - next,
          outcome: 'ok', httpStatus: 200, attempt: 2, requestReference: ref(2) });
      });
    }, 'read').setLogger(logger).build();
    const engine = new FlowChartExecutor(caller);
    engine.attachFlowRecorder(observer.flowRecorder);
    engine.attachFlowRecorder(transport);
    if (retry) await engine.run();
    else await expect(engine.run()).rejects.toThrow();
    const nativeSnapshot = JSON.parse(JSON.stringify(engine.getSnapshot({ redact: true })));
    const { boundaryEvidence, physicalEvidence, diagnostics, coverage } = observer.snapshot();
    const saved: FailureRecording = JSON.parse(JSON.stringify({ schemaVersion: 1, storeId: 'local', flowId: 'lookup',
      runId: nativeSnapshot.runId, nativeSnapshot, boundaryEvidence, physicalEvidence, coverage,
      diagnostics: { ...diagnostics, persistence: 'stored' } }));
    const { storeId, flowId, runId } = saved;
    const { runtimeStageId } = boundaryEvidence[0]!;
    const { parentAttemptId, attemptId, startedAt, durationMs } = physicalEvidence[0]!;
    const selection = { storeId, flowId, runId, runtimeStageId, operation, nativeTarget, source, parentAttemptId, attemptId };
    const [queue, work] = [...serviceMetrics.getMap().values()];
    expect([queue?.stageName, work?.stageName]).toEqual(['Wait for a slot', 'Look up inventory']);
    const report = { version: 1 as const, ...selection, requestReference: ref(1), startedAt, durationMs, httpStatus: 504, serviceMs,
      queuedMs: queue!.duration, processingMs: work!.duration };
    expect(diagnoseFailureRecording(saved).coverage.attemptBinding).toBe('complete');
    expect(transport.storage().incomplete).toBe(false);
    return { saved, selection, report: JSON.parse(JSON.stringify(report)) as typeof report, stats: transport.byTarget().get(nativeTarget)! };
  } finally { clock.mockRestore(); }
}

test('equal client measurements can hide very different service work', async () => {
  const a = await recorded(800), b = await recorded(80);
  expect(a.stats.byKind).toEqual({ stage: 0, call: 1, observed: 2 });
  expect(a.stats.latencyMs).toEqual(b.stats.latencyMs);
  expect(a.stats.latencyMs.p95).toBe(1900); // The parent call is in this target too.
  expect(a.stats.budgetUsedMs).toBe(3650); // Nested work cannot be added to get elapsed time.
  expect(a.saved.physicalEvidence!.map(item => item.durationMs)).toEqual([900,850]);
  expect(b.saved.physicalEvidence!.map(item => item.durationMs)).toEqual([900,850]);
  for (const [run, queuedMs, processingMs] of [[a,800,80], [b,80,800]] as const) {
    const { saved, selection, report } = run;
    const result = readServiceTiming(saved, selection, [report]);
    expect(result).toStrictEqual({ attemptMs: 900, queuedMs, processingMs, unattributedMs: 20 });
    expect(Object.isFrozen(result)).toBe(true);
    expect(readServiceTiming(saved, selection, [])).toBeUndefined();
  }
  expect(readServiceTiming(a.saved, a.selection, [b.report])).toBeUndefined();
});

test('a single failed lookup does not need a retry to have measured service time', async () => {
  const { saved, selection, report } = await recorded(0, false);
  expect(readServiceTiming(saved, selection, [report])).toStrictEqual({
    attemptMs: 900, queuedMs: 0, processingMs: 880, unattributedMs: 20,
  });
});

test('discard absent, ambiguous, crossed, out-of-bounds or unmeasured intervals', async () => {
  const { saved, selection, report, stats } = await recorded(800);
  const read = (rows: unknown) => readServiceTiming(saved, selection, rows);
  expect(read([report])).toBeDefined();
  for (const bad of [null, undefined, [], [report, report], [report, null], stats, [stats], [{}], {...report}]) {
    expect(read(bad)).toBeUndefined();
  }
  for (const key of Object.keys(selection)) {
    const replacement = { [key]: 'elsewhere' };
    expect(read([{ ...report, ...replacement }])).toBeUndefined();
    expect(readServiceTiming(saved, { ...selection, ...replacement }, [{ ...report, ...replacement }])).toBeUndefined();
  }
  for (const fields of [{ version: 2 }, { requestReference: ref(2) }, { requestReference: { ...ref(1), namespace: 'different' } },
    { startedAt: report.startedAt - 1 }, { durationMs: 901 }, { httpStatus: 200 }, { queuedMs: -1 }, { processingMs: 110 },
    { serviceMs: 881 }, { queuedMs: 799 }, { serviceMs: 901, processingMs: 101 },
    { processingMs: null }, { queuedMs: undefined }, { queuedMs: NaN }, { queuedMs: 1.5 }, { extra: true }]) {
    expect(read([{ ...report, ...fields }])).toBeUndefined();
  }
  let reads = 0;
  const getter = { ...report, get queuedMs() { reads++; return 800; } };
  expect(read([getter])).toBeUndefined();
  expect(reads).toBe(0);
});

test('missing coverage, unbound transport, reused request ID or changed native evidence cannot qualify', async () => {
  const { saved, selection, report } = await recorded(800);
  const reject = (change: object) => expect(readServiceTiming({ ...saved, ...change }, selection, [report])).toBeUndefined();
  const [first, next] = saved.physicalEvidence!;
  for (const field of ['inFlightCalls','droppedEvents','unboundObservations','omittedObservations','lateReports']) {
    reject({ coverage: { ...saved.coverage, [field]: 1 } });
  }
  reject({ diagnostics: { persistence: 'failed', observer: 'ok' } });
  reject({ coverage: { ...saved.coverage, logicalCalls: 2 } });
  reject({ coverage: { ...saved.coverage, physicalObservations: 3 } });
  reject({ coverage: undefined });
  reject({ diagnostics: { persistence: 'stored', observer: 'failed' } });
  reject({ nativeSnapshot: { ...saved.nativeSnapshot, subflowResults: { nested: {} } } });
  reject({ nativeSnapshot: { ...saved.nativeSnapshot, subflowResults: null } });
  reject({ physicalEvidence: [{ ...first, phase: 'headers' }, next] });
  reject({ physicalEvidence: [first, { ...next, requestReference: ref(1) }] });
  reject({ physicalEvidence: [{ ...first, durationMs: 901 }, next] });
  reject({ boundaryEvidence: saved.boundaryEvidence.map(row => ({ ...row, effect: 'unknown' })) });
  reject({ nativeSnapshot: null });
  const trimmed = structuredClone(saved.nativeSnapshot!);
  reject({ nativeSnapshot: { ...trimmed, executionTree: { ...trimmed.executionTree, attemptsDropped: 1 } } });
  expect(readServiceTiming(saved, selection, [report])).toBeDefined();
});

test('the second reply has its own request and cannot inherit the first receipt', async () => {
  const { saved, selection, report } = await recorded(800);
  const retry = saved.physicalEvidence![1]!;
  const selectedRetry = { ...selection, attemptId: retry.attemptId };
  const measured = { ...report, ...selectedRetry, requestReference: ref(2), httpStatus: 200, startedAt: retry.startedAt,
    durationMs: retry.durationMs, queuedMs: 30, processingMs: 800, serviceMs: 830 };
  expect(readServiceTiming(saved, selectedRetry, [measured])).toEqual({
    attemptMs: 850, queuedMs: 30, processingMs: 800, unattributedMs: 20,
  });
  expect(readServiceTiming(saved, selectedRetry, [report])).toBeUndefined();
  expect(readServiceTiming(saved, selection, [measured])).toBeUndefined();
  expect(readServiceTiming(saved, selectedRetry, [{ ...measured, requestReference: ref(1) }])).toBeUndefined();
});

test('a native stop cannot support a successful response and an answered observation cannot support a 504', async () => {
  const { saved, selection, report } = await recorded(800);
  const native = saved.nativeSnapshot!;
  const root = native.executionTree;
  function changed(id: string, change: object) {
    const attempts = root.attempts!.map(a => a.series + '@' + a.attempt === id ? { ...a, ...change } : a);
    return { ...saved, nativeSnapshot: { ...native, executionTree: { ...root, attempts } } };
  }
  const retry = saved.physicalEvidence![1]!;
  const retrySelection = { ...selection, attemptId: retry.attemptId };
  const success = { ...report, ...retrySelection, requestReference: ref(2), httpStatus: 200, startedAt: retry.startedAt,
    durationMs: retry.durationMs, queuedMs: 30, processingMs: 800, serviceMs: 830 };
  expect(readServiceTiming(saved, retrySelection, [success])).toBeDefined();
  for (const change of [{ next: 'stop' }, { reason: 'exhausted' }]) {
    expect(readServiceTiming(changed(retry.attemptId, change), retrySelection, [success])).toBeUndefined();
  }
  for (const change of [{ next: 'done' }, { reason: 'answered' }, { next: 'retry', reason: 'retryable' }]) {
    expect(readServiceTiming(changed(selection.attemptId, change), selection, [report])).toBeUndefined();
  }
});

test('a stage row cannot cover for an unreported sibling call with matching counts', async () => {
  const { saved, selection, report } = await recorded(800);
  const native = saved.nativeSnapshot!, root = native.executionTree;
  const call = root.attempts!.find(item => item.kind === 'call')!;
  const stage = { ...call, kind: 'stage' as const, series: 'unrelated-stage' };
  const sibling = { ...call, series: 'unrelated-call' };
  const extra = { ...saved.boundaryEvidence.at(-1)!, id: 'extra', sequence: 4, attemptId: sibling.series + '@1' };
  const recording = { ...saved, coverage: { ...saved.coverage, logicalCalls: 2 },
    nativeSnapshot: { ...native, executionTree: { ...root, attempts: [...root.attempts!, stage, sibling] } },
    boundaryEvidence: [...saved.boundaryEvidence, extra] };
  expect(readServiceTiming(recording, selection, [report])).toBeDefined();
  extra.attemptId = stage.series + '@1';
  expect(readServiceTiming(recording, selection, [report])).toBeUndefined();
});

test('a preflight refusal cannot be evidence of service time even with a matching failed attempt', async () => {
  const { saved, selection, report } = await recorded(800, false);
  expect(readServiceTiming(saved, selection, [report])).toBeDefined();
  for (const id of [selection.attemptId, selection.parentAttemptId]) {
    for (const outcome of ['blocked', 'failed']) {
      const boundaryEvidence = saved.boundaryEvidence.map(row =>
        row.attemptId === id ? { ...row, outcome, code: 'BUDGET_PREFLIGHT_REJECTED' } : row);
      expect(readServiceTiming({ ...saved, boundaryEvidence }, selection, [report])).toBeUndefined();
    }
  }
});

import { beginServiceQueue, readServiceQueue, type ServiceQueueReceipt } from '../../index.js';

test('queue reason belongs to the exact recorded dispatch and never follows from timing alone', async () => {
  const { saved, selection, report } = await recorded(800);
  let ms = 4;
  const observer = beginServiceQueue({ operation, requestReference: ref(1), decision: 'queued',
    reason: 'workers-busy', busyWorkers: 3, workerLimit: 3 }, () => ms)!;
  ms += 800;
  observer.admit();
  ms += 80;
  const observation = observer.finish()!;
  const entry: ServiceQueueReceipt = { ...selection, startedAt: report.startedAt, durationMs: 900, httpStatus: 504, observation };
  const read = (data: unknown) => readServiceQueue(saved, selection, data);
  const result = read(JSON.parse(JSON.stringify([entry])));
  expect(result).toStrictEqual({ attemptMs: 900, queuedMs: 800, processingMs: 80, unattributedMs: 20,
    reason: 'workers-busy', busyWorkers: 3, workerLimit: 3 });
  expect(Object.isFrozen(result)).toBe(true);
  for (const bad of [[], [report], [entry, entry], [observation], [{...entry, runId:'other'}],
    [{...entry, attemptId:'other'}], [{...entry, httpStatus:200}], [{...entry, startedAt:report.startedAt+1}]]) {
    expect(read(bad)).toBeUndefined();
  }
  for (const patch of [{ requestReference: ref(2) }, { operation: 'other' }, { workerLimit: 4 }, { busyWorkers: 2 },
    { decision: 'refused' }, { reason: 'surge' }, { queuedMs: 0, processingMs: 880 }, { processingMs: 25 },
    { serviceMs: 901, processingMs: 101 }, { privateField: 'omit' }]) {
    expect(read([{ ...entry, observation: { ...observation, ...patch } }])).toBeUndefined();
  }
  const crossed = await recorded(800);
  expect(readServiceQueue(crossed.saved, crossed.selection, [entry])).toBeUndefined();
});

test('the successful parent cannot carry contradictory failure metadata', async () => {
  const { saved, selection, report } = await recorded(800);
  for (const patch of [{ httpStatus: 504 }, { code: 'DEPENDENCY_AUTH_REJECTED' }, { category: 'auth' }, { causedBy: saved.boundaryEvidence[0]!.id }]) {
    const rows = saved.boundaryEvidence.map(row => row.attemptId === selection.parentAttemptId ? { ...row, ...patch } : row);
    expect(readServiceTiming({ ...saved, boundaryEvidence: rows }, selection, [report])).toBeUndefined();
  }
});

test('capture and receipt must identify this entire root log when present', async () => {
  const { saved, selection, report } = await recorded(800);
  const { runId } = saved;
  const read = (attachment: object) => readServiceTiming({ ...saved, nativeSnapshot: { ...saved.nativeSnapshot, ...attachment } }, selection, [report]);
  const root = { runId, logAddress: { logRunId: runId, drillPath: [] }, commits: { from: 0, to: saved.nativeSnapshot!.commitLog.length } };
  const capture = { ...root, version: 2, scope: 'root-log', boundary: { status: 'failed', failure: { stage: {runId, runtimeStageId:selection.runtimeStageId} } } };
  const receipt = { ...root, version: 1, durability: 'durable', digest: 'a'.repeat(64) };
  expect(read({ capture, receipt })).toBeDefined();
  for (const patch of [{ runId:'other' }, { commits:{from:1,to:2} },
    { logAddress:{logRunId:runId,drillPath:['child']} }, { logAddress:{logRunId:'other',drillPath:[]} }]) {
    expect(read({ capture: { ...capture, ...patch } })).toBeUndefined();
    expect(read({ capture, receipt: { ...receipt, ...patch } })).toBeUndefined();
  }
  expect(read({ capture: { ...capture, scope: 'nested' } })).toBeUndefined();
});

test('a serialized capacity snapshot adds evidence only for the same fully checked queue', async () => {
  const { saved, selection, report } = await recorded(800);
  const { serviceMs, queuedMs, processingMs, requestReference, ...transport } = report;
  const { version: _version, ...bound } = transport;
  const entry = { ...bound, observation: { operation, serviceMs, queuedMs, processingMs, requestReference,
    decision: 'queued', reason: 'workers-busy', busyWorkers: 2, workerLimit: 2 } };
  const burst = { previousCustomers: 1, currentCustomers: 3, windowMs: 250, minimumCustomers: 3 };
  const slow = { pending: 1, longestMs: 210, limitMs: 200 };
  const base = { version: 1, operation, workerLimit: 2, requestReference };
  const read = (c: unknown) => readServiceQueue(saved, selection, [entry], c);
  const q = read(undefined);
  expect(q?.queuedMs).toBe(800);
  for (const [signal, facts] of [['both', {burst,slow}], ['customer-burst',{burst}], ['slow-downstream',{slow}]] as const) {
    const result = read(JSON.parse(JSON.stringify([{ ...base, ...facts }])));
    expect(result?.capacity).toStrictEqual({ signal, ...facts });
    expect(Object.isFrozen(result!.capacity)).toBe(true);
  }
  const good = { ...base, burst, slow };
  for (const patch of [{ requestReference: ref(2) }, { operation: 'other' }, { workerLimit: 3 }, { extra: 1 },
    { slow: { ...slow, pending: 3 } }, { slow: { ...slow, longestMs: burst.windowMs } },
    { slow: { ...slow, longestMs: 310 } }, { burst: { ...burst, currentCustomers: 4096 } }, { slow: { ...slow, longestMs: slow.limitMs } }, { version: 2 },
    { burst: { ...burst, currentCustomers: 2 } }, { burst: { ...burst, previousCustomers: 2 } },
    { burst: { ...burst, windowMs: 0 } }, { burst: { ...burst, key: 'private' } }]) {
    expect(read([{ ...good, ...patch }])).toStrictEqual(q);
  }
  let reads = 0;
  for (const c of [null, [], [good,good], [{...base}], [{...good, get slow() { reads++; return slow; } }]]) {
    expect(read(c)).toStrictEqual(q);
  }
  expect(reads).toBe(0);
  expect(readServiceQueue(saved, {...selection,attemptId:'foreign'}, [entry], [good])).toBeUndefined();
});
