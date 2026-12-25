// Sage's integers under the JIT (design/jit.md §4.4): each program run as ordinary Sage code and compiled, in one
// session. The same values, of the same types (an int, a Rational, a bool), or the same error.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as C from "../src/compile";
import { repr } from "../src/runtime/format";
import { importModule } from "../src/runtime/modules";
import { never, problems, tuning } from "../src/jit/auto";
import { typeOf } from "../src/jit/rt";
import { auto } from "../src/jit/state";
import { watching } from "../src/jit/watch";

const header = `
import _njit, math
import numpy as np
njit = _njit.dispatcher
_njit.always(True)
def show(r):
    if isinstance(r, (tuple, list)):
        return type(r).__name__ + "[" + ", ".join(show(x) for x in r) + "]"
    return type(r).__name__ + ":" + repr(r)
def objects(r):
    return [q for x in r for q in objects(x)] if isinstance(r, tuple) else [r] if type(r).__name__ == "Rational" or isinstance(r, np.ndarray) else []
unmarked = False
def run(f, args, on):
    # (arrays of its own for each run, one object where it was one; what the call leaves in them counts)
    own = {id(a): a.copy() for a in args if isinstance(a, np.ndarray)}
    args = [own.get(id(a), a) for a in args]
    _njit.enable(on)
    try:
        r = f(*args)
        # (without a marker, what is one object in Python is one here)
        same = [[x is y for y in objects(r) + args] for x in objects(r)] if unmarked else ""
        return show(r) + str(same) + (show([a for a in args if isinstance(a, np.ndarray)]) if own else "")
    except Exception as e:
        return type(e).__name__ + ": " + str(e)
    finally:
        _njit.enable(True)
cases = []
`;
let seq = 0, started = false, unmarked = false;
async function moduleOf(code: string): Promise<any> {
  if (!started) {
    await C.initParser();
    C.R.importModule("sys").path.push(C.libDir());
    started = true;
  }
  const id = "jit_sage_" + ++seq;
  return C.execModule(unmarked ? header.replace("unmarked = False", "unmarked = True") + code.replaceAll("@njit\n", "") : header + code, "<" + id + ">", id, false, true);
}
/** How a call went: compiled, undone or refused, and whether it used BigInts. The two answers are compared. */
function compare(m: any, f: any, args: any[], label: string) {
  const plain = m.run(f, args, false);
  const [jit, , undone] = m._njit.stats(f), wide = m._njit.bigints(f);
  assert.equal(m.run(f, args, true), plain, label);
  const [jit1, , undone1] = m._njit.stats(f);
  return { how: jit1 > jit ? "compile" : undone1 > undone ? "undo" : "refuse", wide: m._njit.bigints(f) > wide };
}
type Row = [body: string, args: string, how?: string];
const batch = (rows: Row[]) => batchWith("", rows);
async function batchWith(before: string, rows: Row[]) {
  const m = await moduleOf(before + rows.map(([body, args], k) =>
    `@njit\ndef f${k}(x, y, z):\n    ${body.replaceAll("\n", "\n    ")}\ncases.append((f${k}, (${args})))\n`).join(""));
  const count: Record<string, number> = { compile: 0, undo: 0, refuse: 0, wide: 0 };
  for (const [k, [f, args]] of m.cases.entries()) {
    const label = `${rows[k][0]}\n(${rows[k][1]}) ${repr(m._njit.signatures(f))}`;
    const { how, wide } = compare(m, f, args, label);
    count[how]++;
    if (wide) count.wide++;
    if (rows[k][2] !== undefined && !unmarked) assert.equal(wide && how === "compile" ? "wide" : how, rows[k][2], label);
  }
  return count;
}

