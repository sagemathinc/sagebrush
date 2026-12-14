import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// hasattr(x, name) and getattr(x, name, default), which answer a plain miss without building an AttributeError
// (object.ts getattrOpt): what counts as absent and what propagates, for properties and descriptors, __getattr__,
// __getattribute__, unset __slots__, properties without a getter, classes and metaclasses, super(), builtins, PEP 562 modules and NumPy arrays.
// test/getattr_default_cases.py; its .out is CPython 3.14.10's with NumPy 2.5.1 (python3 -I).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/getattr_default_cases.py");
const OUT = join(ROOT, "test/getattr_default_cases.out");

test("hasattr() and getattr() with a default: AttributeError (and only it) means absent, as CPython 3.14.10's", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8", timeout: 60_000 }).split("\n");
  assert.ok(want.length > 150, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `getattr_default_cases.py line ${i + 1}`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10 with NumPy, prints the committed .out)
test("getattr_default_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-I", "-c", "import sys, numpy; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return t.skip("no python3 with NumPy");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// A miss on an unset slot or a property without a getter (the descriptor's own AttributeError, which no user code
// raises) builds no exception: Error.captureStackTrace, counted in the CLI's process, is called as often for 300
// probes as for none (hasattr, getattr with a default, __getstate__, a keyword class pattern)
test("hasattr()/getattr() default on an unset slot or a getterless property capture no traceback", () => {
  const COUNT = "data:text/javascript,let n=0;const c=Error.captureStackTrace;Error.captureStackTrace=function(...a){n++;return c.apply(this,a)};process.on('exit',()=>process.stderr.write('CAPTURES '+n+'\\n'))";
  const src = (n: number) => [
    "class S:\n    __slots__ = ('x',)\n    __match_args__ = ('x',)",
    "class P:\n    x = property()",
    "s, p = S(), P()",
    `for _ in range(${n}):`,
    "    hasattr(s, 'x'); getattr(s, 'x', None); s.__getstate__(); hasattr(p, 'x'); getattr(p, 'x', None)",
    "    match s:\n        case S(x=_): raise SystemExit('matched')",
  ].join("\n");
  const captures = (n: number): number => {
    const r = spawnSync(process.execPath, ["--import", COUNT, CLI, "-c", src(n)], { encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
    const m = /CAPTURES (\d+)/.exec(r.stderr);
    assert.ok(m, r.stderr);
    return Number(m[1]);
  };
  assert.equal(captures(300), captures(0));
});
