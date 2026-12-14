// Exercised by pipeline.test.mjs, including on ordinary pull requests.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyReadback } from './readback.mjs';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const bytes = Buffer.from('approved bytes');
const identity = {
  name: 'fixture-package', version: '1.2.3', repository: 'git+https://github.com/fixture/package.git',
  dependencies: {}, runtime: [], githubRepository: 'fixture/package',
};
const registry = 'https://registry.npmjs.org/';
const url = registry + 'fixture-package/1.2.3';
const archiveUrl = registry + 'fixture-package/-/fixture-package-1.2.3.tgz';
const manifest = {
  ...identity, repository: { url: identity.repository }, publishConfig: { access: 'public', registry },
};
function approval(content) {
  return {
    ...identity,
    sha256: createHash('sha256').update(content).digest('hex'),
    integrity: 'sha512-' + createHash('sha512').update(content).digest('base64'),
  };
}
const metadata = expected => ({ ...manifest, dist: { integrity: expected.integrity, tarball: archiveUrl } });

// The real CLI runs in a private directory with only tar, gzip and a recording stand-in
// for npm on PATH. No real package manager, credentials or network are available.
function isolatedRunner(t, { preview = false, reviewTag, packageTag } = {}) {
  const version = preview ? '2.0.0-rc.0' : identity.version;
  const pkg = { ...manifest, version, publishConfig: { ...manifest.publishConfig, tag: packageTag } };
  const target = registry + identity.name + '/' + version;
  const tarball = registry + identity.name + '/-/' + identity.name + '-' + version + '.tgz';
  const dir = mkdtempSync(join(tmpdir(), 'readback-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'package'));
  writeFileSync(join(dir, 'package/package.json'), JSON.stringify(pkg));
  const file = join(dir, 'fixture.tgz');
  execFileSync('tar', ['-czf', file, '-C', dir, 'package']);
  const reviewed = { ...approval(readFileSync(file)), version, tag: reviewTag };
  writeFileSync(join(dir, 'reviewed.json'), JSON.stringify(reviewed));
  for (const name of ['run.mjs', 'guards.mjs', 'readback.mjs']) {
    copyFileSync(new URL(name, import.meta.url), join(dir, name));
  }
  writeFileSync(join(dir, 'tar'), '#!/bin/sh\nexec /usr/bin/tar "$@"\n', { mode: 0o755 });
  // GNU tar launches gzip by name even when reading a local archive.
  writeFileSync(join(dir, 'gzip'), '#!/bin/sh\nexec /usr/bin/gzip "$@"\n', { mode: 0o755 });
  writeFileSync(join(dir, 'npm'), '#!/bin/sh\necho "$1" >> attempts\nprintf "%s\\n" "$@" >> arguments\nexit "$FAKE_EXIT"\n', { mode: 0o755 });
  writeFileSync(join(dir, 'attempts'), '');
  const fake = join(dir, 'fake.mjs');
  writeFileSync(fake, `
    import { readFileSync } from 'node:fs';
    let time = Number(process.env.START_MS);
    Object.defineProperty(performance, 'now', { value: () => time });
    globalThis.setTimeout = (fn, delay) => { time += delay; queueMicrotask(fn); };
    globalThis.fetch = async (location, init) => {
      if ((init.method ?? 'GET') !== 'GET') throw new Error('Unexpected method');
      if (location === ${JSON.stringify(target)} && time >= 180000) {
        return Response.json(${JSON.stringify({ ...pkg, dist: { integrity: reviewed.integrity, tarball } })});
      }
      if (location === ${JSON.stringify(tarball)} && time >= 399000) {
        return new Response(readFileSync('fixture.tgz'));
      }
      return Response.json({ error: 'not found' }, {status: 404});
    };
  `);
  return (mode, env = {}) => {
    const child = spawnSync(process.execPath, ['--import', fake, 'run.mjs', mode, file], {
      cwd: dir, encoding: 'utf8', timeout: 5000,
      env: { PATH: dir, START_MS: '0', FAKE_EXIT: '0', GITHUB_REPOSITORY: identity.githubRepository,
        GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'workflow_dispatch',
        ACTIONS_ID_TOKEN_REQUEST_URL: 'https://fixture.invalid', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'fixture', ...env },
    });
    return { ...child, events: child.stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)),
      args: child.status === 0 && mode === 'publish' && child.stdout.includes('submission-attempted')
        ? readFileSync(join(dir, 'arguments'), 'utf8').trim().split('\n') : [],
      calls: readFileSync(join(dir, 'attempts'), 'utf8') };
  };
}

for (const mode of ['verify', 'publish']) {
  test(mode + ' survives delayed metadata and a separately cached archive miss', t => {
    const result = isolatedRunner(t)(mode);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.calls, mode === 'publish' ? 'publish\n' : '');
    assert.deepEqual(result.events.filter(e => e.event.startsWith('submission')).map(e => e.event),
      mode === 'publish' ? ['submission-attempted', 'submission-returned'] : []);
    const pending = result.events.filter(e => e.event === 'readback-pending');
    assert.deepEqual([...new Set(pending.map(e => e.step))], ['metadata', 'tarball']);
    assert.equal(result.events.at(-1).state, 'identical');
    assert.equal(result.events.at(-1).event, 'verified');
    assert.ok(result.events.at(-1).elapsedMs >= 399000);
  });
}

