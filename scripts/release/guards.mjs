import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// The checked manifest selects the channel. No workflow input can choose a tag.
export function releaseTag(pkg) {
  const tag = pkg.publishConfig?.tag;
  const version = pkg.version;
  assert.equal(typeof version, 'string', 'Expected a stable source version or a marked major preview.');
  if (tag === 'next') {
    const parts = /^([1-9]\d*)\.0\.0-rc\.(0|[1-9]\d*)$/.exec(version);
    assert.ok(parts && parts.slice(1).every(n => Number.isSafeInteger(Number(n))),
      'Only a canonical major release candidate may use next.');
    return 'next';
  }
  assert.equal(tag, undefined, 'Unexpected publication channel.');
  assert.ok(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)
    && version.split('.').every(n => Number.isSafeInteger(Number(n))),
    'Candidate must declare a stable source version or an explicit next preview.');
  return 'latest';
}

export function assertArchive(bytes, expected) {
  assert.equal(createHash('sha256').update(bytes).digest('hex'), expected.sha256, 'Archive differs from the reviewed release.');
  assert.equal('sha512-' + createHash('sha512').update(bytes).digest('base64'), expected.integrity, 'Archive integrity differs from the reviewed release.');
}

export function assertPackage(pkg, expected) {
  assert.equal(pkg.name, expected.name, 'Unexpected package.');
  assert.equal(pkg.version, expected.version, 'Unexpected version.');
  assert.equal(expected.tag, releaseTag(pkg) === 'next' ? 'next' : undefined, 'Channel differs from the reviewed release.');
  assert.deepEqual(pkg.dependencies, expected.dependencies, 'Release dependencies must match the reviewed exact versions.');
  assert.equal(pkg.repository?.url, expected.repository, 'Repository must match the trusted publisher.');
  assert.equal(pkg.publishConfig?.access, 'public');
  assert.equal(pkg.publishConfig?.registry, 'https://registry.npmjs.org/');
  assert.ok(Object.values(pkg.dependencies).every(value => /^\d+\.\d+\.\d+$/.test(value)), 'Only portable exact stable dependencies may be released.');
}

export function registryState(status, metadata, expected) {
  if (status === 404) return 'absent';
  assert.equal(status, 200, 'Registry lookup failed; publication must stop.');
  assertPackage(metadata, expected);
  assert.equal(metadata.dist?.integrity, expected.integrity, 'The target version already exists with different bytes.');
  const canonical = `https://registry.npmjs.org/${expected.name}/-/${expected.name}-${expected.version}.tgz`;
  assert.equal(metadata.dist?.tarball, canonical, 'Unexpected registry archive URL.');
  return 'identical';
}