test("quotients, powers and Sage's names: every pair of boundary integers", async () => {
  const ints = ["0", "1", "-1", "2", "-3", "12", "-18", "2^31", "-2^32", "2^52+1", "2^53-1", "-2^53+1", "2^53", "-2^60", "3*2^70"];
  const more = [...ints, "6/2", "-12/3", "0/1", "2^60/1", "True"];
  const rows: Row[] = [];
  for (const x of more) for (const y of more) rows.push(
    ["return x/y", `${x}, ${y}, 0`], ["return x//y, x%y", `${x}, ${y}, 0`], ["return x+y, x-y, x*y, -x, abs(y), +x", `${x}, ${y}, 0`],
    ["return x < y, x == y, x >= y, not x, max(x, y), min(x, y)", `${x}, ${y}, 0`],
    ["w = x if z else y\nreturn w + 1, w % 5, w // 1, w^2, w == y, ZZ(w), QQ(w), 2*w/1, bool(w), float(w)", `${x}, ${y}, ${rows.length % 2}`],
    ["return floor(x/y), ceil(x/y)", `${x}, ${y}, 0`], ["return int(x/y)", `${x}, ${y}, 0`], ["return ZZ(x/y)", `${x}, ${y}, 0`],
    ["x /= y\nx *= 2\nreturn x", `${x}, ${y}, 0`]);
  for (const x of more) rows.push(["return x^2, x^3, x^0, x^5, x**1", `${x}, 0, 0`], ["return x^-1", `${x}, 0, 0`], ["return ZZ(x), Integer(x), QQ(x), floor(x), ceil(x)", `${x}, 0, 0`],
    ["return x & 7, x | 1, ~x, x << 2, x >> 1", `${x}, 0, 0`], ["return x % 2, x % 16, x % 3, x // 2, x // 3, x % -2", `${x}, 0, 0`], ["return x / 2.0", `${x}, 0, 0`],
    ["return x + z", `${x}, 0, float(1.5)`], ["return z / x", `${x}, 0, float(3)`]);
  for (const x of more) for (const y of ["0", "1", "2", "5", "64", "-1", "-2", "True", "4/2"]) rows.push(["return x^y", `${x}, ${y}, 0`]);
  // A Rational is its own type: a large one starts on the integers of any size, and what takes ints and floats does not take it.
  rows.push(["return x + 1, x*y, -x", "2^60/1, 3, 0", "wide"], ["return x - x + y", "2^60/1, 4/2, 0", "wide"], ["return x/7", "5/7, 0, 0", "refuse"]);
  for (const body of ["math.sqrt(x)", "math.gcd(x, 6)", "np.sqrt(x)", "np.float64(2) + x", "np.arange(3) * x", "np.arange(5)[x]", "np.zeros(x)", "x / 2.5", "y & x", "range(x)", "x.gcd(4)", "2^x"])
    rows.push([`return ${body}`, "4/2, 3, 0", "refuse"]);
  const count = await batch(rows);
  console.log(`operators ${rows.length}: ${JSON.stringify(count)}`);
  assert.ok(count.compile > rows.length * 0.6 && count.wide > 300, JSON.stringify(count));
});

test("Sage's functions of integers and an integer's methods", async () => {
  const xs = ["0", "1", "-1", "2", "6", "-15", "49", "561", "2047", "3215031751", "4294967291", "4294967296", "94906265^2-1", "94906265^2", "2^53-111", "10^18+9", "-2^64"];
  const rows: Row[] = [];
  const one = "isqrt is_square is_prime is_squarefree is_prime_power moebius euler_phi number_of_divisors next_prime previous_prime radical sigma".split(" ");
  const two = "gcd lcm xgcd inverse_mod valuation kronecker_symbol kronecker jacobi_symbol legendre_symbol".split(" ");
  for (const x of xs) {
    for (const f of one) rows.push([`return ${f}(x)`, `${x}, 0, 0`]);
    for (const f of ["isqrt", "is_square", "is_prime", "is_even", "is_odd", "is_one", "is_zero", "is_unit", "nbits", "ndigits", "popcount", "abs", "next_prime", "squarefree_part", "is_perfect_power", "floor"])
      rows.push([`return x.${f}()`, `${x}, 0, 0`]);
    for (const y of ["0", "1", "2", "-3", "7", "12", "10007", "2^53-111", "2^70"]) {
      for (const f of two) rows.push([`return ${f}(x, y)`, `${x}, ${y}, 0`]);
      for (const f of ["gcd", "lcm", "xgcd", "quo_rem", "mod", "divides", "valuation", "inverse_mod", "kronecker", "is_power_of"]) rows.push([`return x.${f}(y)`, `${x}, ${y}, 0`]);
      rows.push(["return power_mod(x, 5, y), power_mod(x, 0, y)", `${x}, ${y}, 0`], ["return power_mod(3, y, x)", `${x}, ${y.replace("2^70", "2^53-1")}, 0`], ["return x.powermod(9, y)", `${x}, ${y}, 0`]);
    }
  }
  for (const n of ["0", "5", "20", "30", "-2"]) rows.push(["return factorial(x), fibonacci(x)", `${n}, 0, 0`], ["return binomial(x, y), x.binomial(y)", `${n}, 3, 0`], ["return prime_pi(x)", `${n}, 0, 0`], ["return nth_prime(x)", `${n}, 0, 0`]);
  rows.push(["return crt(x, y, 3, 5), crt(x, y, 4, 6)", "2, 3, 0"], ["return gcd(x, y)", "2^2000, 6^900, 0", "wide"], ["return gcd(x, y), lcm(y, x)", "4/2, 6, 0", "compile"], ["return gcd(x, y), lcm(x, y)", "2^90/1, 6^80, 0", "wide"],
    ["return gcd(x, y)", "True, 6, 0", "refuse"], ["return gcd([x, y])", "4, 6, 0", "refuse"], ["return x.gcd(y)", "4/2, 6, 0", "refuse"], ["return (x + 1).gcd(y)", "5, 9, 0", "compile"],
    ["return x.no_such_method()", "5, 9, 0", "refuse"], ["return x.factor()", "12, 0, 0", "refuse"], ["return is_prime(x, y)", "5, True, 0", "refuse"], ["return gcd(x, y)", "4, 6, 0", "compile"]);
  const count = await batch(rows);
  console.log(`functions ${rows.length}: ${JSON.stringify(count)}`);
  assert.ok(count.compile > rows.length * 0.75, JSON.stringify(count));
});