test('existing identical releases and preflight never submit', t => {
  const run = isolatedRunner(t);
  const preflight = run('preflight');
  assert.equal(preflight.status, 0, preflight.stderr);
  assert.equal(preflight.events.at(-1).state, 'absent');
  const known = run('publish', { START_MS: '400000' });
  assert.equal(known.status, 0, known.stderr);
  assert.equal(known.calls, '');
  assert.equal(known.events.at(-1).state, 'identical');
});

test('the main guard precedes submission and uncertain submission never retries', t => {
  const run = isolatedRunner(t);
  const refused = run('publish', { GITHUB_REF: 'refs/heads/other' });
  assert.notEqual(refused.status, 0);
  assert.equal(refused.calls, '');
  const uncertain = run('publish', { FAKE_EXIT: '72' });
  assert.notEqual(uncertain.status, 0);
  assert.equal(uncertain.calls, 'publish\n');
  assert.deepEqual(uncertain.events.map(e => e.event), ['submission-attempted']);
});

const approved = approval(bytes);
const identityReply = () => Response.json(metadata(approved));
const missing = (status = 404, headers = {}) => new Response(null, { status, headers });
function simulate(responses, options = {}) {
  const urls = [], attempts = [];
  let time = 0;
  const run = () => verifyReadback(approved, {
    request: async (target, init) => {
      assert.equal(init.method, 'GET');
      assert.equal(init.redirect, 'error');
      assert.ok(init.signal instanceof AbortSignal);
      urls.push(target);
      return responses.shift()();
    },
    sleep: async delay => { time += delay; },
    now: () => time, report: e => attempts.push(e), ...options,
  });
  return { urls, attempts, run };
}

test('negative cache lifetime, throttling and temporary GET failures use the same deadline', async () => {
  const sim = simulate([
    () => missing(404, { 'cache-control': 'public, max-age=300', age: '151' }),
    () => missing(429, { 'retry-after': '12' }), identityReply,
    () => missing(404, { 'cache-control': 'max-age=300', age: '96' }),
    () => { throw new TypeError('failed', { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } }); },
    () => missing(503), () => new Response(bytes),
  ]);
  const result = await sim.run();
  assert.deepEqual(sim.urls, [url, url, url, archiveUrl, archiveUrl, archiveUrl, archiveUrl]);
  assert.deepEqual(sim.attempts.map(e => e.delayMs), [150000, 12000, 205000, 4000, 8000]);
  assert.equal(result.elapsedMs, 379000);
});

test('a single budget covers both endpoints and cannot accept a late success', async () => {
  const slow = simulate([() => missing(404, { 'retry-after': '300' }), identityReply,
    () => missing(429, { 'retry-after': '160' })]);
  await assert.rejects(slow.run, /confirmation is pending/);
  assert.equal(slow.attempts.at(-1).canRetry, false);
  let time = 0;
  const late = simulate([identityReply, () => { time += 451000; return new Response(bytes); }], { now: () => time });
  await assert.rejects(late.run, /confirmation is pending/);
  const never = simulate(Array(35).fill(() => missing()));
  await assert.rejects(never.run, /confirmation is pending/);
  assert.ok(never.urls.length < 32);
});

test('access refusal, changed identity, malformed data, wrong URL or wrong bytes stop immediately', async () => {
  const wrong = metadata(approved);
  for (const responses of [
    [() => missing(403)], [() => new Response('{')],
    [() => Response.json({ ...wrong, version: '1.2.4' })],
    [() => Response.json({ ...wrong, dist: { ...wrong.dist, integrity: 'sha512-other' } })],
    [() => Response.json({ ...wrong, dist: { ...wrong.dist, tarball: archiveUrl + '?different' } })],
    [identityReply, () => new Response('wrong bytes')],
  ]) {
    const sim = simulate(responses);
    await assert.rejects(sim.run);
    assert.equal(sim.attempts.length, 0);
  }
});

test('publisher binds the npm tag to the reviewed channel and rejects mismatches before submission', t => {
  for (const [preview, tag] of [[false, undefined], [true, 'next']]) {
    const result = isolatedRunner(t, { preview, packageTag: tag, reviewTag: tag })('publish');
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.calls, 'publish\n');
    assert.deepEqual(result.args.filter(a => a.startsWith('--tag')), ['--tag=' + (tag ?? 'latest')]);
    assert.ok(result.args.includes('--provenance'));
    assert.ok(result.args.includes('--ignore-scripts'));
    assert.equal(result.events.at(-1).event, 'verified');
  }
  for (const [preview, packageTag, reviewTag] of [
    [true, 'next', undefined], [true, undefined, 'next'], [true, 'latest', 'latest'],
    [true, 'next', 'latest'], [false, 'next', 'next'], [false, undefined, 'other'],
  ]) {
    const result = isolatedRunner(t, { preview, packageTag, reviewTag })('publish');
    assert.notEqual(result.status, 0);
    assert.equal(result.calls, '');
    assert.deepEqual(result.events, []);
  }
});
