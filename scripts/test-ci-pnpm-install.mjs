// ci: checks.6 order=38
// scripts/ci-pnpm-install.sh against a fake pnpm: a success, a hang killed and retried, a failure then a success, two
// failures, a child left running after a successful install (killed with its attempt, never outliving the step), and
// the step's process group terminated mid-install (the attempt, in its own group, is killed too).
// Also: ci.yml calls no bare `pnpm install --frozen-lockfile` any more.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const script = join(root, "scripts", "ci-pnpm-install.sh");
let n = 0;

// the fake pnpm: each call appends a line to $CALLS; its behaviour for call k is the k-th word of $PLAN
// (ok, fail, hang, linger: succeed but leave a child that writes $LEFT after 3 s, slow: write $LEFT after 2 s, then
// succeed); term: the step's process group gets SIGTERM 0.8 s in, as a cancelled run's step does
function run(plan, timeout = 2, term = false) {
  const d = mkdtempSync(join(tmpdir(), "sb-pnpm-wrap-"));
  writeFileSync(join(d, "pnpm"), `#!/bin/bash
[ "$*" = "install --frozen-lockfile" ] || { echo "unexpected args: $*" >&2; exit 9; }
echo call >> "$CALLS"; k=$(wc -l < "$CALLS"); set -- $PLAN; eval "what=\\\${$k:-ok}"
case "$what" in
  ok) exit 0;;
  fail) exit 1;;
  hang) exec sleep 60;;
  linger) (sleep 3; echo still-here > "$LEFT") & exit 0;;
  slow) sleep 2; echo late > "$LEFT"; exit 0;;
esac
`);
  chmodSync(join(d, "pnpm"), 0o755);
  const calls = join(d, "calls"), left = join(d, "left");
  writeFileSync(calls, "");
  const t0 = Date.now();
  const argv = term
    ? ["-c", 'set -m; bash "$0" & p=$!; sleep 0.8; kill -TERM -- "-$p"; wait "$p"; echo "rc=$?"; sleep 3', script]
    : [script];
  const r = spawnSync("bash", argv, { cwd: d, encoding: "utf8", timeout: 60000,
    env: { PATH: `${d}:${process.env.PATH}`, PNPM_INSTALL_TIMEOUT: String(timeout), PLAN: plan, CALLS: calls, LEFT: left } });
  return { status: r.status, out: r.stdout + r.stderr, calls: readFileSync(calls, "utf8").trim().split("\n").filter(Boolean).length,
           secs: (Date.now() - t0) / 1000, left };
}

let r = run("ok");
assert.equal(r.status, 0); assert.equal(r.calls, 1, "one attempt"); assert.ok(!r.out.includes("::warning")); n += 3;

r = run("hang ok");
assert.equal(r.status, 0, "a hung attempt is killed and the retry succeeds"); assert.equal(r.calls, 2);
assert.match(r.out, /::warning title=pnpm install::.*attempt 1 of 2/); assert.ok(r.secs < 20, `bounded: ${r.secs} s`); n += 4;

r = run("fail ok");
assert.equal(r.status, 0); assert.equal(r.calls, 2); n += 2;

r = run("fail fail");
assert.equal(r.status, 1, "two failures fail the step"); assert.equal(r.calls, 2, "never a third attempt");
assert.match(r.out, /attempt 2 of 2/); n += 3;

r = run("hang hang");
assert.equal(r.status, 1); assert.equal(r.calls, 2); assert.ok(r.secs < 30, `both attempts bounded: ${r.secs} s`); n += 3;

// a child the install leaves running is killed with its attempt: 4 s after the wrapper returns, it never wrote
r = run("linger");
assert.equal(r.status, 0);
spawnSync("sleep", ["4"]);
assert.ok(!existsSync(r.left), "the install's leftover child outlived the step"); n += 2;

// the step's process group terminated mid-install (Codex, da02180a and 0fa6b42c): the wrapper exits 143 and the
// attempt, in its own group, never writes, 3 s after the wrapper's exit
r = run("slow", 30, true);
assert.match(r.out, /rc=143/);
assert.ok(!existsSync(r.left), "the install outlived its step's termination"); n += 2;

// every install in ci.yml goes through the wrapper
const ci = readFileSync(join(root, ".github", "workflows", "ci.yml"), "utf8");
assert.ok(!/pnpm install --frozen-lockfile/.test(ci), "a bare pnpm install in ci.yml"); n++;
assert.ok((ci.match(/ci-pnpm-install\.sh/g) ?? []).length >= 20); n++;
// (the size gate's installs run in another worktree, so they name this checkout's copy)
assert.equal((ci.match(/"\$GITHUB_WORKSPACE\/scripts\/ci-pnpm-install\.sh"/g) ?? []).length, 2); n++;

console.log(`ci-pnpm-install: ${n} checks pass`);
