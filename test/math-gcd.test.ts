import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { execModule, R, libDir, initParser } from "../src/compile";
import { mathHooks } from "../src/runtime/modules";
import { typeName } from "../src/runtime/object";
import { engineCall, gcdDebt, GCD_LOAD_US } from "../src/runtime/engine";

// (their remainder, 2^401, is as long as they are: the engine's to finish)
const PAIR = [5n << 400n, 7n << 400n];

// (first in this file: the engine is not loaded yet)
test("math.gcd loads the engine only once Euclid has cost as much as the load", async () => {
  await initParser();
  R.importModule("sys").path.push(libDir());
  const { gcd } = R.importModule("math");
  const engine = mathHooks.gcd!;
  const routes: boolean[] = [];
  try {
    mathHooks.gcd = (x, y) => {
      const r = engine(x, y);
      routes.push(r !== null);
      return r;
    };
    const [a, b] = PAIR;
    for (let i = 0; i < 100; i++) assert.equal(gcd(a, b), 1n << 400n);
    assert.ok(routes.length === 100 && !routes.includes(true), "a short program stays with Euclid");
    const each = gcdDebt.get() / 100;
    assert.ok(each > 10 && each < 40, `about 30 us each, not ${each}`);
    gcdDebt.set(GCD_LOAD_US - 1);
    assert.equal(gcd(a, b), 1n << 400n);
    assert.equal(routes.pop(), true, "a long one loads the engine");
    gcdDebt.set(0);
    assert.equal(gcd(a, b), 1n << 400n);
    assert.equal(routes.pop(), true, "and keeps to it once loaded");
  } finally {
    mathHooks.gcd = engine;
  }
});

test("math.gcd respects the smaller operand, the engine boundary and Python conversions", async () => {
  await initParser();
  R.importModule("sys").path.push(libDir());
  const { gcd, lcm } = R.importModule("math");
  const engine = mathHooks.gcd!;
  let calls = 0;
  const a = 1n << 319n;
  engineCall('{"fn": "zz_gcd", "a": "1", "b": "1"}'); // (loaded, whatever ran before)
  try {
    mathHooks.gcd = (x, y) => {
      calls++;
      const result = engine(x, y);
      assert.notEqual(result, null);
      return result;
    };
    assert.equal(gcd(a - 1n, a), 1);
    assert.equal(gcd(a, 1n - a), 1);
    assert.equal(gcd(a, -a), a);
    assert.equal(gcd(0, -a), a);
    assert.equal(gcd(1n << 65536n, 6), 2);
    assert.equal(lcm(a, a + 1n), a * (a + 1n));
    assert.equal(calls, 0);
    // (the first remainder is below the cutoff, then at it)
    assert.equal(gcd(-a, a + 2n), 2);
    assert.equal(gcd(3n * a - 1n, 2n * a), 1);
    assert.equal(calls, 0);
    assert.equal(gcd(3n * a, 2n * a), a);
    assert.equal(calls, 1);
    assert.equal(gcd(-5n * a, 7n * a, 0, 11n * a), a);
    assert.equal(calls, 2);
    execModule("from fractions import Fraction\nx = 2**512 + 1\nassert str(Fraction(-5*x, -7*x)) == '5/7'", "fraction.py", "fraction_case");
    assert.equal(calls, 3);
    // (very unequal operands are brought to one length by remainders first)
    const long = 3n ** 400n;
    let most = 0;
    const seen = mathHooks.gcd!;
    mathHooks.gcd = (x, y) => ((most = Math.max(most, x.toString(2).length)), seen(x, y));
    assert.equal(gcd((long << 100000n) + 7n * long, long * 2n), long);
    assert.ok(calls === 4 && most < 1000, `${calls} calls, the longest of ${most} bits`);
    assert.equal(gcd(1n << 1000000n, a), a);
    assert.equal(calls, 4);
    execModule("from sage_all import QQ", "load.py", "load_sage");
    const before = calls;
    execModule("from sage_all import QQ\nx = 2**512 + 1\nassert str(QQ((-5*x, 7*x))) == '-5/7'", "qq.py", "qq_case");
    assert.ok(calls > before);
    mathHooks.gcd = () => null;
    assert.equal(gcd(-5n * a, 7n * a), a);
    mathHooks.gcd = () => { throw new Error("terminal"); };
    assert.throws(() => gcd(5n * a, 7n * a), /terminal/);
  } finally {
    mathHooks.gcd = engine;
  }
});

test("math.gcd matches CPython on signs, argument order, int subclasses and __index__", () => {
  const program = `
from math import gcd
class I(int):
    def __int__(self): raise AssertionError
    def __index__(self): raise AssertionError
    def __abs__(self): raise AssertionError
class Index:
    def __init__(self, n): self.n = n
    def __index__(self):
        trace.append(self.n)
        return self.n
x = 2**512 + 3
y = 2**65536 + 7
for args in [(), (0,), (0, 0), (I(-x),), (0, -x), (-x, 0), (x, x), (-x, x), (x, -x), (-x, -x),
             (I(-3*x), I(5*x)), (Index(4*x), -6*x), (-9*x, Index(6*x), 0, I(12*x), Index(-15*x)),
             (y, -6), (6, -y), (y, x), (-x, -y), (1, Index(5), Index('bad')), (1, 2.0), (True, False),
             (0,)*1500 + (I(-x), Index(3*x))]:
    trace = []
    try:
        r = gcd(*args)
        print(type(r).__name__, hex(r), trace)
    except TypeError as e:
        print(type(e).__name__, str(e), trace)
`;
  const want = execFileSync("python3", ["-c", program], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });
  assert.equal(got, want);
});

