import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createActionExecutor } from '../../actionExecutor.js';
import { createActionRegistry } from '../../actionRegistry.js';

const context = { tenantId: 'tenant', unitId: 'store', profileType: 'brand', userId: 'admin' };
const actions = createActionRegistry({ actions: [{
  id: 'publish', name: 'Publish', description: 'Publish', domain: 'content', category: 'workflow',
  requiredModules: [], parameters: [],
}] });

function start(timeout: number | undefined, operation = async () => 'saved') {
  const entered = Promise.withResolvers<void>();
  const pending = Promise.withResolvers<void>();
  const record = vi.fn(() => { entered.resolve(); return pending.promise; });
  const onTraceError = vi.fn();
  const write = vi.fn(operation);
  const executor = createActionExecutor(actions, undefined, {
    authorizer: () => true, traceRecorder: { record }, onTraceError,
    traceRecorderTimeoutMs: timeout, recordSinkFlushTimeoutMs: 0,
  });
  const returned = vi.fn();
  const result = executor.execute('publish', {}, context, write);
  void result.then(returned);
  return { entered: entered.promise, pending, record, onTraceError, write, returned, result };
}

describe('independent optional trace recorder deadline', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
  afterEach(() => { vi.useRealTimers(); });

  it.each([undefined, 7, 2000])('returns the acknowledged write even when recording never settles (budget %s)', async timeout => {
    const run = start(timeout);
    await run.entered;
    await vi.advanceTimersByTimeAsync((timeout ?? 250) - 1);
    expect(run.returned).not.toHaveBeenCalled();
    expect(run.onTraceError).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run.returned).toHaveBeenCalledOnce();
    expect(await run.result).toMatchObject({ status: 'success', result: 'saved' });
    expect(run.onTraceError).toHaveBeenCalledExactlyOnceWith(new Error('Trace recording is still pending'));
    expect(run.record).toHaveBeenCalledOnce();
    expect(run.write).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('allows zero wait, consumes a late rejection once and preserves the original operation failure', async () => {
    const failure = new Error('operation failed');
    const run = start(0, async () => { throw failure; });
    await run.entered;
    await vi.advanceTimersByTimeAsync(0);
    expect(run.returned).toHaveBeenCalledOnce();
    const result = await run.result;
    expect(result.status).toBe('error');
    expect(result.cause).toBe(failure);
    run.pending.reject(new Error('late recorder error'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(run.onTraceError).toHaveBeenCalledExactlyOnceWith(new Error('Trace recording is still pending'));
    expect(run.write).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['fulfilled', 'rejected'])('observes a native %s promise without reading its own then at zero wait', async state => {
    const failure = new Error('recording failed');
    const readThen = vi.fn(() => { throw new Error('unexpected then read'); });
    const onTraceError = vi.fn();
    const executor = createActionExecutor(actions, undefined, {
      authorizer: () => true, onTraceError, traceRecorderTimeoutMs: 0,
      traceRecorder: { record() {
        const native = state === 'fulfilled' ? Promise.resolve() : Promise.reject<void>(failure);
        return Object.defineProperty(native, 'then', { get: readThen });
      } },
    });
    const result = await executor.execute('publish', {}, context, async () => 'saved');
    expect(result.status).toBe('success');
    expect(readThen).not.toHaveBeenCalled();
    if (state === 'rejected') expect(onTraceError).toHaveBeenCalledExactlyOnceWith(failure);
    else expect(onTraceError).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['resolve', 'reject'] as const)('clears its timer on early %s', async outcome => {
    const run = start(20);
    await run.entered;
    await vi.advanceTimersByTimeAsync(10);
    expect(run.returned).not.toHaveBeenCalled();
    const failure = new Error('recording failed');
    if (outcome === 'reject') run.pending.reject(failure);
    else run.pending.resolve();
    expect((await run.result).status).toBe('success');
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(20);
    if (outcome === 'reject') expect(run.onTraceError).toHaveBeenCalledExactlyOnceWith(failure);
    else expect(run.onTraceError).not.toHaveBeenCalled();
  });

  it.each([-1, 0.5, NaN, Infinity, 2001, '250', null])('rejects invalid trusted budgets (%s)', value => {
    expect(() => createActionExecutor(actions, undefined, {
      traceRecorderTimeoutMs: value as number,
    })).toThrow(/traceRecorderTimeoutMs/);
  });
});