test("loops over Sage's lists of integers", async () => {
  const rows: Row[] = [];
  const loop = (over: string) => `s = 0\nk = -1\nfor k in ${over}:\n    s = 3*s + k\nreturn s, k`;
  for (const over of ["[1..x]", "[x..y]", "[y..x]", "[1, 3..x]", "[x, y..z]", "[x, x-1..z]", "(1..x)", "(z..x)", "srange(x)", "srange(x, y)", "srange(x, y, z)", "srange(y, x, -2)", "xsrange(0, x, 3)"])
    for (const args of ["10, 3, 0", "3, 10, 2", "0, 0, 0", "-4, 5, -7", "5, 4, -6"]) if (over !== "srange(x, y, z)" || !args.endsWith(" 0")) rows.push([loop(over), args]);
  for (const over of ["prime_range(x)", "prime_range(y, x)", "divisors(x)", "prime_divisors(x)", "x.divisors()", "x.digits()", "x.digits(3)", "x.bits()", "x.prime_divisors()"])
    for (const args of ["60, 7, 0", "1, 1, 0", "2^53+2^50, 2^53+2^50-1, 0", "-12, 3, 0"]) if (!(over.startsWith("prime_range") && args.startsWith("2^"))) rows.push([loop(over), args]);
  rows.push([loop("[1..x]"), "10, 0, 0", "compile"], [loop("x.digits()"), "123, 0, 0", "compile"], [loop("[1..floor(x/2)]"), "11, 0, 0", "compile"],
    // (a Rational end makes every element a Rational: the interpreter's)
    [loop("[1..x]"), "10/2, 0, 0", "refuse"], [loop("[1..x/2]"), "10, 0, 0", "refuse"], [loop("srange(x/2)"), "10, 0, 0", "refuse"],
    [loop("srange(1, x)"), "10/2, 0, 0", "refuse"], [loop("[x..7]"), "10/5, 0, 0", "refuse"], [loop("srange(x, 7)"), "10/5, 0, 0", "refuse"], [loop("[1, x..7]"), "10/5, 0, 0", "refuse"], [loop("[1, 3..x]"), "14/2, 0, 0", "refuse"], [loop("[1..x, step=2]"), "10, 0, 0", "refuse"],
    [loop("prime_range(x)"), "100, 0, 0", "compile"], ["v = prime_range(x)\nreturn len(v)", "10, 0, 0", "refuse"], [loop("divisors(x)"), "0, 0, 0"],
    ["for k in [1..x]:\n    for j in [k..x]:\n        if gcd(j, k) > y: break\n        z += j\n    else: z *= 2\nreturn z", "9, 2, 1", "compile"],
    ["n = x\nwhile n != 1: n = n/2 if n % 2 == 0 else 3*n + 1\nreturn n", "27, 0, 0", "compile"], ["n = x\nwhile n != 1: n = n/2 if n % 2 == 0 else 3*n + 1\nreturn n, y", "2^90-1, 0, 0", "wide"],
    ["s = 0\nfor k in [1..x]: s += 1/k\nreturn s", "10, 0, 0", "undo"], ["s = 1\nfor k in [1..x]: s = s*(x+k)/k\nreturn s", "12, 0, 0", "compile"], ["s = 1\nfor k in [1..x]: s = s*(x+k)/k\nreturn s", "60, 0, 0", "wide"]);
  const count = await batch(rows);
  console.log(`loops ${rows.length}: ${JSON.stringify(count)}`);
});

test("a name bound to something else is not Sage's", async () => {
  const m = await moduleOf(`
@njit
def f(n):
    s = 0
    for i in range(1, n): s += gcd(i, n)
    return s
@njit
def h(n):
    s = 0
    for i in [1..n]: s += ZZ(i)
    return s
before = f(12), f(12), h(4), _njit.stats(f)[0]
old = gcd, ZZ
def gcd(a, b): return 100
ZZ = lambda a: -a
after = f(12), h(4)
import sage_all
keep = sage_all.gcd
sage_all.gcd = gcd
patched = f(12), h(4)
sage_all.gcd = keep
gcd, ZZ = old
again = f(12), h(4), f(12)
text = repr((before, after, patched, again)), _njit.signatures(h)
`);
  assert.equal(m.text[0], "((28, 28, 10, 2), (1100, -10), (1100, -10), (28, 10, 28))".replaceAll("28", String([...Array(11)].reduce((s, _, i) => { let a = i + 1, b = 12; while (b) [a, b] = [b, a % b]; return s + a; }, 0))));
});

