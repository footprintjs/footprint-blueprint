import { expect, test } from 'vitest';
import { captureServiceWait, readServiceWalk, type FailureNativeAttempt, type FailureRecording } from '../index.js';

const runId = 'native-17', runtimeStageId = 'lookup#4', source = 'transport.client', operation = 'directory.lookup';
const parentAttemptId = 'lookup#4@1.1@1';
const match = { runtimeStageId, parentAttemptId, source, operation, decision: 'deadline' as const,
  openedAt: 1002, waitMs: 750, stoppedAt: 1756 };

function fixture() {
  const observed = { kind: 'observed', series: 'lookup#4@1.2', source, target: 'api.directory.lookup' } as const;
  const ok = { next: 'done', reason: 'answered', outcome: 'ok' } as const;
  const attempts = [
    { ...observed, attempt: 1, startedAt: 1000, durationMs: 900, outcome: 'failed', next: 'stop', reason: 'exhausted' },
    { ...observed, ...ok, attempt: 2, startedAt: 2050, durationMs: 850 },
    { ...ok, kind: 'call', target: observed.target, series: 'lookup#4@1.1', attempt: 1, of: 1, startedAt: 998, durationMs: 1905 },
  ] satisfies FailureNativeAttempt[];
  const first = 'lookup#4@1.2@1', second = 'lookup#4@1.2@2';
  const row = { runtimeStageId, operation, target: 'directory', effect: 'none' } as const;
  const physical = { parentAttemptId, source, phase: 'response-complete', nativeDecisionMeaning: 'engine-interpretation',
    sdkRetryDecision: 'unknown' } as const;
  const recording = {
    schemaVersion: 1, runId, storeId: 'local', flowId: 'query', diagnostics: { persistence: 'stored', observer: 'ok' },
    nativeSnapshot: { runId, executionTree: { runtimeStageId, attempts }, commitLog: [{ runtimeStageId }] },
    boundaryEvidence: [
      { ...row, id: 'one', sequence: 1, attemptId: first, outcome: 'failed', category: 'server', httpStatus: 504 },
      { ...row, id: 'two', sequence: 2, attemptId: second, outcome: 'ok', category: 'ok', httpStatus: 204 },
      { ...row, id: 'call', sequence: 3, attemptId: parentAttemptId, outcome: 'ok', category: 'ok' },
    ],
    physicalEvidence: [
      { ...physical, attemptId: first, startedAt: 1000, durationMs: 900, reportedAttempt: 1 },
      { ...physical, attemptId: second, startedAt: 2050, durationMs: 850, reportedAttempt: 2 },
    ],
    coverage: { logicalCalls: 1, physicalObservations: 2, inFlightCalls: 0, droppedEvents: 0, unboundObservations: 0,
      lateReports: 0, omittedObservations: 0, physicalAttemptCounts: 'reported-only', sdkRetryDecisions: 'unknown', externalDelivery: 'unknown' },
  } satisfies FailureRecording;
  const root = { runId, logAddress: { logRunId: runId, drillPath: [] }, commits: { from: 0, to: 1 } };
  const history = structuredClone({ ...recording.nativeSnapshot,
    capture: { ...root, version: 2, scope: 'root-log', boundary: { status: 'failed', failure: { stage: { runId, runtimeStageId } } } },
    receipt: { ...root, version: 1, durability: 'durable', evidenceId: runId, digest: 'a'.repeat(64) } });
  return { recording, history };
}

test('the host deadline wins before a 504 and a second completed response, even when the first native decision says stop', () => {
  const { recording, history } = fixture();
  const saved = captureServiceWait(recording, match);
  expect(saved).toMatchObject({ ...match, runId, startedAt: 1000 });
  expect(readServiceWalk(history, JSON.parse(JSON.stringify(saved)))).toStrictEqual({
    version: 1, waitMs: 750, stoppedMs: 756, timeoutMs: 900, retryMs: 1050, replyMs: 1900,
    links: ['deadline-selected', 'stopped-on-deadline', 'retry-of', 'reply-to-retry'],
  });
});

