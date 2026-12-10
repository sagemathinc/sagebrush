import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// bench/odeint/trace_libm.cjs loads the compiled runtime from SB_DIST (#4388): a relative SB_DIST is taken from the
// cwd (it was required as a package name: MODULE_NOT_FOUND), an absolute one as is, and with SB_DIST unset or empty
// the script's own checkout's dist/ (it was "undefined/src/..."). The script is copied, with stand-in runtime modules
// (trivial functions, so a run takes well under a second), into a scratch tree: <tmp>/bench/odeint and <tmp>/dist.
const ROOT = join(__dirname, "..", "..");
const STUB = "for (const f of ['glibcExp', 'glibcLog', 'glibcPow', 'sin', 'cos', 'atan']) exports[f] = (x) => x;\n";

test("trace_libm.cjs: SB_DIST relative, absolute, unset or empty finds the compiled runtime", () => {
  const tmp = mkdtempSync(join(tmpdir(), "sb-trace-libm-"));
  try {
    mkdirSync(join(tmp, "bench", "odeint"), { recursive: true });
    const script = join(tmp, "bench", "odeint", "trace_libm.cjs");
    copyFileSync(join(ROOT, "bench", "odeint", "trace_libm.cjs"), script);
    for (const d of ["dist", join("work", "build")]) {
      mkdirSync(join(tmp, d, "src", "runtime"), { recursive: true });
      for (const m of ["libm.js", "crmath.js"]) writeFileSync(join(tmp, d, "src", "runtime", m), STUB);
    }
    const env = { ...process.env };
    delete env.SB_DIST;
    const cases: [string, string | undefined, string][] = [
      ["relative", "build", join(tmp, "work")],
      ["relative with ./", "./build", join(tmp, "work")],
      ["relative with ..", "../dist", join(tmp, "work")],
      ["absolute", join(tmp, "work", "build"), tmp],
      ["unset", undefined, tmpdir()],
      ["empty", "", tmpdir()],
    ];
    for (const [label, dist, cwd] of cases) {
      const r = spawnSync(process.execPath, [script], { cwd, env: dist === undefined ? env : { ...env, SB_DIST: dist }, encoding: "utf8" });
      assert.equal(r.status, 0, `${label}: ${r.stderr}`);
      assert.match(r.stdout, /^glibcExp .* ns/m, label);
      assert.match(r.stdout, /^CR\.atan .* ns/m, label);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