test("the loops of bench/njit/sage_integers.py: the same answers, and none slower for being marked", () => {
  const out = execFileSync(process.execPath, ["dist/src/cli.js", "--sage", "bench/njit/sage_integers.py", "--check"], { encoding: "utf8" });
  const rows = out.trim().split("\n").map(line => line.split(" "));
  assert.equal(rows.length, 9, out);
  assert.deepEqual(rows.filter(r => r[1] !== "same" || r[2] !== "fine"), [], out);
});

// Programs whose helpers take integers and return tuples: the shape that found the wrong answers of the Python part.
function programs(n: number, first: number): string {
  let seed = 0x5a6e + first;
  const pick = <T>(xs: T[]) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return xs[Math.floor(seed * xs.length / 2 ** 32)];
  };
  const names = (k: number, p: string) => Array.from({ length: k }, (_, j) => p + j);
  const expr = (of: string[]): string => pick([
    () => `${pick(of)} ${pick(["+", "-", "*"])} ${pick(of)}`, () => `${pick(of)} % ${pick(["2", "7", "8", "-5", "1000003"])}`, () => `${pick(of)} // ${pick(["2", "3", "-4"])}`,
    () => `2*${pick(of)}/2`, () => `${pick(of)}/1`, () => `${pick(of)}^${pick(["2", "2", "3", "0"])}`, () => `gcd(${pick(of)}, ${pick([...of, "60"])})`, () => `ZZ(${pick(of)})`, () => `abs(${pick(of)}) + 1`,
    () => pick(of), () => `+${pick(of)}`, () => `${pick(of)}*${pick(["3^20", "10^9+7", "2^53-1", "-2"])}`, () => `(${pick(of)}*${pick(of)} + ${pick(of)}) % 2^${pick(["5", "31", "32", "40"])}`,
    () => `floor(${pick(of)}/${pick(["2", "-3", "5"])})`, () => `(-1)^abs(${pick(of)} % 6)`, () => `power_mod(${pick(of)}, 5, 1009)`, () => `${pick(of)}/${pick(["2", "3"])}`,
  ])();
  const list = (k: number, of: string[]) => Array.from({ length: k }, () => pick([() => pick(of), () => pick(of), () => expr(of)])());
  const tuple = (xs: string[]) => `(${xs.join(", ")}${xs.length === 1 ? "," : ""})`;
  const out: string[] = [];
  for (let k = first; k < first + n; k++) {
    const m = pick([1, 2, 2, 3]), lines = ["@njit", `def p${k}(u, w):`, `    v = ${expr(["u", "w"])}`];
    const same = list(m, ["u", "w", "v"]);
    if (pick([true, false])) lines.push(`    if ${pick(["u > w", "v % 2 == 0", "w == 0"])}: return ${tuple(pick([same, list(m, ["u", "v"])]))}`);
    if (pick([true, false])) lines.push(`    for j in ${pick(["[1..3]", "range(2)", "srange(1, 4)"])}:`, `        ${pick(["v, u = u, v", "v = v + j", `v = ${expr(["u", "v", "j"])}`])}`);
    lines.push(`    return ${tuple(same)}`);
    const deep = pick([true, false]), q = names(m, "q");
    if (deep) lines.push("@njit", `def g${k}(u, w):`, `    ${q.join(", ")}, = p${k}(${pick(["u, w", "w, u", "u + 1, w"])})`, `    return ${pick([tuple(q), tuple(list(m, q)), `p${k}(${q[0]}, w)`])}`);
    const b = names(m, "b"), all = ["x", "lo", "i", ...b];
    lines.push("@njit", `def f${k}(x, y):`, "    s = 0", "    lo = hi = x", `    ${b.join(" = ")} = y`, `    for i in ${pick(["[1..5]", "range(7)", "[y..y+4]", "srange(9, 1, -2)"])}:`,
      `        ${b.join(", ")}, = ${deep ? "g" : "p"}${k}(${pick(all)}, ${pick(all)})`, `        ${pick([`lo, hi = b0, ${b[m - 1]}`, "lo, hi = hi, b0", "lo = b0", "x, lo = lo, x"])}`,
      `        s ${pick(["+=", "-="])} ${pick([b.join(" + "), expr(all)])}`);
    if (pick([true, false, false])) lines.push(`        if abs(s) > ${pick(["10^4", "2^60"])}: ${pick(["break", "return lo, hi, s", "s = s % 1000"])}`);
    lines.push(`    return ${pick(["s", "lo, hi, s", `${b.join(", ")}, s`, "(lo, hi), (hi, s), x"])}`);
    out.push(lines.join("\n"), `cases.append((f${k}, (${pick(["1", "6", "-7", "12", "97", "2^31", "2^53-1", "-2^53", "3*2^60", "8/2", "2^54/1"])}, ${pick(["0", "3", "-2", "10", "2^52", "6/3"])})))`);
  }
  return out.join("\n") + "\n";
}
test("random programs of integers, with helpers that return tuples", async () => {
  const total = process.env.JIT_LONG ? 20000 : 600;
  for (const always of ["True", "False"]) {
    const count: Record<string, number> = { compile: 0, undo: 0, refuse: 0, wide: 0 };
    for (let k = 0; k < total; k += 200) {
      const source = `_njit.always(${always})\n` + programs(200, k);
      const m = await moduleOf(source);
      for (const [f, args] of m.cases) for (let again = 0; again < 3; again++) {
        const text = () => source.split("@njit\n").filter(x => new RegExp(`^def [pgf]${f.__name__.slice(1)}\\(`).test(x)).join("\n");
        let r;
        try { r = compare(m, f, args, f.__name__); } catch (e) { console.error(always, text()); throw e; }
        count[r.how]++;
        if (r.wide) count.wide++;
        if (r.how !== "compile" && process.env.JIT_WHY) console.log("WHY", r.how, repr(m._njit.signatures(f)));
      }
    }
    console.log(`programs, always(${always}), ${total} of 3 calls: ${JSON.stringify(count)}`);
    if (always === "True") assert.ok(count.compile > total && count.wide > total / 5, JSON.stringify(count));
  }
  (importModule("_njit") as any).always(true);
});

