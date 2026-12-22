// ci: checks.3 order=155
// Exercise CI's browser-install wrapper (scripts/ci-browser-install.sh) with stub commands: no sudo, apt or network.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';

const script = fileURLToPath(new URL('./ci-browser-install.sh', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'browser-install-'));
const log = join(dir, 'log'), count = join(dir, 'count'), lockA = join(dir, 'lock-a'), lockB = join(dir, 'lock-b');
const install = join(dir, 'install.sh'), dpkg = join(dir, 'dpkg'), restore = join(dir, 'restore');
// The install stub: its Nth run (N counted in a file) follows the Nth letter of $PLAN.
//   o: exit 0; f: exit 3; h: hang (a child sleep holds lockA's path open, so a stray child would be visible).
writeFileSync(install, `#!/bin/bash
n=$(( $(cat "${count}" 2>/dev/null || echo 0) + 1 )); echo $n > "${count}"
echo "install $n" >> "${log}"
case "\${PLAN:\$((n - 1)):1}" in
  o) exit 0 ;;
  h) sleep 1000 > /dev/null 2>&1 & echo $! > "${dir}/child"; wait ;;
  *) exit 3 ;;
esac
`, { mode: 0o755 });
writeFileSync(dpkg, `#!/bin/sh\necho "dpkg $*" >> "${log}"\nexit "\${DPKG_EXIT:-0}"\n`, { mode: 0o755 });
writeFileSync(restore, `#!/bin/sh\necho restore >> "${log}"\n`, { mode: 0o755 });
writeFileSync(lockA, '');
writeFileSync(lockB, '');

const holdLock = (file, seconds) => spawn('python3', ['-c',
  'import fcntl, sys, time; f = open(sys.argv[1], "r+"); fcntl.lockf(f, fcntl.LOCK_EX); time.sleep(float(sys.argv[2]))', file, String(seconds)],
  { stdio: 'ignore' });
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const run = (plan, env = {}, limit = '30') => {
  rmSync(log, { force: true });
  rmSync(count, { force: true });
  const r = spawnSync('bash', [script, limit, '--', install], {
    encoding: 'utf8',
    env: { ...process.env, PLAN: plan, SB_SUDO: '', SB_DPKG: dpkg, SB_RESTORE: restore, SB_LOCKS: `${lockA} ${lockB}`,
      SB_LOCK_WAIT: '20', SB_STOP_WAIT: '1', ...env },
  });
  return { status: r.status, out: r.stdout + r.stderr, log: existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [] };
};

try {
  // A first install that succeeds: nothing else runs.
  let r = run('o');
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.log, ['install 1']);

  // A failed first install: dpkg setup is finished, the mirrors restored, and the second install succeeds.
  r = run('fo');
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.log, ['install 1', 'dpkg --configure -a', 'restore', 'install 2']);

  // A hung first install: only its own processes are stopped. An unrelated process (another apt-get on the machine)
  // is left running.
  const unrelated = spawn('sleep', ['1000'], { stdio: 'ignore' });
  r = run('ho', {}, '2');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /still running after 2s/);
  assert.deepEqual(r.log, ['install 1', 'dpkg --configure -a', 'restore', 'install 2']);
  const child = Number(readFileSync(join(dir, 'child'), 'utf8'));
  assert.ok(!alive(child), "the hung install's own child was stopped");
  assert.ok(alive(unrelated.pid), 'an unrelated process was not signalled');
  unrelated.kill();

  // A lock held after the failure (by another process, as a list or archive lock would be): the retry waits for it.
  const holder = holdLock(lockB, 3);
  const t0 = Date.now();
  r = run('fo');
  assert.equal(r.status, 0, r.out);
  assert.ok(Date.now() - t0 >= 2000, 'it waited for the held lock');
  assert.deepEqual(r.log, ['install 1', 'dpkg --configure -a', 'restore', 'install 2']);
  holder.kill();

  // A lock that is never released: a bounded wait, then failure.
  const stuck = holdLock(lockA, 30);
  r = run('fo', { SB_LOCK_WAIT: '2' });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /locks still held after 2s/);
  assert.deepEqual(r.log, ['install 1']);
  stuck.kill();

  // dpkg --configure -a that keeps failing: a loud failure, with no install attempted on a broken dpkg.
  r = run('fo', { DPKG_EXIT: '2' });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /dpkg --configure -a failed three times/);
  assert.equal(r.log.filter((l) => l.startsWith('install')).length, 1);

  // Retries that all fail: three of them, then failure.
  r = run('ffff');
  assert.equal(r.status, 1, r.out);
  assert.deepEqual(r.log.filter((l) => l.startsWith('install')), ['install 1', 'install 2', 'install 3', 'install 4']);

  console.log('ci-browser-install: 7 cases pass');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
