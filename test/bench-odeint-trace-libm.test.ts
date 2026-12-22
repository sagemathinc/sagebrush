import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// bench/odeint/trace_libm.cjs loads the compiled runtime from SB_DIST (#4388): a relative SB_DIST is taken from the
// cwd (it was required as a package name: MODULE_NOT_FOUND), an absolute one as is, and with SB_DIST unset or empty
// the script's own checkout's dist/ (it was "undefined/src/..."). The script is copied, with stand-in runtime modules
// (trivial functions, so a run takes well under a second), into a scratch tree: <tmp>/bench/odeint, the default
// <tmp>/dist and two others. Each stand-in prints the file it was loaded from, so a run shows which build it used
// (never the default unless SB_DIST asks for none), and exports only its own module's functions, so crmath.js loaded
// as libm.js (or the reverse) fails as it does with the compiled runtime.
const ROOT = join(__dirname, "..", "..");
const STUBS: Record<string, string[]> = { "libm.js": ["glibcExp", "glibcLog", "glibcPow"], "crmath.js": ["sin", "cos", "atan"] };
const stub = (fs: string[]) => `console.log("loaded " + __filename);\nfor (const f of ${JSON.stringify(fs)}) exports[f] = (x) => x;\n`;

test("trace_libm.cjs: SB_DIST relative, absolute, unset or empty finds the compiled runtime", () => {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), "sb-trace-libm-")));
  try {
    mkdirSync(join(tmp, "bench", "odeint"), { recursive: true });
    const script = join(tmp, "bench", "odeint", "trace_libm.cjs");
    copyFileSync(join(ROOT, "bench", "odeint", "trace_libm.cjs"), script);
    for (const d of ["dist", join("work", "build"), "other"]) {
      mkdirSync(join(tmp, d, "src", "runtime"), { recursive: true });
      for (const [m, fs] of Object.entries(STUBS)) writeFileSync(join(tmp, d, "src", "runtime", m), stub(fs));
    }
    const env = { ...process.env };
    delete env.SB_DIST;
    // [label, SB_DIST, cwd, the build it must load]
    const cases: [string, string | undefined, string, string][] = [
      ["relative", "build", join(tmp, "work"), join(tmp, "work", "build")],
      ["relative with ./", "./build", join(tmp, "work"), join(tmp, "work", "build")],
      ["relative with ..", "../other", join(tmp, "work"), join(tmp, "other")],
      ["absolute", join(tmp, "other"), join(tmp, "work"), join(tmp, "other")],
      ["unset", undefined, join(tmp, "work"), join(tmp, "dist")],
      ["empty", "", join(tmp, "work"), join(tmp, "dist")],
    ];
    for (const [label, dist, cwd, want] of cases) {
      const r = spawnSync(process.execPath, [script], { cwd, env: dist === undefined ? env : { ...env, SB_DIST: dist }, encoding: "utf8" });
      assert.equal(r.status, 0, `${label}: ${r.stderr}`);
      assert.match(r.stdout, /^glibcExp .* ns/m, label);
      assert.match(r.stdout, /^CR\.atan .* ns/m, label);
      const loaded = r.stdout.split("\n").filter((l) => l.startsWith("loaded ")).map((l) => l.slice(7));
      assert.deepEqual(loaded, Object.keys(STUBS).map((m) => join(want, "src", "runtime", m)), label);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