test('only a complete pair from the selected read can support a wait', () => {
  const { recording } = fixture();
  const [first, reply, parent] = recording.boundaryEvidence;
  const [a, b] = recording.physicalEvidence;
  const refused = (changes: object) => expect(captureServiceWait({ ...recording, ...changes }, match)).toBeUndefined();
  for (const field of ['droppedEvents', 'unboundObservations', 'inFlightCalls', 'lateReports', 'omittedObservations']) {
    refused({ coverage: { ...recording.coverage, [field]: 1 } });
  }
  refused({ coverage: { ...recording.coverage, physicalObservations: 3 } });
  refused({ coverage: { ...recording.coverage, logicalCalls: 2 } });
  const partial = { ...recording.coverage } as Partial<typeof recording.coverage>;
  delete partial.omittedObservations;
  refused({ coverage: partial });
  refused({ diagnostics: { persistence: 'stored', observer: 'failed' } });
  refused({ diagnostics: { persistence: 'failed', observer: 'ok' } });
  for (const changes of [{ httpStatus: 503 }, { operation: 'other' }, { effect: 'unknown' }, { sequence: 4 }]) {
    refused({ boundaryEvidence: [{ ...first, ...changes }, reply, parent] });
  }
  refused({ boundaryEvidence: [first, { ...reply, httpStatus: 300 }, parent] });
  for (const changes of [{ phase: 'headers' }, { parentAttemptId: 'other' }, { source: 'other' },
    { durationMs: 70 }, { reportedAttempt: undefined }]) {
    refused({ physicalEvidence: [a, { ...b, ...changes }] });
  }
  for (const physicalEvidence of [[a], [b, a], [a, b, b]]) refused({ physicalEvidence });
  refused({ nativeSnapshot: null });
});

test('a successful retry and parent cannot carry contradictory failure metadata', () => {
  const { recording, history } = fixture();
  const witness = captureServiceWait(recording, match);
  expect(witness).toBeDefined();
  const rows = recording.boundaryEvidence;
  const refused = (index: number, change: object) => {
    const boundaryEvidence = rows.map((row, i) => i === index ? { ...row, ...change } : row);
    expect(captureServiceWait({ ...recording, boundaryEvidence }, match)).toBeUndefined();
  };
  refused(2, { httpStatus: 504 });
  for (const index of [1, 2]) {
    refused(index, { category: 'auth' });
    refused(index, { code: 'DEPENDENCY_AUTH_REJECTED' });
    refused(index, { causedBy: 'one' });
    for (const change of [{ category: 'auth' }, { reason: 'exhausted' }, { next: 'stop' }, { error: {} }]) {
      const attempts = history.executionTree.attempts.map((row, i) => i === index ? { ...row, ...change } : row);
      const executionTree = { ...history.executionTree, attempts };
      expect(captureServiceWait({ ...recording, nativeSnapshot: { ...recording.nativeSnapshot, executionTree } }, match)).toBeUndefined();
      expect(readServiceWalk({ ...history, executionTree }, witness)).toBeUndefined();
    }
  }
});

test('a root-only witness accepts an empty mount list and refuses unsupported subflows at both boundaries', () => {
  const { recording, history } = fixture();
  const capture = (subflowResults: unknown) => captureServiceWait({ ...recording,
    nativeSnapshot: { ...recording.nativeSnapshot, subflowResults } }, match);
  const witness = capture({});
  expect(readServiceWalk({ ...history, subflowResults: {} }, witness)).toBeDefined();
  for (const subflowResults of [{ 'child#1': { executionTree: history.executionTree } }, [], null, 'other']) {
    expect(capture(subflowResults)).toBeUndefined();
    expect(readServiceWalk({ ...history, subflowResults }, witness)).toBeUndefined();
  }
});

