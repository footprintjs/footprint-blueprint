// Read-only: never import the publisher or a package dependency here.
import assert from 'node:assert/strict';
import { assertArchive, registryState } from './guards.mjs';

const budgetMs = 450_000; // Leave 150 seconds of the 10-minute job for setup and publication.
const transientStatus = new Set([404, 408, 429, 500, 502, 503, 504]);
const transientCode = new Set(['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET']);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function retryDelay(response) {
  const delay = response.headers.get('retry-after');
  if (delay !== null) {
    if (/^\d+$/.test(delay)) return Number(delay) * 1000;
    const until = Date.parse(delay);
    if (Number.isFinite(until)) return Math.max(0, until - Date.now());
  }
  if (response.status !== 404) return 0;
  const match = /(?:^|,)\s*max-age\s*=\s*(\d+)\s*(?:,|$)/i.exec(response.headers.get('cache-control') ?? '');
  const age = response.headers.get('age');
  if (!match || !/^\d+$/.test(age ?? '')) return 0;
  const remaining = Number(match[1]) - Number(age);
  return Number.isFinite(remaining) && remaining > 0 ? (remaining + 1) * 1000 : 0;
}

// Only transport and temporary HTTP failures may transition to waiting. A
// malformed response, redirect or failed identity check is terminal.
async function read(url, format, timeout, request) {
  try {
    const response = await request(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(timeout) });
    if (transientStatus.has(response.status)) {
      await response.body?.cancel();
      return { pending: response.status, delay: retryDelay(response) };
    }
    assert.equal(response.status, 200, 'Registry read refused. Check registry access before verifying again.');
    return { value: await response[format]() };
  } catch (error) {
    if (error.name === 'TimeoutError' || transientCode.has(error.cause?.code ?? error.code)) {
      return { pending: 'transport', delay: 0 };
    }
    throw error;
  }
}

/** One monotonic deadline covers both registry URLs, including all GETs and sleeps. */
export async function verifyReadback(expected, {
  request = fetch, now = () => performance.now(), sleep = wait, report = () => {}, initial, retry = true,
} = {}) {
  const start = now();
  const remaining = () => budgetMs - (now() - start);
  const metadata = `https://registry.npmjs.org/${encodeURIComponent(expected.name)}/${encodeURIComponent(expected.version)}`;
  if (initial !== undefined) registryState(200, initial, expected);
  let manifest = initial;
  let backoff = 2000;
  for (let attempt = 1; attempt <= 32; attempt++) {
    const timeout = Math.min(15_000, Math.floor(remaining()));
    if (timeout < 1) break;
    const step = manifest ? 'tarball' : 'metadata';
    const part = await read(manifest?.dist.tarball ?? metadata, manifest ? 'arrayBuffer' : 'json',
      timeout, request);
    if (remaining() <= 0) break;
    if (part.pending) {
      const delayMs = Math.max(backoff, part.delay);
      const canRetry = retry && attempt < 32 && delayMs < remaining();
      report({ step, attempt, status: part.pending, delayMs, canRetry });
      if (!canRetry) break;
      await sleep(delayMs);
      backoff = Math.min(30_000, backoff * 2);
      continue;
    }
    if (!manifest) {
      registryState(200, part.value, expected);
      manifest = part.value;
      backoff = 2000;
      continue;
    }
    assertArchive(Buffer.from(part.value), expected);
    return { attempts: attempt, elapsedMs: Math.round(now() - start) };
  }
  throw new Error('Registry confirmation is pending. Run the read-only verify command later. Do not resubmit publication.');
}
