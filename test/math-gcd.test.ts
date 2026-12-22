import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { execModule, R, libDir, initParser } from "../src/compile";
import { mathHooks } from "../src/runtime/modules";
import { engineCall, gcdDebt, GCD_LOAD_US } from "../src/runtime/engine";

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
    const a = 3n << 300n, b = 5n << 300n;
    for (let i = 0; i < 100; i++) assert.equal(gcd(a, b), 1n << 300n);
    assert.ok(routes.length === 100 && !routes.includes(true), "a short program stays with Euclid");
    const each = gcdDebt.get() / 100;
    assert.ok(each > 10 && each < 40, `about 20 us each, not ${each}`);
    gcdDebt.set(GCD_LOAD_US - 1);
    assert.equal(gcd(a, b), 1n << 300n);
    assert.equal(routes.pop(), true, "a long one loads the engine");
    gcdDebt.set(0);
    assert.equal(gcd(a, b), 1n << 300n);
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
  const a = 1n << 255n;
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
    assert.equal(gcd(-a, a + 2n), 2);
    assert.equal(calls, 1);
    assert.equal(gcd(-3n * a, 9n * a, 0, 7n * a), a);
    assert.equal(calls, 3);
    execModule("from fractions import Fraction\nx = 2**512 + 1\nassert str(Fraction(-3*x, -7*x)) == '3/7'", "fraction.py", "fraction_case");
    assert.equal(calls, 4);
    execModule("from sage_all import QQ", "load.py", "load_sage");
    const before = calls;
    execModule("from sage_all import QQ\nx = 2**512 + 1\nassert str(QQ((-3*x, 7*x))) == '-3/7'", "qq.py", "qq_case");
    assert.ok(calls > before);
    mathHooks.gcd = () => null;
    assert.equal(gcd(-a, a + 2n), 2);
    mathHooks.gcd = () => { throw new Error("terminal"); };
    assert.throws(() => gcd(a, a + 1n), /terminal/);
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