test('the same valid reports cannot move to another visit, operation, effect or overlapping retry', () => {
  const { recording, history } = fixture();
  const { nativeSnapshot, physicalEvidence } = recording;
  const { attempts } = nativeSnapshot.executionTree;
  const [first, second, call] = attempts;
  const recordWith = (items: unknown[]) => ({ ...recording,
    nativeSnapshot: { ...nativeSnapshot, executionTree: { runtimeStageId, attempts: items } } });
  const refusal = (items: unknown[]) => expect(captureServiceWait(recordWith(items), match)).toBeUndefined();
  refusal([first, second, { ...call, effect: 'none' }]);
  refusal(attempts.map(item => ({ ...item, target: 'another.operation' })));
  refusal([...attempts, { ...call, series: 'other' }]);
  const tree = { ...nativeSnapshot.executionTree, next: { runtimeStageId: 'other#5', attempts: [{ ...first, series: 'other' }] } };
  expect(captureServiceWait({ ...recording, nativeSnapshot: { ...nativeSnapshot, executionTree: tree } }, match)).toBeUndefined();
  expect(readServiceWalk({ ...history, executionTree: tree }, captureServiceWait(recording, match))).toBeUndefined();
  refusal([first, second, { ...call, durationMs: 1905.0000000000002 }]);
  expect(captureServiceWait({ ...recording, nativeSnapshot: { ...nativeSnapshot,
    capture: { ...history.capture, boundary: { status: 'completed' } } } }, match)).toBeUndefined();
  for (const startedAt of [1899, 2050.1, Number.MAX_SAFE_INTEGER]) {
    expect(captureServiceWait({ ...recordWith([first, { ...second, startedAt }, call]),
      physicalEvidence: [physicalEvidence[0], { ...physicalEvidence[1], startedAt }] }, match)).toBeUndefined();
  }
});

test('a completed response never supplies the decision, identity or time limit', () => {
  const { recording } = fixture();
  for (const changes of [{ decision: 'reply' }, { decision: undefined }, { runtimeStageId: 'lookup#5' }, { operation: 'other' },
    { source: 'other' }, { parentAttemptId: 'other' }, { waitMs: 0 }, { waitMs: 0.5 }, { openedAt: 999 },
    { stoppedAt: 1751 }, { stoppedAt: 1901 }, { waitMs: Number.MAX_SAFE_INTEGER }, { unknown: true }]) {
    expect(captureServiceWait(recording, { ...match, ...changes } as typeof match)).toBeUndefined();
  }
});

test('a crossed failure, changed attempt, duplicate visit or missing history stays unknown on reopening', () => {
  const { recording, history } = fixture();
  const witness = captureServiceWait(recording, match);
  const { capture, executionTree } = history;
  const refused = (changes: object) => expect(readServiceWalk({ ...history, ...changes }, witness)).toBeUndefined();
  refused({ runId: 'another' });
  refused({ capture: { ...capture, runId: 'another' } });
  refused({ capture: { ...capture, boundary: { status: 'completed' } } });
  refused({ capture: { ...capture, logAddress: { logRunId: runId, drillPath: ['child'] } } });
  refused({ capture: { ...capture, commits: { from: 0, to: 2 } } });
  refused({ receipt: { ...history.receipt, durability: 'memory-only' } });
  refused({ receipt: { ...history.receipt, runId: 'other' } });
  refused({ receipt: { ...history.receipt, logAddress: { logRunId: 'other', drillPath: [] } } });
  for (const stage of [{ runId, runtimeStageId: 'lookup#3' }, { runId: 'other', runtimeStageId }]) {
    refused({ capture: { ...capture, boundary: { status: 'failed', failure: { stage } } } });
  }
  refused({ commitLog: [{ runtimeStageId: 'lookup#3' }] });
  refused({ commitLog: [{ runtimeStageId, idx: 1 }] });
  const two = { from: 0, to: 2 };
  for (const previous of [runtimeStageId, 'lookup#3']) {
    refused({ commitLog: [{ runtimeStageId: previous }, { runtimeStageId }],
      capture: { ...capture, commits: two }, receipt: { ...history.receipt, commits: two } });
  }
  refused({ executionTree: { ...executionTree, next: executionTree } });
  refused({ executionTree: { ...executionTree, attemptsDropped: 1 } });
  const [first, retry, parent] = executionTree.attempts;
  for (const attempts of [[first, parent], [retry, first, parent], [...executionTree.attempts, parent],
    [first, { ...retry, series: 'different' }, parent], [first, { ...retry, startedAt: 2049 }, parent],
    [first, retry, { ...parent, durationMs: 10 }]]) refused({ executionTree: { ...executionTree, attempts } });
  for (const changes of [{ version: 2 }, { stoppedAt: 1901 }, { startedAt: 999 }, { runId: 'another' },
    { parentAttemptId: 'other' }, { decision: 'reply' }, { operation: 'other' }, { source: 'another' }, { extra: 1 },
    { timeoutStatus: 503 }, { replyStatus: 301 }, { observedSeries: 'crossed' }, { commitIdx: 1 }]) {
    expect(readServiceWalk(history, { ...witness, ...changes })).toBeUndefined();
  }
  expect(readServiceWalk(history, undefined)).toBeUndefined();
  expect(readServiceWalk(undefined, witness)).toBeUndefined();
});