test("random signed gcds divide both inputs and have a Bezout certificate", () => {
  const { gcd } = R.importModule("math");
  const hex = (s: string): bigint => s.startsWith("-") ? -BigInt("0x" + s.slice(1)) : BigInt("0x" + s);
  function operand(bits: number, side: number) {
    const bytes = createHash("shake256", { outputLength: bits / 8 }).update(`${bits}:${side}`).digest();
    bytes[0] |= 128;
    return BigInt("0x" + bytes.toString("hex"));
  }
  for (let k = 6; k <= 20; k++) {
    const a = operand(2 ** k, 0), b = -operand(2 ** k, 1);
    const g = BigInt(gcd(a, b));
    assert.ok(g > 0n && a % g === 0n && b % g === 0n);
    const { s, t } = JSON.parse(engineCall(JSON.stringify({ fn: "zz_xgcd", a: a.toString(16), b: b.toString(16) }))).ok;
    assert.ok(hex(s) * a + hex(t) * b === g);
  }
});

const CLI = __dirname + "/../src/cli.js";
const python = (program: string, args: string[] = [], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [...args, CLI, "-c", program], { encoding: "utf8", timeout: 120000, env: { ...process.env, ...env } });

test("huge gcds that plain remainders settle are never refused, before the engine is loaded or after", () => {
  // (2^24 bits: more than the engine admits; loading it first by a gcd that costs more than the load)
  const r = python(`
import math
from fractions import Fraction
x = 1 << (1 << 24)
b = 1 << 255
for warm in (False, True):
    if warm: print(math.gcd(2**44000 - 1, 2**44000 - 3))
    print(math.gcd(x, x << 1) == x, Fraction(x, x << 1), math.gcd(x, b) == b, math.gcd(b, x) == b)
`);
  assert.equal(r.stdout, "True 1/2 True True\n1\nTrue 1/2 True True\n", r.stderr.slice(-600));
});

test("a gcd the JavaScript heap has no room to hand over stays with Euclid", () => {
  const r = python("import math\nx = 1 << 100000000\nprint(math.gcd(x, x << 1) == x)\nx = 1 << 60000000\nprint(math.gcd(5*x, 7*x) == x)", ["--max-old-space-size=96"]);
  assert.equal(r.stdout, "True\nTrue\n", r.stderr.slice(-600));
});

test("a gcd the engine refuses for memory is Euclid's, which a Stop ends", async () => {
  await initParser();
  R.importModule("sys").path.push(libDir());
  const { gcd } = R.importModule("math");
  const engine = mathHooks.gcd!;
  // 5x and 7x for x of 2^24 bits: refused by the engine, and two more remainders for Euclid
  const x = 1n << (1n << 24n);
  assert.equal(engine(7n * x, 5n * x), null);
  assert.ok(gcd(5n * x, 7n * x) === x);
  const { requestCtrlC, consumeCtrlC } = require("../src/runtime/interrupt");
  // (Fibonacci numbers: every quotient is 1, some 100,000 steps)
  let [a, b] = [1n, 1n];
  for (let i = 0; i < 100000; i++) [a, b] = [a + b, a];
  mathHooks.gcd = () => null;
  try {
    assert.equal(gcd(a, b), 1);
    requestCtrlC();
    let stopped: any = null;
    try {
      gcd(a, b);
    } catch (e) {
      stopped = e;
    }
    assert.equal(stopped && typeName(stopped), "KeyboardInterrupt");
  } finally {
    consumeCtrlC();
    mathHooks.gcd = engine;
  }
});

test("a native engine in force is used at once; one that was asked for and isn't there leaves Euclid", () => {
  // (a stand-in for the addon, as the app's host hands it over)
  const script = `
let calls = 0;
globalThis.__SAGEBRUSH_NATIVE__ = { want: "", given: true, ok: true, why: "", addon: {
  init() {}, setRun() {}, setMemoryShare() {},
  engineCall(text) {
    calls++;
    let { a, b } = JSON.parse(text);
    [a, b] = [BigInt("0x" + a), BigInt("0x" + b)];
    while (b) [a, b] = [b, a % b];
    return JSON.stringify({ ok: { g: a.toString(16) } });
  } } };
const { R, libDir, initParser } = require(${JSON.stringify(__dirname + "/../src/compile")});
const { engineCall, engineInfo, gcdDebt } = require(${JSON.stringify(__dirname + "/../src/runtime/engine")});
initParser().then(() => {
  R.importModule("sys").path.push(libDir());
  engineCall('{"fn": "zz_gcd", "a": "1", "b": "1"}');
  const g = R.importModule("math").gcd(5n << 400n, 7n << 400n);
  console.log(engineInfo().backend, calls, g === 1n << 400n, gcdDebt.get());
});`;
  assert.equal(execFileSync(process.execPath, ["-e", script], { encoding: "utf8" }), "native 2 true 0\n");
  const r = python("import math\nprint(math.gcd(5 << 50000, 7 << 50000) == 1 << 50000)", [], { SAGEBRUSH_ENGINE: "native", SAGEBRUSH_ADDON: "" });
  assert.equal(r.stdout, "True\n", r.stderr.slice(-600));
});
