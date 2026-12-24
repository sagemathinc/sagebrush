import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as C from "../src/compile";
import { keep, problems, tuning } from "../src/jit/auto";
import { auto } from "../src/jit/state";

// Functions compiled without a marker (src/jit/auto.ts, design/jit-auto.md). The generated programs run through it in
// jit-differential.test.ts; here are the rules around it.
const CLI = join(__dirname, "..", "src", "cli.js");
const cli = (args: string[], on: boolean) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", env: { ...process.env, SAGEBRUSH_AUTO_JIT: on ? "1" : "0" } });
const both = (code: string) => {
  const [off, on] = [false, true].map(x => { const r = cli(["-c", code], x); assert.equal(r.stderr, ""); return r.stdout; });
  assert.equal(on, off);
  return on;
};

test("off by default; on, a hot function is compiled and _njit.report() lists it", () => {
  const code = `
import numpy as np, _njit
def total(a):
    s = 0.0
    for x in a: s += x
    return float(s)
a = np.arange(5000.) * 0.1
print(total(a), total(a), _njit.report().split(",")[0])
`;
  const env = { ...process.env }; delete env.SAGEBRUSH_AUTO_JIT;
  const plain = execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", env }).trim().split(" ");
  assert.equal(plain.length, 2);
  const r = cli(["-c", code], true).stdout.trim();
  assert.ok(r.startsWith(plain.join(" ") + " total (not marked): 2 compiled calls"), r);
});

test("what a program can see is the same: stores undone whole, errors, recursion depth, changed globals", () => {
  // (a store that ends the function is recorded too: the NaN rule can undo a call at its very end)
  assert.equal(both(`
import numpy as np
def f(a, x):
    y = 1.0
    for i in range(len(a)): y += a[i]
    a[:] = y
    return x
nan = np.float64("nan")
for k in range(3):
    a = np.zeros(1001); r = f(a, nan)
    print(a[0], a[1000], r is nan)
`), "1.0 1.0 True\n".repeat(3));
  both(`
import numpy as np, traceback, math
def neg(a, out):
    s = 0.0
    for i in range(len(a)):
        out[i] = i
        if a[i] < 0: raise ValueError(f"negative at {i}")
        s += math.sqrt(a[i])
    return float(s)
a = np.ones(3000); a[2000] = -1
for k in range(4):
    out = np.zeros(3000)
    try: neg(a, out)
    except ValueError: print(traceback.format_exc(), out[1999:2002])
scale = 2
def g(a):
    s = 0
    for i in range(len(a)): s += i * scale
    return float(s)
print(g(a), g(a)); scale = 2.5; print(g(a)); scale = "x"
try: g(a)
except TypeError as e: print(e)
sqrt = math.sqrt; math.sqrt = lambda x: 7.0
print(neg(np.ones(3000), out)); math.sqrt = sqrt; print(neg(np.ones(3000), out))
`);
  assert.equal(both(`
import sys
sys.setrecursionlimit(100000)
def deep(n):
    for i in range(1): pass
    return 0 if n == 0 else deep(n - 1) + 1
print(deep(3000), deep(3000))
`), "3000 3000\n");
});

test("a module is not read from another setting's cache", () => {
  const dir = mkdtempSync(join(tmpdir(), "jit-auto-"));
  try {
    writeFileSync(join(dir, "loopmod.py"), "def total(a):\n    s = 0.0\n    for x in a: s += x\n    return s\n");
    writeFileSync(join(dir, "main.py"), "import numpy as np, _njit, loopmod\na = np.arange(5000.)\nloopmod.total(a); loopmod.total(a)\nprint('not marked' in _njit.report())\n");
    for (const on of [false, true, false, true]) assert.equal(cli([join(dir, "main.py")], on).stdout, on ? "True\n" : "False\n");
  } finally { rmSync(dir, { recursive: true }); }
});

const LOOP = `
import numpy as np
def f(a, out):
    s = 0.0
    for i in range(len(a)):
        s += a[i]
        out[i] = s
    return float(s)
a = np.arange(1501.) + 0.5
def fresh(): return np.zeros(1501)
`;
for (const [what, spoil, why] of [
  ["result", (r: any) => typeof r === "number" ? r + 1 : r, /^Compiled: 1126501\.5\. Python: 1126500\.5\.$/m],
  ["store", (r: any, args: any[]) => { args[2].data[3] = 99; return r; }, /^Element 3 of an array it stores into differs: compiled 99, Python 8\.$/m],
] as const)
  test(`a wrong ${what}, put into the compiled code on purpose, is caught, corrected and reported, and the function stays with Python`, async () => {
    await C.initParser();
    C.R.importModule("sys").path.push(C.libDir());
    const old = { ...tuning }, report = keep.report, cache = process.env.XDG_CACHE_HOME, dir = mkdtempSync(join(tmpdir(), "jit-auto-"));
    const lines: string[] = [], say = C.R.jitProblem;
    auto.on = true; tuning.check = Infinity; process.env.XDG_CACHE_HOME = dir;
    C.R.jitProblem = (l: string) => { lines.push(l); };
    try {
      const m = C.execModule(LOOP, `<auto ${what}>`, "auto_" + what), hot = m.f.$hot;
      const call = () => { const out = m.fresh(), r = m.f(m.a, out); return [r, out.data[3], out.data[1499]]; };
      const right = [1126500.5, 8, 1125000];
      assert.deepEqual(call(), right);
      assert.ok(hot.d.jit > 0 && hot.checks > 0);
      assert.deepEqual(problems, []);
      for (const { code } of hot.d.specs.values()) if (code) {
        const run = code.run;
        code.run = (...args: any[]) => spoil(run.apply(code, args), args);
      }
      const before = hot.d.jit;
      assert.deepEqual(call(), right, "the interpreter's result is the one returned");
      assert.equal(problems.length, 1);
      assert.match(problems[0], why);
      assert.match(problems[0], /def f\(a, out\):/);
      const [file] = readdirSync(join(dir, "sagebrush", "jit-reports"));
      assert.equal(readFileSync(join(dir, "sagebrush", "jit-reports", file), "utf8"), problems[0]);
      assert.equal(lines.length, 1);
      assert.ok(lines[0].includes(file) && lines[0].includes("Nothing was sent anywhere"), lines[0]);
      for (let k = 0; k < 3; k++) assert.deepEqual(call(), right);
      assert.ok(hot.d.jit <= before + 1 && !hot.on, "it is not compiled again");
      assert.equal(problems.length, 1);
    } finally {
      Object.assign(tuning, old); auto.on = false; keep.report = report; C.R.jitProblem = say; problems.length = 0;
      if (cache === undefined) delete process.env.XDG_CACHE_HOME; else process.env.XDG_CACHE_HOME = cache;
      rmSync(dir, { recursive: true });
    }
  });