test('bounded admission never calls application getters', () => {
  const { recording, history } = fixture();
  const witness = captureServiceWait(recording, match);
  let calls = 0;
  const bad = { get value() { calls++; return 1; } };
  expect(captureServiceWait({ ...recording, nativeSnapshot: bad }, match)).toBeUndefined();
  expect(readServiceWalk({ ...history, capture: bad }, witness)).toBeUndefined();
  expect(readServiceWalk(history, bad)).toBeUndefined();
  expect(readServiceWalk({ ...history, extra: Array(5001).fill(0) }, witness)).toBeUndefined();
  expect(calls).toBe(0);
});

test('contradictory failure decisions cannot support a saved deadline on capture or reopen', () => {
  const { recording, history } = fixture();
  const witness = captureServiceWait(recording, match);
  expect(witness).toBeDefined();
  const root = history.executionTree;
  for (const change of [{ next: 'done' }, { reason: 'answered' }, { next: 'retry', reason: 'retryable' }]) {
    const executionTree = { ...root, attempts: [{ ...root.attempts[0], ...change }, ...root.attempts.slice(1)] };
    expect(captureServiceWait({ ...recording, nativeSnapshot: { ...recording.nativeSnapshot, executionTree } }, match)).toBeUndefined();
    expect(readServiceWalk({ ...history, executionTree }, witness)).toBeUndefined();
  }
});

test('a recorded retry decision with its explicit attempt ceiling is valid', () => {
  const { recording } = fixture();
  const native = recording.nativeSnapshot;
  const [a,b,c] = native.executionTree.attempts;
  const attempts = [{ ...a, of: 2, next: 'retry', reason: 'retryable' }, { ...b, of: 2 }, c];
  const changed = { ...recording, physicalEvidence: recording.physicalEvidence.map(p => ({ ...p, reportedMaximum: 2 })),
    nativeSnapshot: { ...native, executionTree: { ...native.executionTree, attempts } } };
  expect(captureServiceWait(changed, match)).toBeDefined();
  const stale = { ...native.executionTree, attempts: [{ ...a, of: 2 }, ...attempts.slice(1)] };
  expect(captureServiceWait({ ...changed, nativeSnapshot: { ...native, executionTree: stale } }, match)).toBeUndefined();
});

test('a circuit refusal is not an observed 504 even when marked failed', () => {
  const { recording } = fixture();
  const [first, ...rest] = recording.boundaryEvidence;
  const boundaryEvidence = [{ ...first, code: 'CIRCUIT_OPEN' }, ...rest];
  expect(captureServiceWait({ ...recording, boundaryEvidence }, match)).toBeUndefined();
});