// Variables that are an int, a float, a bool or a Rational on different paths, and results whose sign of zero is seen.
function mixed(n: number, first: number): string {
  let seed = 0x71c3 + first;
  const pick = <T>(xs: T[]) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return xs[Math.floor(seed * xs.length / 2 ** 32)];
  };
  // An integer of integers: often 0, and by each kernel that could give -0.
  const int = (): string => {
    const a = pick(["x", "n", "i", "-x", "x*i", "-i"]), m = pick(["2", "3", "-2", "8"]);
    return pick([`power_mod(${a}, i, ${pick(["1", "2", "3", "8"])})`, `(${a}) % ${m}`, `(${a}) // ${m}`, `(${a})*0`, `0*(${a})`, `-(${a})`, `gcd(${a}, ${m})`, `lcm(${a}, 0)`, `floor((${a})/${m})`, `ceil((${a})/${m})`, `int((${a})/${m})`,
      `kronecker(${a}, 2)`, `abs(${a})`, `(${a})^${pick(["1", "2", "3"])}`, `ZZ(${a})`, `ZZ(i).quo_rem(3)[1]`, `ZZ(${a}).powermod(2, 3)`, `valuation(i, 2)`, `inverse_mod(i, 1)`, `(${a}) - (${a})`]);
  };
  const num = (): string => pick([() => "v", () => "v", () => "w", () => `v ${pick(["+", "-", "*"])} ${pick(["i", "1", "w", "0", "x"])}`, () => `v/${pick(["1", "2", "-2", "3"])}`, () => `${pick(["0", "6", "i"])}/v`, () => "-v", () => "abs(v)", () => "2*v/2", () => `(v/2)*${pick(["2", "4", "2^60"])}`, int])();
  const change = () => pick([() => "float(i)", () => "float(v)", () => "v/1", () => "v/2", () => "i/1", () => "i", () => "x", () => "-float(0)", () => "0", () => "w", () => pick(["i > 2", "v == 0", "w", "i", "float(x)"]), () => "float(i)/2", int, int])();
  const seen = () => pick([() => `math.copysign(1, ${num()})`, () => `math.copysign(1, ${int()})`, () => `math.copysign(1, ${int()} + 0*v)`, () => `math.atan2(${int()}, -1)`, () => `1/float(${int()})`, () => `1/(${num()})`, () => `(${num()} ${pick(["==", "<", ">="])} ${num()})`, () => `float(${num()})`, num, int])();
  const out: string[] = [];
  for (let k = first; k < first + n; k++) {
    const lines = ["@njit", `def m${k}(x, n):`, "    i = 1", `    v = ${pick(["3", "x", "n", "x/1", "0", "float(3)/2", pick(["x > 0", "x", "3"])])}`, `    w = ${pick(["x", "2", "n", "float(0)"])}`, `    r = ${pick(["0", "0", "float(0)"])}`];
    const inner = [`if ${pick(["i > 1", "i % 2 == 0", "x > i", "v == 0", "n < 0"])}: ${pick(["v", "v", "w"])} = ${change()}`];
    if (pick([true, false, false])) inner.push(`else: v = ${change()}`);
    if (pick([true, false, false])) inner.push("v, w = w, v");
    inner.push(`r ${pick(["+=", "+=", "-=", "="])} ${seen()}`);
    if (pick([true, true, true, false])) lines.push(`    for i in ${pick(["[1..3]", "range(n)", "srange(1, 5)", "[1..n]", "[2, 1..-2]"])}:`, ...inner.map(l => "        " + l));
    else lines.push(...inner.map(l => "    " + l));
    lines.push(`    return ${pick([() => "r", () => "r", () => "v/2", () => "v", () => "r, i", num, seen, () => `${num()} == ${num()}`])()}`);
    out.push(lines.join("\n"), `cases.append((m${k}, (${pick(["0", "1", "-2", "2", "-3", "5", "2^53-1", "-2^60", "4/2"])}, ${pick(["0", "1", "2", "3", "4", "-1"])})))`);
  }
  return out.join("\n") + "\n";
}
test("random programs whose variables change type, and the sign of a zero", async () => {
  // The two programs of a review: x/2 with x an int here and a float elsewhere, and a power's zero.
  const m = await moduleOf(`
@njit
def f(n):
    x = 3
    for i in range(n):
        if i > 1:
            x = float(i)
    return (x/2)*2^60 + 1 == 3*2^59
@njit
def g(n):
    x = 4
    if n: x = 4.0
    return x/2
@njit
def h(a):
    r = 0
    for i in [1..3]:
        r += math.copysign(1, power_mod(a, i, 2)) + 1/float(1 + a.powermod(i, 2))
    return r
`);
  for (const [f, ...args] of [["f", 1], ["f", 4], ["g", 0], ["g", 1], ["h", -2], ["h", -3]] as [string, ...number[]][]) compare(m, m[f], args, f + args);
  assert.equal(m.run(m.f, [1], true), "bool:False");
  assert.equal(m.run(m.h, [-2], true), "float:6.0");
  const total = process.env.JIT_LONG ? 20000 : 1000;
  const count: Record<string, number> = { compile: 0, undo: 0, refuse: 0, wide: 0 };
  let wrong = 0;
  for (let k = 0; k < total; k += 200) {
    const source = mixed(200, k), mod = await moduleOf(source);
    for (const [f, args] of mod.cases) for (let again = 0; again < 2; again++) {
      try {
        const r = compare(mod, f, args, f.__name__);
        count[r.how]++;
        if (r.wide) count.wide++;
        if (r.how !== "compile" && process.env.JIT_WHY) console.log("WHY", r.how, repr(mod._njit.signatures(f)));
      } catch (e) {
        if (++wrong <= 5) console.error(String((e as Error).message).split("\n").slice(0, 8).join("\n"), source.split("@njit\n").find(x => x.startsWith(`def ${f.__name__}(`)));
      }
    }
  }
  console.log(`mixed types, ${total} of 2 calls: ${JSON.stringify(count)}`);
  assert.equal(wrong, 0, wrong + " wrong answers");
  assert.ok(count.compile > total / 2, JSON.stringify(count));
});

