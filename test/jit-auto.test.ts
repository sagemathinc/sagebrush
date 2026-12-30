import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as C from "../src/compile";
import { keep, problems, tuning } from "../src/jit/auto";
import { auto, watch } from "../src/jit/state";
import { notebookSession } from "../src/notebook-session";
import { FloatBox } from "../src/runtime/object";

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

// (that the compiler is not fetched for them: web/test-jit-auto.mjs)
test("a hot function called with a list or an object says why it stays with Python, and is left alone", () => {
  const { stdout, stderr } = cli(["-c", `
import _njit
class P: pass
def f(a, n):
    s = 0
    for x in range(n): s += x
    return s
def g(n, p):
    s = 0
    for x in range(n): s += x
    return s
for k in range(20): f([1], 200000); g(200000, P())
print(_njit.report())
print(f(1, 200000), _njit.stats(f)[0])
`], true);
  assert.equal(stderr, "");
  assert.match(stdout, /a is of type list, which is not supported/);
  assert.match(stdout, /p is of type P, which is not supported/);
  assert.ok(stdout.endsWith("\n19999900000 0\n"), stdout);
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

test("a number or tuple that a call returns is the object Python would return", () => {
  // (Codex on #23697: `ident(a, x) is x`, also through a callee, out of a tuple, and of a global or default)
  const out = both(`
import numpy as np
K = np.float64(7.5)
def ident(a, x):
    for i in range(1): y = x
    return y
def pair(a, x):
    for i in range(1): y = a[i]
    return y, y
def inner(a, x):
    for i in range(1): y = x
    return y
def outer(a, x):
    for i in range(1): y = inner(a, x)
    return y
def tup(a, x):
    for i in range(1): y = x[0]
    return y
def glob(a, x):
    for i in range(1): y = K
    return y
def deflt(a, x=np.float64(2.5)):
    for i in range(1): y = x
    return y
def largest(a, x):
    for i in range(len(a)): x = max(x, a[i])
    return x
a = np.ones(1001)
for x in np.float64(3), np.int64(4), np.float32(2), (1, 2), (1.5, np.float64(2)), 3.0, 2**70, np.True_, "s":
    for k in range(3): print(ident(a, x) is x, outer(a, x) is x, end=" ")
    r = pair(a, x); print(r[0] is r[1])
t = (np.float64(1.5), 2)
print(tup(a, t) is t[0], glob(a, 1) is K, deflt(a) is deflt.__defaults__[0])
big = np.float64(5); print(largest(a, big) is big, largest(a, np.float64(0)))
`);
  assert.doesNotMatch(out, /False/);
});

test("a tiny loop that gains nothing is left to the interpreter, and one that gains stays compiled", async () => {
  await C.initParser();
  C.R.importModule("sys").path.push(C.libDir());
  const make = (id: string) => C.execModule(`
def tiny(n):
    s = 0
    for i in range(n): s += i
    return s
def longer(n):
    s = 0.5
    for i in range(n): s = s * 0.5 + i
    return s
def mixed(n):
    s = 0.5
    for i in range(n): s = s * 0.5 + i
    return s
def shorter(n):
    s = 0.5
    for i in range(n): s = s * 0.5 + i
    return s
def run(f, n, times):
    for k in range(times): f(n)
def in_turn(f, times, n):
    for k in range(times):
        for i in range(50): f(3)
        f(n)
`, `<auto ${id}>`, "auto_" + id);
  const says = (h: any) => `${h.checks} checks, ${h.d.jit} compiled calls`;
  auto.on = true;
  try {
    const m = make("sizes");
    // (it takes 2,000 to 40,000 calls to find out)
    // (more on a busy machine, where a check can say nothing)
    for (let i = 0; i < 20 && (!i || m.tiny.$hot.on); i++) m.run(m.tiny, 3, 200_000);
    m.run(m.longer, 400, 30_000);
    m.in_turn(m.mixed, 400, 100_000);
    // (the small calls take half the average time of a compiled call here, and the large ones still most of all time)
    m.in_turn(m.shorter, 2000, 20_000);
    const [tiny, longer, mixed, shorter] = [m.tiny.$hot, m.longer.$hot, m.mixed.$hot, m.shorter.$hot];
    assert.ok(tiny.checks > 0 && !tiny.on && tiny.differs === null, says(tiny));
    assert.ok(longer.checks > 0 && longer.on && longer.d.jit > 20_000, says(longer));
    for (const h of [mixed, shorter]) assert.ok(h.checks > 2 && h.on, "small calls decided for the large ones: " + says(h));
  } finally { auto.on = false; }
});

test("a function that is slower compiled goes back to Python after three checks in a row, and calls of another kind do not decide", () => {
  // (a clock that only these programs move: each call takes the times given for it, whatever machine this is)
  const usual = [100, 1, 5];
  // [so many calls, milliseconds compiled, milliseconds in Python], then whether it is still compiled, the checks and at most so many compiled calls
  const rows: [string, number[][], boolean, number | null, number][] = [
    // (at 5 times as fast, as is assumed at first, the first check comes after 150 calls)
    ["loses", [[3000, 1, 0.64]], false, 3, 160],
    ["gains", [[3000, 1, 5]], true, null, 3000],
    ["loses later", [[160, 1, 5], [3000, 1, 0.64]], false, 4, 500],
    ["one other", [usual, [1, 0.5, 0.25], [900, 1, 5]], true, null, 1001],
    ["two others", [usual, [2, 0.5, 0.25], [900, 1, 5]], true, null, 1002],
    ["three others", [usual, [3, 0.5, 0.25], [900, 1, 5]], false, 3, 103],
    ["a very short one after two", [usual, [2, 0.5, 0.32], [1, 0.002, 0.01], [897, 1, 5]], true, null, 1000],
    ["small ones among large", [usual, [3, 0.1, 0.064], [897, 1, 5]], true, null, 1000],
    // (what gains little goes back no sooner)
    ["two others, little gained", [[380, 1, 1.2], [2, 0.5, 0.25], [600, 1, 1.2]], true, null, 982],
    ["a small one, little gained", [[380, 1, 1.2], [1, 0.1, 0.02], [600, 1, 1.2]], true, null, 981],
    // (the long call is not run in Python as well)
    ["a long one after a loss", [usual, [1, 0.5, 0.32], [1, 100, 500]], true, 1, 102],
  ];
  const r = spawnSync(process.execPath, ["-e", `
let clock = 0, compiled = 0, now;
performance.now = () => clock += 1e-5;
const D = process.argv[1], C = require(D + "/compile"), { auto, plain } = require(D + "/jit/state"), { tuning } = require(D + "/jit/auto"), E = require(D + "/jit/emit-js");
const { invoke } = E;
let alone = true;
E.invoke = (...xs) => { if (alone) compiled++; clock += now[1]; return invoke(...xs); };
C.initParser().then(() => {
  C.R.importModule("sys").path.push(C.libDir());
  auto.on = true;
  tuning.hot = 0;
  for (const [name, calls] of JSON.parse(process.argv[2])) {
    const m = C.execModule("def f(n):\\n    s = 0.5\\n    for i in range(n): s = s * 0.5 + i\\n    return s\\n", "<f>", "f"), h = m.f.$hot, { f } = h;
    h.f = (...xs) => { alone = false; if (plain.on) clock += now[2]; const r = f(...xs); alone = true; return r; };
    compiled = 0;
    for (now of calls) for (let i = 0; i < now[0] && h.on; i++) m.f(50);
    console.log(JSON.stringify([name, h.on, h.checks, compiled]));
  }
});`, join(__dirname, "..", "src"), JSON.stringify(rows)], { encoding: "utf8" });
  const got = r.stdout.trim().split("\n").map(l => JSON.parse(l || "null"));
  assert.equal(got.length, rows.length, r.stdout + r.stderr);
  rows.forEach(([name, , on, checks, most], i) => {
    assert.ok(got[i][0] === name && got[i][1] === on && (checks === null || got[i][2] === checks) && got[i][3] <= most, r.stdout);
  });
});

test("a clock that moves in steps, as a browser's, does not end the compiling of a loop that gains", () => {
  for (const step of ["0.02", "0.1"]) {
    const r = spawnSync(process.execPath, ["-e", `
const real = performance.now.bind(performance), step = Number(process.argv[1]);
let reads = 0;
performance.now = () => { reads++; return Math.floor(real() / step) * step; };
const C = require(process.argv[2] + "/compile"), { auto } = require(process.argv[2] + "/jit/state");
C.initParser().then(() => {
  C.R.importModule("sys").path.push(C.libDir());
  auto.on = true;
  const m = C.execModule("def longer(n):\\n    s = 0.5\\n    for i in range(n): s = s * 0.5 + i\\n    return s\\ndef run(times):\\n    for k in range(times): longer(400)\\n", "<steps>", "steps");
  m.run(100000);
  const h = m.longer.$hot;
  // (then the clock is asked a few times a call, not until it moves)
  // (called from here: the Python loop is compiled by now, with the calls in it. A call with a check waits for the clock)
  let calls = 0, sum = 0;
  for (let i = 0; i < 1000; i++) {
    const { checks } = h;
    reads = 0;
    m.longer(400);
    if (h.checks === checks) { calls++; sum += reads; }
  }
  console.log(h.on, h.checks, h.d.jit, sum / calls);
});`, step, join(__dirname, "..", "src")], { encoding: "utf8" });
    const [on, checks, compiled, reads] = r.stdout.trim().split(" ");
    assert.equal(on, "true", r.stdout + r.stderr);
    // (not nearly every call, as when a time of 0 allowed a check)
    assert.ok(Number(checks) > 0 && Number(checks) < 1000 && Number(compiled) > 80_000, r.stdout);
    assert.ok(Number(reads) < 100, `the clock is read ${reads} times a call`);
  }
});

test("on a busy machine, calls that were interrupted are not taken for long ones, nor long ones for interrupted", () => {
  // (a clock as a process sees it that runs for 1 ms and then waits for 3 ms, again and again; at most 1 ms from one look
  //  to the next, so that this machine's own load doesn't count)
  const r = spawnSync(process.execPath, ["-e", `
const real = performance.now.bind(performance);
let last = real(), run = 0;
performance.now = () => { const t = real(); run += Math.min(t - last, 1); last = t; return run + 3 * Math.floor(run); };
const C = require(process.argv[1] + "/compile"), { auto } = require(process.argv[1] + "/jit/state");
C.initParser().then(() => {
  C.R.importModule("sys").path.push(C.libDir());
  auto.on = true;
  const m = C.execModule(process.argv[2], "<busy>", "busy");
  // (called from here: a Python loop around them would soon be compiled with them in it)
  for (let i = 0; i < 2_000_000 && m.tiny.$hot.on; i++) m.tiny(3);
  for (let i = 0; i < 2_000_000 && m.tiny_float.$hot.on; i++) m.tiny_float(m.one, 3);
  m.in_turn(400);
  console.log(["tiny", "tiny_float", "mixed"].map(f => m[f].$hot.on + " " + m[f].$hot.checks).join(", "));
});`, join(__dirname, "..", "src"), `
def tiny(n):
    s = 0
    for i in range(n): s += i
    return s
def tiny_float(x, n):
    s = 0
    for i in range(n): s += i
    return s
one = 1.0
size = 3
def mixed(x):
    s = 0.5
    for i in range(size): s = s * x + i
    return s
def in_turn(times):
    global size
    for k in range(times):
        size = 3
        for i in range(50): mixed(0.5)
        size = 100000
        mixed(0.5)
`], { encoding: "utf8" });
  assert.match(r.stdout, /^false \d+, false \d+, true \d+\n$/, r.stdout + r.stderr);
});

test("a check whose compiled call was held up still times both ways in a row", () => {
  // (a clock that jumps 1 ms at its second look of every call made from here: that is the compiled call's end. Counted,
  // not timed: whether so short a loop gains is another question)
  const r = spawnSync(process.execPath, ["-e", `
const real = performance.now.bind(performance);
let looks = 0, late = 0, both = 0;
performance.now = () => { if (++looks === 2) late++; return real() + late; };
const C = require(process.argv[1] + "/compile"), { auto } = require(process.argv[1] + "/jit/state"), { Hot } = require(process.argv[1] + "/jit/auto");
const { bothTimes } = Hot.prototype;
Hot.prototype.bothTimes = function (args) { both++; return bothTimes.call(this, args); };
C.initParser().then(() => {
  C.R.importModule("sys").path.push(C.libDir());
  auto.on = true;
  const m = C.execModule("def short(n):\\n    s = 0.5\\n    for i in range(n): s = s * 0.5 + i\\n    return s\\n", "<late>", "late");
  const h = m.short.$hot;
  for (let i = 0; i < 200_000 && h.on && h.checks < 12; i++) { looks = 0; m.short(5); }
  console.log(h.checks > 0, both > 0);
});`, join(__dirname, "..", "src")], { encoding: "utf8" });
  assert.equal(r.stdout, "true true\n", r.stdout + r.stderr);
});

test("a long call that has an effect is not run again to time it, and the arrays of one are not copied to find out", async () => {
  await C.initParser();
  C.R.importModule("sys").path.push(C.libDir());
  auto.on = true;
  const { slice } = Float64Array.prototype;
  try {
    const m = C.execModule(`
import numpy as np
def draws(n):
    s = 0.0
    for i in range(n):
        if n > 100: s += np.random.random()
    return s
def seed(): np.random.seed(5)
def drawn(n):
    now = np.random.random()
    np.random.seed(5)
    np.random.random(n)
    return now == np.random.random()
`, "<auto effects>", "auto_effects");
    m.seed();
    for (let k = 0; k < 200; k++) {
      for (let i = 0; i < 200; i++) m.draws(3);
      m.draws(4000);
    }
    assert.ok(m.draws.$hot.checks > 0 && m.draws.$hot.d.jit > 0);
    assert.equal(m.drawn(200 * 4000), true);
    let copies = 0;
    Float64Array.prototype.slice = function (...args: any[]) { if (this.length === 1_000_000) copies++; return slice.apply(this, args as any); };
    // The copies that no check made, in 200 long calls. A function is timed with short calls on a number first: only one
    // that was timed asks whether a long call can be repeated. (On a busy machine one can be given up, or not ask: then a new one is taken)
    const extra = (name: string, given: boolean, enough: number) => {
      for (let k = 0; k < 20; k++) {
        const m = C.execModule(`
import numpy as np
def scaled(n, a):
    x = 0.5
    for i in range(n): x = x * 0.5 + i
    return x * a
def looks_up(n, _):
    x = 0.5
    for i in range(n): x = x * 0.5 + i
    return x * table
table = 0.5
big = np.ones(1000000)[:1000]
def larger():
    global table
    table = big
`, "<auto copies>", "auto_copies_" + name + k);
        const f = m[name], h = f.$hot;
        for (let i = 0; i < 100_000 && h.on && !(h.timedMs > 0); i++) f(10, 0.5);
        if (!h.on || !(h.timedMs > 0)) continue;
        m.larger();
        const { checks } = h;
        copies = 0;
        for (let i = 0; i < 200; i++) f(20_000, given ? m.big : 0.5);
        const found = copies - (h.checks - checks);
        if (h.on && found >= enough) return found;
      }
      return "never timed, or never asked";
    };
    // (an array that was given: never asked)
    assert.equal(extra("scaled", true, 0), 0);
    // (one that the function finds itself: asked, and then after 2, 4, 8, … long calls)
    const found = extra("looks_up", false, 1);
    assert.ok(Number(found) <= 9, `${found} copies that no check made in 200 calls`);
  } finally { auto.on = false; Float64Array.prototype.slice = slice; }
});

test("calls that a check makes to time them are not counted", async () => {
  await C.initParser();
  C.R.importModule("sys").path.push(C.libDir());
  auto.on = true;
  try {
    const m = C.execModule(`
import numpy as np
def tiny(n):
    s = 0
    for i in range(n): s += i
    return s
def local(n):
    a = np.zeros(n)
    for i in range(n): a[i] = i
    return float(a[n - 1])
`, "<auto counts>", "auto_counts");
    for (const f of [m.tiny, m.local]) {
      const h = f.$hot;
      let most = 0;
      for (let i = 0; i < 100_000; i++) {
        const had = h.d.jit;
        f(3);
        most = Math.max(most, h.d.jit - had);
      }
      assert.ok(h.checks > 1, `${h.checks} checks`);
      assert.equal(most, 1);
    }
  } finally { auto.on = false; }
});

test("the checks change nothing: the same random numbers after a seed, and the same arrays, with the switch on", () => {
  // (many short calls: each check of one that draws nothing repeats it, src/jit/auto.ts)
  const out = both(`
import numpy as np
def walk(n):
    s = 0.0
    for i in range(n): s += np.random.random() - 0.5
    return s
def store(a, n):
    for i in range(n): a[i] += 1.0
    return n
counts = np.zeros(4)
def count(i):
    counts[i] += 1.0
    return i
def calls(n):
    s = 0
    for i in range(n): s += count(i)
    return s
np.random.seed(17)
a = np.zeros(4); t = 0.0
for k in range(40000):
    t += walk(3); store(a, 4); calls(3)
print(repr(t), a, counts, np.random.random(3))
`);
  assert.match(out, /\[40000\. 40000\. 40000\. 40000\.\] \[40000\. 40000\. 40000\. +0\.\]/);
});

test("a function whose compiled form was wrong is not called by compiled code either, and a check runs nothing compiled", async () => {
  await C.initParser();
  C.R.importModule("sys").path.push(C.libDir());
  const old = { ...tuning }, report = keep.report, say = C.R.jitProblem;
  auto.on = true; tuning.check = Infinity; keep.report = () => "";
  C.R.jitProblem = () => {};
  try {
    const make = (id: string) => {
      const m = C.execModule(LOOP + `
def g(a):
    s = 0.0
    for i in range(len(a)): s += a[i]
    return float(s)
def before(a):
    s = 0.0
    for i in range(2): s += g(a)
    return float(s)
def after(a):
    s = 1.0
    for i in range(2): s += g(a)
    return float(s)
`, `<auto ${id}>`, "auto_" + id);
      const spoil = () => { for (const { code } of m.g.$hot.d.specs.values()) if (code) { const run = code.run; code.run = Object.assign((...xs: any[]) => run.apply(code, xs) + 1, run); } };
      return { m, spoil };
    };
    const num = (x: any): number => x instanceof FloatBox ? x.v : x;
    // g is found wrong by itself: no caller uses its compiled form, compiled before that or after
    let { m, spoil } = make("callee");
    const right = num(m.g(m.a));
    assert.equal(right, 1126500.5);
    spoil();
    assert.equal(num(m.before(m.a)), 2 * right, "the check of the caller finds it, as nothing it repeats runs compiled");
    assert.equal(problems.length, 1);
    assert.match(problems[0], /compiled form of before\(/);
    assert.equal(num(m.g(m.a)), right);
    assert.equal(problems.length, 2);
    tuning.check = 0;
    assert.equal(num(m.after(m.a)), 2 * right + 1);
    assert.equal(num(m.before(m.a)), 2 * right);
    assert.equal(problems.length, 2);
    // the caller compiled first, without a check
    ({ m, spoil } = make("caller"));
    m.g(m.a); spoil();
    assert.equal(num(m.after(m.a)), 2 * (right + 1) + 1, "the fault is in the caller's code");
    tuning.check = Infinity;
    assert.equal(num(m.g(m.a)), right);
    tuning.check = 0;
    assert.equal(num(m.after(m.a)), 2 * right + 1, "it is compiled again, or left to Python");
  } finally {
    Object.assign(tuning, old); auto.on = false; keep.report = report; C.R.jitProblem = say; problems.length = 0;
  }
});

test("%config Sagebrush.compile_loops turns it on and off in a notebook, off also for what is compiled already", async () => {
  const msgs: any[] = [], s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  let id = 0;
  const cell = async (code: string) => {
    msgs.length = 0;
    await s.handle({ id: ++id, code });
    return msgs.filter(m => m.stream).map(m => m.text).join("");
  };
  const F = "def f(a):\n    s = 0.0\n    for x in a: s += x\n    return float(s)\n";
  const runs = "n = _njit.stats(f)[0]; r = {f(a) for k in range(5)}; print(len(r), _njit.stats(f)[0] - n)";
  try {
    await s.ready;
    assert.equal(await cell("%config Sagebrush.compile_loops"), "False\n", "off by default");
    assert.equal(await cell("import numpy as np, _njit\na = np.arange(5000.) * 0.1\n%config Sagebrush.compile_loops = True"), "");
    assert.equal(await cell("%config Sagebrush.compile_loops"), "True\n");
    assert.equal(await cell(F), "");
    assert.equal(await cell(runs), "1 5\n");
    await cell("%config Sagebrush.compile_loops = False");
    assert.equal(await cell(runs), "1 0\n", "the compiled function is Python's at once");
    assert.equal(await cell(F + "for k in range(3): f(a)\nprint('f (not marked): 3' in _njit.report())"), "False\n", "a new one is not watched");
    // from its line on, in one cell, both ways
    const G = F.replace("f(a)", "g(a)"), counts = "def n(f):\n    try: return _njit.stats(f)[0]\n    except TypeError: return 'not watched'\n";
    await cell(counts);
    assert.equal(await cell(`${G}%config Sagebrush.compile_loops = True\n${F}print(f(a) == g(a), n(f), n(g))`), "True 1 not watched\n");
    assert.equal(await cell(`${F}%config Sagebrush.compile_loops = False\n${G}print(f(a) == g(a), n(f), n(g))`), "True 0 not watched\n");
    // a marked function calls an unmarked one: compiled with the setting on, and Python's as soon as it is off
    const H = "@_njit.dispatcher\ndef h(a):\n    y = 0.0\n    for i in range(2): y += f(a)\n    return y\n";
    const h = "k = _njit.stats(h)[0]; print(h(a) == 2 * f(a), _njit.stats(h)[0] - k)";
    assert.equal(await cell(H + h), "True 0\n", "refused while it is off");
    await cell(`%config Sagebrush.compile_loops = True\n${F}`);
    assert.equal(await cell(h), "True 1\n");
    await cell("%config Sagebrush.compile_loops = False");
    assert.equal(await cell(h), "True 0\n", "a caller compiled before");
    await cell("%config Sagebrush.compile_loops = True");
    assert.equal(await cell(h), "True 1\n", "and on again");
    await cell("%config Sagebrush.compile_loops = False");
    assert.match(await cell("%config Sagebrush.compile_loops = 'no'"), /UsageError: %config Sagebrush\.compile_loops: give True or False, not 'no'/);
    assert.match(await cell("%config Sagebrush.other = 1"), /Sagebrush\.compile_loops only; Sagebrush\.other = 1 is not used/);
  } finally { auto.on = false; watch.on = true; }
});
