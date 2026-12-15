// ci: checks.3 order=146
// Exercise the hosted-runner mirror helper against fixture files, without sudo or network access.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const dir = mkdtempSync(join(tmpdir(), 'apt-mirror-'));
const helper = readFileSync(fileURLToPath(new URL('./ci-apt-mirror.sh', import.meta.url)), 'utf8');
const mirrors = join(dir, 'mirrors.txt'), script = join(dir, 'helper.sh'), bin = join(dir, 'bin'), sources = join(dir, 'sources.list.d');
// Relocate only the helper's fixed system paths (the mirror list and the apt sources directory, so the runner's own
// apt sources are never read or renamed); run the rest of its actual shell code unchanged.
assert.equal(helper.split('/etc/apt/apt-mirrors.txt').length - 1, 2);
assert.equal(helper.split('/etc/apt/sources.list.d/').length - 1, 2);
writeFileSync(script, helper.replaceAll('/etc/apt/apt-mirrors.txt', mirrors).replaceAll('/etc/apt/sources.list.d/', sources + '/'));
assert.ok(!readFileSync(script, 'utf8').includes('/etc/apt/'), 'no system apt path is left in the script under test');
mkdirSync(bin);
writeFileSync(join(bin, 'curl'), '#!/bin/sh\nexit "${PROBE_EXIT:-0}"\n', { mode: 0o755 });
writeFileSync(join(bin, 'sudo'), '#!/bin/sh\nexec "$@"\n', { mode: 0o755 });
const run = (probe = '0') => {
  const r = spawnSync('bash', [script], { encoding: 'utf8', env: { ...process.env, PATH: bin + ':' + process.env.PATH, PROBE_EXIT: probe } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};
try {
  assert.match(run(), /left as they are/, 'a runner with no mirrorlist (and no sources directory) is unchanged');
  // Microsoft's package source (both formats) is renamed to .disabled with its content kept; other sources are untouched.
  mkdirSync(sources);
  const msList = 'deb [arch=amd64] https://packages.microsoft.com/ubuntu/24.04/prod noble main\n';
  const msSources = 'Types: deb\nURIs: https://packages.microsoft.com/ubuntu/24.04/prod\nSuites: noble\nComponents: main\n';
  const other = 'deb http://ppa.launchpad.net/example/ppa/ubuntu noble main\n';
  writeFileSync(join(sources, 'microsoft-prod.list'), msList);
  writeFileSync(join(sources, 'microsoft-prod.sources'), msSources);
  writeFileSync(join(sources, 'other.list'), other);
  const out = run();
  assert.match(out, /disabled .*microsoft-prod\.list/);
  assert.match(out, /disabled .*microsoft-prod\.sources/);
  assert.deepEqual(readdirSync(sources).sort(), ['microsoft-prod.list.disabled', 'microsoft-prod.sources.disabled', 'other.list']);
  assert.equal(readFileSync(join(sources, 'microsoft-prod.list.disabled'), 'utf8'), msList, 'the .list content is kept');
  assert.equal(readFileSync(join(sources, 'microsoft-prod.sources.disabled'), 'utf8'), msSources, 'the .sources content is kept');
  assert.equal(readFileSync(join(sources, 'other.list'), 'utf8'), other, 'an unrelated source is untouched');
  assert.doesNotMatch(run(), /disabled /, 'a repeat run renames nothing');
  assert.deepEqual(readdirSync(sources).sort(), ['microsoft-prod.list.disabled', 'microsoft-prod.sources.disabled', 'other.list'], 'a repeat run leaves the sources as they are');
  const original = 'http://azure.archive.ubuntu.com/ubuntu/\tpriority:1\nhttp://us-east-2.ec2.archive.ubuntu.com/ubuntu/\tpriority:1\nhttps://archive.ubuntu.com/ubuntu/\tpriority:2\nhttps://security.ubuntu.com/ubuntu/\tpriority:3\n';
  writeFileSync(mirrors, original);
  run('1');
  assert.equal(readFileSync(mirrors, 'utf8'), original, 'a failed health probe leaves the mirror list alone');
  run();
  const first = readFileSync(mirrors, 'utf8');
  assert.ok(!first.includes('azure.archive.ubuntu.com'));
  const rows = first.trim().split('\n');
  const priority = line => Number(/priority:(\d+)/.exec(line)?.[1] ?? Infinity);
  assert.ok(rows[0].startsWith('http://mirrors.edge.kernel.org/ubuntu/'));
  assert.ok(rows.slice(1).every(row => priority(rows[0]) < priority(row)), 'the checked mirror outranks EC2; no random download fan-out to a tied mirror');
  assert.ok(first.includes('us-east-2.ec2.archive.ubuntu.com'), 'EC2 remains a fallback');
  assert.ok(first.includes('https://archive.ubuntu.com/ubuntu/\tpriority:2'));
  assert.ok(first.includes('https://security.ubuntu.com/ubuntu/\tpriority:3'));
  run();
  assert.equal(readFileSync(mirrors, 'utf8'), first, 're-running does not duplicate the preferred mirror');
  console.log('PASS: Microsoft sources disabled in the fixture only (content kept, others untouched, repeat-safe); preferred mirror outranks EC2, fallbacks retained, failed probe and missing file unchanged');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