function meeting(): Row[] {
  const rows: Row[] = [];
  for (const [x, y] of [["12", "7"], ["4/2", "3"], ["4/2", "3/1"], ["-9/3", "2"], ["2^60/1", "3"], ["2^60", "7/1"]]) rows.push(
    ["return divmod(x, y)", `${x}, ${y}, 0`], ["return pow(x, 2), pow(x, 3)", `${x}, ${y}, 0`],
    ["s = z\nfor t in (x, y, 3):\n    s = s*2 + t\nreturn s", `${x}, ${y}, 0`], ["s = z\nfor i, t in enumerate((x, y)):\n    s += t*i\nreturn s", `${x}, ${y}, 0`],
    ["if z:\n    w = x\nif z:\n    return w/1\nreturn y", `${x}, ${y}, 1`], ["if z:\n    w = x\nreturn w", `${x}, ${y}, 0`],
    ["return d(x), d(x, y)", `${x}, ${y}, 0`]);
  rows.push(["s = 0\nfor i, k in enumerate(range(x), y):\n    s += k.gcd(12)*i\nreturn s, s/1", "20, 7, 0", "compile"],
    ["s = 0\nfor i, j in zip(range(x), reversed(range(y))):\n    s += gcd(i, j)^2\nreturn s", "20, 17, 0", "compile"],
    ["s = 0\nfor p in prime_range(x):\n    for i, q in enumerate(range(p)):\n        s += i*q\nreturn s", "30, 0, 0", "compile"],
    ["s = 0\nfor k in [1..x]:\n    a, b = divmod(k*k, y)\n    s += a - b\nreturn s", "30, 7, 0", "compile"],
    ["return pow(x, y)", "2, -3, 0"], ["return pow(x, y)", "2/1, 3, 0"], ["return round(x)", "4/2, 0, 0", "refuse"],
    ["s = 0\nfor i in range(x):\n    s += i\nreturn s", "4/2, 0, 0", "refuse"], ["return np.full(3, x).sum()", "4/2, 0, 0", "refuse"],
    ["return (np.arange(3.0)*x).sum()", "4/2, 0, 0", "refuse"], ["a = np.ones(3)\nreturn (a/x + a^2 + a*x).sum()", "2, 0, 0", "compile"]);
  return rows;
}
const HELPER = "@njit\ndef d(a, b=4/2):\n    return a*b\n";
test("Sage's integers in enumerate, zip, divmod, defaults and loops over a tuple", async () => {
  const m = await batchWith(HELPER, meeting());
  assert.ok(m.compile > 30, JSON.stringify(m));
});

test("Sage functions without a marker: the same values, types and objects, and every check agrees", async () => {
  const old = { ...tuning };
  unmarked = auto.on = watching.every = true;
  tuning.hot = 0;
  try {
    for (const check of [0, Infinity]) {
      tuning.check = check;
      const count: Record<string, number> = { compile: 0, undo: 0, refuse: 0, wide: 0 };
      const add = (c: Record<string, number>) => { for (const k in c) count[k] += c[k]; };
      add(await batchWith(HELPER, meeting()));
      const few = ["1", "-3", "12", "2^53", "6/2", "-12/3", "0/1", "1/1", "True"], rows: Row[] = [];
      for (const x of few) for (const y of few) rows.push(["return x", `${x}, ${y}, 0`], ["return x, y, x", `${x}, ${y}, 0`], ["return +x, -x, abs(x), x*1, x + 0, x - 0, x^1, x/1, x//1", `${x}, ${y}, 0`],
        ["return QQ(x), ZZ(x), QQ(y)", `${x}, ${y}, 0`], ["return max(x, y), min(x, y), (x if z else y)", `${x}, ${y}, 1`], ["return x + y, x*y, y + x", `${x}, ${y}, 0`], ["a = x + 1\nb = a\nreturn a, b, (a, y)", `${x}, ${y}, 0`]);
      rows.push(["return half", "0, 0, 0"], ["return half, half", "0, 0, 0"], ["return half + 0*x", "0, 0, 0"]);
      add(await batchWith("half = 4/2\n", rows));
      const total = process.env.JIT_LONG ? 6000 : 400;
      for (let k = 0; k < total; k += 200) for (const source of [mixed(200, k), programs(200, k), arrays(200, k)]) {
        const m = await moduleOf(source);
        for (const [f, args] of m.cases) for (let again = 0; again < 2; again++) {
          const r = compare(m, f, args, f.__name__ + source.split("@njit\n").find(x => x.startsWith(`def ${f.__name__}(`)));
          count[r.how]++;
        }
      }
      console.log(`unmarked, ${check ? "every call" : "no call"} checked: ${JSON.stringify(count)}`);
      assert.deepEqual(problems, []);
      assert.ok(count.compile > total, JSON.stringify(count));
    }
  } finally {
    Object.assign(tuning, old);
    unmarked = auto.on = watching.every = false;
  }
});

/** Random programs of whole arrays: in-place operations, and other names for the arrays they change. */
function arrays(n: number, first: number): string {
  let seed = 0x3a7d + first;
  const pick = <T>(xs: T[]) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return xs[Math.floor(seed * xs.length / 2 ** 32)];
  };
  const value = () => pick(["2", "3", "float(1)/2", "x", "a", "b", "c", "a + 1", "b*x", "a/2", "c^2", "1/x", "-b"]);
  const line = () => pick([
    () => `${pick(["a", "a", "b", "c"])} ${pick(["/=", "/=", "^=", "**=", "+=", "-=", "*=", "//=", "%="])} ${value()}`,
    () => `${pick(["a", "b", "c"])} ${pick(["/=", "^=", "**="])} ${pick(["2", "x"])}`, () => `${pick(["b", "c"])} = ${pick(["a", "b", "c"])}`,
    () => `${pick(["a", "b", "c"])} = ${value()} + a`, () => `s += ${pick(["a", "b", "c"])}[${pick(["0", "1", "-1"])}]`])();
  const out: string[] = [];
  for (let k = first; k < first + n; k++) {
    const lines = Array.from({ length: pick([1, 2, 3, 4]) }, line);
    if (pick([true, false, false])) lines.push(`for i in ${pick(["[1..2]", "range(2)", "srange(3)"])}:`, ...Array.from({ length: pick([1, 2]) }, () => "    " + line()));
    if (pick([true, false, false])) lines.push(`if ${pick(["x > 2", "s > 1"])}:`, "    " + line(), "else:", "    " + line());
    const floats = ["np.array([1.5, -2.0, 4.0])", "np.array([0.25, 3.0, 1.0])"], a = pick([...floats, ...floats, "np.array([1, 2, 5])"]);
    out.push("@njit", `def a${k}(a, b, x):`, "    c = a", "    s = float(0)", ...lines.map(l => "    " + l), `    return ${pick(["s", "s, c[0]", "c", "a", "a, c", "b, s"])}`,
      `q = ${a}`, `cases.append((a${k}, (q, ${pick(["q", pick(floats), "np.array([2, 1, 3])"])}, ${pick(["2", "3", "float(0.5)", "float(1)", "float(2)"])})))`);
  }
  return "np.seterr(all='ignore')\n" + out.join("\n") + "\n";
}
test("in-place operations on an array change it for everyone who has it", async () => {
  const rows: Row[] = [];
  for (const op of ["/=", "^=", "**=", "+=", "-=", "*=", "//=", "%="]) for (const y of ["2", "y", "a", "z", "z + 1"]) {
    // (an array as an exponent is not compiled)
    const how = /[az]/.test(y) && (op === "^=" || op === "**=") ? "refuse" : "compile";
    rows.push(
    [`a = x\na ${op} ${y.replace("a", "x")}\nreturn x[2], a[1]`, "np.array([1.0, 2.0, 4.0]), 3, np.array([3.0, 0.5, 2.0])", how],
    [`x ${op} ${y.replace("a", "x")}\nreturn 0`, "np.array([1.0, 2.0, 4.0]), 3, np.array([3.0, 0.5, 2.0])", how]);
  }
  // (a quotient that an array of integers can't hold is an error in both; a number that becomes an array is a new one)
  rows.push(["x /= 2\nreturn x", "np.arange(3), 0, 0", "refuse"], ["x ^= 2\nreturn x", "np.arange(3), 0, 0", "compile"],
    ["y /= x\nreturn y", "np.array([1.0, 2.0]), float(3), 0", "compile"], ["y ^= x\nreturn y", "np.array([1.0, 2.0]), float(3), 0", "refuse"]);
  await batch(rows);
  const total = process.env.JIT_LONG ? 6000 : 400, count: Record<string, number> = { compile: 0, undo: 0, refuse: 0 };
  for (let k = 0; k < total; k += 200) {
    const source = arrays(200, k), m = await moduleOf(source);
    for (const [f, args] of m.cases) count[compare(m, f, args, source.split("@njit\n").find(x => x.startsWith(`def ${f.__name__}(`))!).how]++;
  }
  console.log(`arrays, ${total} calls: ${JSON.stringify(count)}`);
  assert.ok(count.compile > total / 4, JSON.stringify(count));
});

test("what the look before the compiler turns away, the compiler has no type for", async () => {
  const m = await moduleOf(`
import collections, decimal, fractions, functools
class F(float): pass
class I(int): pass
class S(str): pass
class T(tuple): pass
class L(list): pass
class D(dict): pass
class N(np.float64): pass
class Rational: pass
class Own:
    def __float__(self): return 1.0
P = collections.namedtuple("P", "x y")
never = [None.__class__, "a", "", [], [1.5], {}, {1: 2}, len, show, lambda x: x, Own, Own(), S("a"), L([1]), D(), D(a=1), collections.OrderedDict(), collections.defaultdict(int)]
values = never + [b"a", None, True, False, int(3), int(2)**70, 1.5, float(2), float("nan"), 1j, 3, 2/3, 4/2, -7, 2^80, (), (int(1), 2.5), (1, 2/3), (int(1), "a"), ([],), P(1.5, float(2)), T([1.5]),
    F(1.5), I(3), N(2), Rational(), Ellipsis, NotImplemented, range(3), set(), frozenset(), slice(None), decimal.Decimal(1), fractions.Fraction(1, 2), functools.partial(show), iter([]), np, np.float64, np.dtype("f8")]
values += [getattr(np, t)(1) for t in "bool int8 int16 int32 int64 uint8 uint16 uint32 uint64 float32 float64 complex64 complex128".split()]
values += [np.zeros(k, t) for k in ((), 3, (2, 2), (2, 2, 2)) for t in ("f8", "i8", "f4", "i4", "?", "u1", "c16", "O", "U3", ">f8")]
values += [np.zeros(4)[::2]]
`);
  let turned = 0, taken = 0;
  for (const x of m.values) {
    if (typeOf(x) !== null) taken++;
    if (!never(x)) continue;
    turned++;
    assert.equal(typeOf(x), null, repr(x));
  }
  for (const x of m.never) assert.ok(never(x), repr(x));
  assert.ok(taken >= 25 && turned >= 20, `${taken} ${turned}`);
});
