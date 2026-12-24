// Python adapter for the JIT differential gate. Both calls use the same
// runtime. The first has compilation disabled, including inside callees.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as C from "../src/compile";
import * as Obj from "../src/runtime/object";
import { floatBits } from "../src/runtime/ops";
import { NDArray } from "../src/runtime/numpy";
import { NUMPY } from "../src/jit/dispatch";

const header = `
import numpy as np, math, sys, io, struct, warnings, _njit
from _njit import dispatcher as njit
_njit.always(True)
# (at an odd address, and beginning inside another object's memory)
def moved(v, by):
    v = np.array(v)
    return np.frombuffer(bytearray(by) + bytearray(v.tobytes()), dtype=v.dtype, offset=by)
def bits(n, words, dtype):
    words = (words * n)[:n]
    return np.frombuffer(bytearray(struct.pack("<%d%s" % (n, "Q" if dtype == "f8" else "I"), *words)), dtype=dtype)
modes = {}
def run(f, args, on):
    _njit.enable(on)
    np.random.seed(17)
    np.random.standard_normal()
    stream = np.random._global._g
    if f.__name__ == "other_stream":
        np.random._global._g = np.random.default_rng(7)._g
    old = sys.stdout
    capture = io.StringIO()
    sys.stdout = capture
    # (a warning that is printed goes to sys.__stderr__)
    errors, real, sys.stderr, sys.__stderr__ = sys.stderr, sys.__stderr__, capture, capture
    try:
        # (warnings too: one given before a rollback would come twice)
        with warnings.catch_warnings(record=True) as given:
            warnings.simplefilter("always")
            try:
                with np.errstate(**modes.get(f.__name__, {})): value, err = f(*args), None
            except Exception as e:
                value, err = None, (type(e).__name__, str(e))
        for w in given: print(w.category.__name__, w.message)
    finally:
        # (the state the call left, also where it seeded: then the module has another generator)
        rng = [np.random.get_state()] if f.__name__ != "other_stream" else []
        np.random._global._g = stream
        rng.append(np.random.get_state())
        sys.stdout, sys.stderr, sys.__stderr__ = old, errors, real
        _njit.enable(True)
    return value, err, capture.getvalue(), rng
cases = []
`;
let seq = 0;
function moduleOf(code: string) {
  const id = "differential_" + ++seq;
  return C.execModule(header + code, "<" + id + ">", id);
}

function positions(a: NDArray) {
  const out: number[] = [];
  function visit(d: number, p: number) {
    if (d === a.shape.length) out.push(p);
    else for (let i = 0; i < a.shape[d]; i++) visit(d + 1, p + i * a.strides[d]);
  }
  visit(0, a.offset);
  return out;
}
function arrays(x: any): NDArray[] {
  return x instanceof NDArray ? [x] : Array.isArray(x) ? x.flatMap(arrays) : [];
}
/** Whether every NaN counts as the same. */
let anyNaN = false;
/** The memory of an array's data. (An unaligned array's is a DataView, `raw`, and its elements are not at whole indices.) */
function bytesOf(d: any): Buffer {
  const v = d.raw ?? d;
  return Buffer.from(v.buffer, v.byteOffset, v.byteLength);
}
function snapshot(x: any): unknown {
  if (x instanceof NDArray) {
    const bytes = bytesOf(x.data);
    const nan = (i: number) => anyNaN && x.dt.kind === "f" && x.data[i] !== x.data[i];
    const w = x.data.BYTES_PER_ELEMENT;
    // (the order in memory too: a later sum adds in it)
    return [Obj.typeName(x), x.dt.name, x.shape, x.shape.map((n, d) => n > 1 && x.size ? x.strides[d] : 0), positions(x).map(i => nan(i) ? "nan" : bytes.toString("hex", w * i, w * (i + 1))).join("")];
  }
  if (Array.isArray(x)) return [Obj.typeName(x), x.map(snapshot)];
  if (x instanceof Obj.FloatBox) return ["FloatBox", anyNaN && x.v !== x.v ? "nan" : floatBits(x, x.v)];
  if (typeof x === "number") return ["number", anyNaN && x !== x ? "nan" : floatBits(x, x)];
  if (x !== null && typeof x === "object" && "$v" in x) return [Obj.typeName(x), snapshot(x.$v), anyNaN ? null : x.$f32];
  return [typeof x, x];
}

// Observe every overlap, including two views of a private copy where no
// argument aliases either view. Reset the argument storage between runs.
function observe(m: any, f: any, args: any[], on: boolean) {
  const inputs = arrays(args);
  const saved = inputs.map(a => Buffer.from(bytesOf(a.data)));
  try {
    const [r, error, output, rng] = m.run(f, args, on);
    const results = arrays(r);
    const state = () => [...results, ...inputs].map(snapshot);
    // Compare which arrays are one object, within the result and back to
    // arguments. Numbers and tuples promise only equal values and types.
    const ids = new Map<object, number>();
    function aliases(x: any): unknown {
      if (Array.isArray(x)) return x.map(aliases);
      if (x === null || typeof x !== "object" || x instanceof Obj.FloatBox || "$v" in x) return null;
      if (!ids.has(x)) ids.set(x, ids.size);
      return ids.get(x);
    }
    const before = [aliases(args), aliases(r), snapshot(r), snapshot(error), output, snapshot(args), snapshot(rng)];
    const writes: unknown[] = [];
    for (const a of results) for (const i of a.size > 100 ? positions(a).slice(0, 2) : positions(a)) {
      a.data[i] = a.dt.kind === "b" ? +!a.data[i] : a.data[i] === 9 ? 8 : 9;
      writes.push(state());
    }
    return { before, writes };
  } finally {
    inputs.forEach((a, i) => bytesOf(a.data).set(saved[i]));
  }
}
const refusals = new Map<string, number>();
let compiled = 0, deopts = 0, refused = 0, wide = 0;
function compare(m: any, f: any, args: any[], expect = "compile") {
  const stats = () => m._njit.stats(f);
  const start = stats(), prev = m._njit.bigints(f);
  anyNaN = expect === "nans";
  const plain = observe(m, f, args, false);
  const actual = observe(m, f, args, true);
  anyNaN = false;
  const label = f.__name__;
  assert.deepStrictEqual(actual, plain, label);
  const end = stats();
  const hit = end[0] - start[0], undo = end[2] - start[2];
  compiled += hit;
  deopts += undo;
  refused += 1 - hit - undo;
  if (process.env.JIT_WHY && !hit && !undo) for (const [, , why] of m._njit.signatures(f)) refusals.set(String(why).split("\n")[0].replace(/line \d+/i, ""), 1 + (refusals.get(String(why).split("\n")[0].replace(/line \d+/i, "")) ?? 0));
  const count = m._njit.bigints(f) - prev;
  if (count) wide++;
  if (["corpus", "any", "bits", "nans"].includes(expect)) return;
  if (expect === "refuse") assert.equal(hit + undo, 0, label);
  else if (expect === "undo") assert.equal(undo, 1, label);
  else {
    assert.equal(hit, 1, label + " " + JSON.stringify(m._njit.signatures(f)));
    if (expect === "wide" || expect === "small") assert.equal(count > 0, expect === "wide", label);
  }
}

type Row = [body: string, args: string, expect?: string, modes?: string];
function batch(rows: Row[]) {
  const code = rows.map(([body, args], i) =>
    `@njit\ndef f${i}(a, x, y):\n    ${body.replaceAll("\n", "\n    ")}\ncases.append((f${i}, (${args})))\n` + (rows[i][3] ? `modes["f${i}"] = dict(${rows[i][3]})\n` : "")).join("");
  const m = moduleOf(code);
  for (const [i, [f, args]] of m.cases.entries()) {
    try {
      compare(m, f, args, rows[i][2]);
      // NumPy 2.5.1 on x86-64. Warm calls must preserve the sign of
      // the invalid quotient, even on two successive interpreter runs.
      if (/return np\.(mean|median)\(x\)$/.test(rows[i][0]) && args[1].size === 0) {
        for (const on of [false, true]) {
          const [r] = m.run(f, args, on);
          assert.equal(floatBits(r.$v, Number(r.$v)), 0xfff8000000000000n);
        }
      }
    }
    catch (e) { console.error(rows[i]); throw e; }
  }
}
function edges(): Row[] {
  const rows: Row[] = [];
  for (const x of ["2**53-1", "2**53", "-2**53", "-2**53+1", "0"]) for (const y of [3, -3]) {
    rows.push(["return x+y, x-y, x*y, x//y, x%y, x-x, float(x*0)", `np.zeros(0), ${x}, ${y}`]);
  }
  rows.push(
    ["return x, -y, x+y, x*y, x//y, x%y", "np.zeros(0), -0.0, 1.0"],
    ["return x, x != x, y", "np.zeros(0), float('nan'), -0.0"],
    ["return a[1:]", "np.arange(4.), 0, 0"],
    ["return np.median(a[0][0])", "((np.arange(8., dtype=np.float32),),), 0, 0", "refuse"],
    ["return np.median(a[0][0])", "((np.arange(1.,9.).reshape(2,2,2),),), 0, 0", "refuse"],
    ["return np.median(a[0][0])", "((np.arange(1.,9.)[::-2],),), 0, 0"],
    ["return a[::-1], a[1:]", "np.array([True,False,True]), 0, 0"],
    ["b = a.copy()\nreturn b[:2], b[1:]", "np.arange(1,4), 0, 0"],
    ["b = a.copy()\nreturn b[:2,1:], b[1:,:2]", "np.arange(1.,10.).reshape(3,3), 0, 0"],
    ["for v in a:\n    x += v\nreturn x", "np.zeros(0), 1, 1"],
    ["for i in range(y):\n    x *= 3\nreturn x", "np.zeros(0), 1, 0", "small"],
    ["for i in range(y):\n    x *= 3\nreturn x", "np.zeros(0), 1, 20", "small"],
    ["for i in range(y):\n    x *= 3\nreturn x", "np.zeros(0), 1, 40", "wide"],
    ["for i in range(len(a)):\n    x *= 3\n    a[i] = x\nreturn x, a", "np.zeros(4), 2**52, 0", "wide"],
    ["for i in range(y):\n    x *= 3\nreturn x, x / 2., -x, abs(x), bool(x)", "np.zeros(0), -2**52, 5", "wide"],
    ["print(x, y)\nreturn x", "np.zeros(0), 1, 2", "refuse"],
    ["return ~x, x << y, y << 60, 1 << 1100", "None, 2**53-2, 2"],
    // numbers that are in a result more than once
    ["z = x + 2.0\nreturn z, z, (z, x), x", "None, 1.0, 2"],
    ["z = x + 2.0\nw = z\nfor i in range(y): w = w + 0.0 if i else z\nreturn z, w", "None, 1.0, 0"],
    ["z = x + 2.0\nw = z\nfor i in range(y): w = w + 0.0 if i else z\nreturn z, w", "None, 1.0, 2", "any"],
    ["z = x + 2.5\nw = z\nfor i in range(y): w = w + 1.0 if i else z\nreturn z, w, +w", "None, 1.0, 3"],
    ["u, v = x + 1.0, x + 2.0\nfor i in range(y): u, v = v, u\nreturn u, v, u", "None, 1.0, 3"],
    ["return +x, x, float(x), +y, y", "None, np.float64(2.0), 3.0"],
    ["return +x, +y", "None, True, 2**60"],
    ["() = (x,)\nreturn 5", "None, 1, 0", "refuse"],
    // (a conversion chosen for an int, where a later round of the loop brings a float)
    ["z = 1\nw = 0\nfor i in range(y):\n  w = +z\n  z = x\nreturn w, z", "None, 2.5, 3", "any"],
    ["z = a[0]\nreturn z, z, a[0]", "np.array([2.0, 3.0]), 0, 0"],
    ["return (x*3+9007199254740993) & 255, (x*3+9007199254740993) % 256", "None, 5, 0", "wide"],
    ["return a.sum(), np.mean(a)", "np.array([1e308, 1e308]), 0, 0", "undo"],
    ["return a.sum(), np.mean(a)", "np.array([np.inf, -np.inf]), 0, 0", "undo"],
    ["return a.sum(), np.mean(a)", "np.array([np.inf, 1.0]), 0, 0"],
    ["return a.sum(), np.mean(a)", "np.array([np.nan, 1.0]), 0, 0"],
    ["b = np.copy(a)\nreturn b, a.copy(), b.sum()", "np.arange(6.0).reshape(2, 3).T, 0, 0"],
    ["return x.sqrt()", "None, 2.0, 0", "refuse"],
    ["return x.isfinite()", "None, np.float64(2.0), 0", "refuse"],
    // what Codex's review of enumerate, zip, seeds and defaults found
    ["if x: z = 42\nw = z if x else 7\nreturn z", "None, False, 0", "undo"],
    ["if x: z = 42\nw = x and z\nreturn z", "None, False, 0", "any"],
    ["i = 0\nwhile i < x:\n  if i: z = i\n  w = z if i else 0\n  i += 1\nreturn w", "None, 3, 0"],
    ["for i in reversed(zip(range(3), range(3))): return x\nreturn -1", "np.arange(4), 1, 0", "refuse"],
    ["for i in reversed(enumerate(range(3))): return x\nreturn -1", "np.arange(4), 1, 0", "refuse"],
    ["for i in reversed(reversed(range(3))): return x\nreturn -1", "np.arange(4), 1, 0", "refuse"],
    ["for i in reversed(a.flat): return x\nreturn -1", "np.arange(4), 1, 0", "refuse"],
    ["for i in reversed(a): return i\nreturn -1", "np.arange(4), 1, 0"],
    ["for i in reversed(range(x)): return i\nreturn -1", "None, 4, 0"],
    ["c = 0\nfor i, j in enumerate(range(2.5)): c += i\nreturn c", "None, 0, 0", "refuse"],
    ["c = 0\nfor i, j in enumerate(range(0), 1.5): c += i\nreturn c", "None, 0, 0", "refuse"],
    ["c = 0\nfor i, j in enumerate(range(2), start=1.5): c += i\nreturn c", "None, 0, 0", "refuse"],
    ["c = 0\nn = 1\nfor k in range(2):\n  for i in range(n): c += 1\n  n = 2.2\nreturn c", "None, 0, 0", "refuse"],
    ["return np.full((), 7).shape", "None, 0, 0", "refuse"],
    ["return a.amax()", "np.arange(4), 0, 0", "refuse"],
    ["return a.amin()", "np.arange(4), 0, 0", "refuse"],
    ["np.random.seed(size=5)\nreturn 1", "None, 0, 0", "refuse"],
    ["np.random.seed(x)\nreturn np.random.rand(), np.random.uniform(0.0, 1.0)", "None, 0, 0"],
    ["z = 0.0\nfor i in range(x):\n  np.random.seed(i)\n  z += np.random.rand()\nreturn z", "None, 40, 0"],
    ["for i in range(3):\n  np.random.seed(i)\n  z = np.random.rand()\nreturn z // x", "None, 0, 0", "undo"],
    ["return x & y, x | y, x ^ y", "None, True, False"],
    ["s = 0\nfor i in range(y):\n    x = (1103515245 * x + 12345) & 0x7fffffff\n    s ^= x >> 3\nreturn s, x", "None, 1, 50"],
    // the elements of a[i][j], a row that is kept, and one stored through
    ["return a[1][2], a[-1][-2], a[x][y]", "np.arange(12.).reshape(3,4)[:, ::-1], 0, 3"],
    ["a[1][2] = x\na[-1][-y] += x\nr = a[0]\nr[1] = x\nreturn r[y], a", "np.arange(12.).reshape(3,4), 7.5, 2"],
    ["s = 0.0\nr = a[0]\nfor i in range(a.shape[0]):\n    r = a[i]\n    for j in range(a.shape[1]):\n        s += r[j] * a[i][j]\nreturn s, r", "np.arange(12.).reshape(3,4).T, 0, 0"],
    ["r = a[x]\na[x] = a[y]\nreturn r", "np.arange(12.).reshape(3,4), 0, 1"],
  );
  // whole arrays: operations merged into one loop, stores into parts, masks, products, one axis
  rows.push(
    ["return a.sum(), a.mean()", "np.array([2**53-1, 5, -5, -2**53+1, 7]), 0, 0", "any"],
    ["return a.sum(), a.mean()", "np.array([2**53-1, -5, 5, -7, 3]), 0, 0", "any"],
    ["return a.sum(), a.mean()", "np.array([2**52, 2**52, 2**52, -2**52]), 0, 0", "any"],
    ["for i in range(3):\n    a += x\n    a *= y\nraise ValueError('no')", "(np.arange(1., 7.)*1.5), 2.5, 3.0", "any"],
    ["b = a[1:]\nb += a[:-1]\nb *= b\nb -= b[::-1]\nreturn a", "(np.arange(1., 7.)*1.5), 2.5, 3.0"],
    ["b = np.zeros(6)\nc = b[1:]\nb += a\nc += b[:-1]\nb += b[::-1]\nc *= c\nreturn b, c", "(np.arange(1., 7.)*1.5), 2.5, 3.0"],
    ["a += x\na *= 1e300\na *= 1e300\nreturn a", "(np.arange(1., 7.)*1.5), 2.5, 3.0", "any"],
    ["b = a.copy()\nb += x\nb *= 1e300\nb *= 1e300\nreturn a", "(np.arange(1., 7.)*1.5), 2.5, 3.0", "any"],
    ["for i in range(8):\n    a[i] = x\n    a[i] += 1\n    a[:, i] = i\nraise ValueError('no')", "np.arange(8000.).reshape(8,1000), 2.5, 3.0", "any"],
    ["for i in range(8):\n    a[i, 2:900] = a[i, 3:901]\n    a[i, 5] = x\nreturn a.sum()", "np.arange(8000.).reshape(8,1000), 2.5, 3.0"],
    ["a[2:40] = a[:38]\na[:38] = a[2:40]\na[1:] += a[:-1]\nreturn a", "np.arange(100.), 2.5, 3.0"],
    ["a[::-1][2:40] = a[:38]\nreturn a", "np.arange(100.), 2.5, 3.0"],
    ["a.T[1:] += x\na.T[:] = a.T[::-1]\nreturn a", "np.arange(12.).reshape(3,4), 2.5, 3.0"],
    ["m = a > x\nm &= a < 7\nm[1:] = m[:-1]\nm |= ~m\nreturn m", "(np.arange(1., 7.)*1.5), 2.5, 3.0"],
    ["for i in range(20):\n    a[1:5] = x\n    a[50:90] = i\nraise ValueError('no')", "np.arange(100.), 2.5, 3.0", "any"],
    ["return a + y, a - x, x - a, a * y * x, a / y, x / y, -a, abs(a), +a, a + y - x * a", "(np.arange(1., 7.)*1.5), 2.5, (np.arange(1., 7.)*1.5)[::-1]"],
    ["return a < y, a <= x, x > a, a == y, a != y, (a >= x) & (y < x), (a > y) | (a < x), ~(a > x), (a > x) ^ (y > x)", "(np.arange(1., 7.)*1.5), 2.5, (np.arange(1., 7.)*1.5)[::-1]"],
    ["return np.where(a > x, a, y), np.where(a > y, x, a), np.where(a < x, 1, 0), np.where(a < x, 1.0, a), np.where(a < y, a > x, y > x)", "(np.arange(1., 7.)*1.5), 2.5, (np.arange(1., 7.)*1.5)[::-1]"],
    ["return np.maximum(a, x), np.minimum(y, a), np.sqrt(np.abs(a)), np.abs(a) + np.sqrt(abs(y))", "(np.arange(1., 7.)*1.5), 2.5, (np.arange(1., 7.)*1.5)[::-1]", "any"],
    ["return (a - x) ** 2, a ** 2.0, abs(a) ** 0.5 + 1, a ** 1.0, a ** 0.0, a ** 1", "(np.arange(1., 7.)*1.5), 2.5, (np.arange(1., 7.)*1.5)[::-1]"],
    ["b = a.copy()\nb += y\nc = b\nb *= x\nb -= a\nreturn b, c, a", "(np.arange(1., 7.)*1.5), 2.5, (np.arange(1., 7.)*1.5)[::-1]", "any"],
    ["b = a\nb += x\nc = a * 2\nb -= y\nreturn b, c, a", "(np.arange(1., 7.)*1.5), 2.5, (np.arange(1., 7.)*1.5)[::-1]", "any"],
    ["return a + y, a - x, x - a, a * y * x, a / y, x / y, -a, abs(a), +a, a + y - x * a", "(np.arange(12.)-5.5).reshape(3,4), 1.5, np.arange(4.)+1"],
    ["return a < y, a <= x, x > a, a == y, a != y, (a >= x) & (y < x), (a > y) | (a < x), ~(a > x), (a > x) ^ (y > x)", "(np.arange(12.)-5.5).reshape(3,4), 1.5, np.arange(4.)+1"],
    ["return np.where(a > x, a, y), np.where(a > y, x, a), np.where(a < x, 1, 0), np.where(a < x, 1.0, a), np.where(a < y, a > x, y > x)", "(np.arange(12.)-5.5).reshape(3,4), 1.5, np.arange(4.)+1"],
    ["return np.maximum(a, x), np.minimum(y, a), np.sqrt(np.abs(a)), np.abs(a) + np.sqrt(abs(y))", "(np.arange(12.)-5.5).reshape(3,4), 1.5, np.arange(4.)+1", "any"],
    ["return (a - x) ** 2, a ** 2.0, abs(a) ** 0.5 + 1, a ** 1.0, a ** 0.0, a ** 1", "(np.arange(12.)-5.5).reshape(3,4), 1.5, np.arange(4.)+1"],
    ["b = a.copy()\nb += y\nc = b\nb *= x\nb -= a\nreturn b, c, a", "(np.arange(12.)-5.5).reshape(3,4), 1.5, np.arange(4.)+1", "any"],
    ["b = a\nb += x\nc = a * 2\nb -= y\nreturn b, c, a", "(np.arange(12.)-5.5).reshape(3,4), 1.5, np.arange(4.)+1", "any"],
    ["return a + y, a - x, x - a, a * y * x, a / y, x / y, -a, abs(a), +a, a + y - x * a", "(np.arange(12.)-5.5).reshape(3,4).T, 3, np.arange(3.)+.5"],
    ["return a < y, a <= x, x > a, a == y, a != y, (a >= x) & (y < x), (a > y) | (a < x), ~(a > x), (a > x) ^ (y > x)", "(np.arange(12.)-5.5).reshape(3,4).T, 3, np.arange(3.)+.5"],
    ["return np.where(a > x, a, y), np.where(a > y, x, a), np.where(a < x, 1, 0), np.where(a < x, 1.0, a), np.where(a < y, a > x, y > x)", "(np.arange(12.)-5.5).reshape(3,4).T, 3, np.arange(3.)+.5"],
    ["return np.maximum(a, x), np.minimum(y, a), np.sqrt(np.abs(a)), np.abs(a) + np.sqrt(abs(y))", "(np.arange(12.)-5.5).reshape(3,4).T, 3, np.arange(3.)+.5", "any"],
    ["return (a - x) ** 2, a ** 2.0, abs(a) ** 0.5 + 1, a ** 1.0, a ** 0.0, a ** 1", "(np.arange(12.)-5.5).reshape(3,4).T, 3, np.arange(3.)+.5"],
    ["b = a.copy()\nb += y\nc = b\nb *= x\nb -= a\nreturn b, c, a", "(np.arange(12.)-5.5).reshape(3,4).T, 3, np.arange(3.)+.5", "any"],
    ["b = a\nb += x\nc = a * 2\nb -= y\nreturn b, c, a", "(np.arange(12.)-5.5).reshape(3,4).T, 3, np.arange(3.)+.5", "any"],
    ["return a + y, a - x, x - a, a * y * x, a / y, x / y, -a, abs(a), +a, a + y - x * a", "(np.arange(12.)-5.5).reshape(3,4)[::2, ::-1], np.float64(2.5), np.array([[2.],[3.]])"],
    ["return a < y, a <= x, x > a, a == y, a != y, (a >= x) & (y < x), (a > y) | (a < x), ~(a > x), (a > x) ^ (y > x)", "(np.arange(12.)-5.5).reshape(3,4)[::2, ::-1], np.float64(2.5), np.array([[2.],[3.]])"],
    ["return np.where(a > x, a, y), np.where(a > y, x, a), np.where(a < x, 1, 0), np.where(a < x, 1.0, a), np.where(a < y, a > x, y > x)", "(np.arange(12.)-5.5).reshape(3,4)[::2, ::-1], np.float64(2.5), np.array([[2.],[3.]])"],
    ["return np.maximum(a, x), np.minimum(y, a), np.sqrt(np.abs(a)), np.abs(a) + np.sqrt(abs(y))", "(np.arange(12.)-5.5).reshape(3,4)[::2, ::-1], np.float64(2.5), np.array([[2.],[3.]])", "any"],
    ["return (a - x) ** 2, a ** 2.0, abs(a) ** 0.5 + 1, a ** 1.0, a ** 0.0, a ** 1", "(np.arange(12.)-5.5).reshape(3,4)[::2, ::-1], np.float64(2.5), np.array([[2.],[3.]])"],
    ["b = a.copy()\nb += y\nc = b\nb *= x\nb -= a\nreturn b, c, a", "(np.arange(12.)-5.5).reshape(3,4)[::2, ::-1], np.float64(2.5), np.array([[2.],[3.]])", "any"],
    ["b = a\nb += x\nc = a * 2\nb -= y\nreturn b, c, a", "(np.arange(12.)-5.5).reshape(3,4)[::2, ::-1], np.float64(2.5), np.array([[2.],[3.]])", "any"],
    ["return a + y, a - x, x - a, a * y * x, a / y, x / y, -a, abs(a), +a, a + y - x * a", "np.arange(1,13).reshape(3,4), 3, np.arange(1,13).reshape(3,4)[:, ::-1]"],
    ["return a < y, a <= x, x > a, a == y, a != y, (a >= x) & (y < x), (a > y) | (a < x), ~(a > x), (a > x) ^ (y > x)", "np.arange(1,13).reshape(3,4), 3, np.arange(1,13).reshape(3,4)[:, ::-1]"],
    ["return np.where(a > x, a, y), np.where(a > y, x, a), np.where(a < x, 1, 0), np.where(a < x, 1.0, a), np.where(a < y, a > x, y > x)", "np.arange(1,13).reshape(3,4), 3, np.arange(1,13).reshape(3,4)[:, ::-1]"],
    ["return np.maximum(a, x), np.minimum(y, a), np.sqrt(np.abs(a)), np.abs(a) + np.sqrt(abs(y))", "np.arange(1,13).reshape(3,4), 3, np.arange(1,13).reshape(3,4)[:, ::-1]", "any"],
    ["return (a - x) ** 2, a ** 2.0, abs(a) ** 0.5 + 1, a ** 1.0, a ** 0.0, a ** 1", "np.arange(1,13).reshape(3,4), 3, np.arange(1,13).reshape(3,4)[:, ::-1]"],
    ["b = a.copy()\nb += y\nc = b\nb *= x\nb -= a\nreturn b, c, a", "np.arange(1,13).reshape(3,4), 3, np.arange(1,13).reshape(3,4)[:, ::-1]", "any"],
    ["b = a\nb += x\nc = a * 2\nb -= y\nreturn b, c, a", "np.arange(1,13).reshape(3,4), 3, np.arange(1,13).reshape(3,4)[:, ::-1]", "any"],
    ["return a + y, a - x, x - a, a * y * x, a / y, x / y, -a, abs(a), +a, a + y - x * a", "np.arange(1,13).reshape(3,4), np.int64(4), np.arange(1,4).reshape(3,1)"],
    ["return a < y, a <= x, x > a, a == y, a != y, (a >= x) & (y < x), (a > y) | (a < x), ~(a > x), (a > x) ^ (y > x)", "np.arange(1,13).reshape(3,4), np.int64(4), np.arange(1,4).reshape(3,1)"],
    ["return np.where(a > x, a, y), np.where(a > y, x, a), np.where(a < x, 1, 0), np.where(a < x, 1.0, a), np.where(a < y, a > x, y > x)", "np.arange(1,13).reshape(3,4), np.int64(4), np.arange(1,4).reshape(3,1)"],
    ["return np.maximum(a, x), np.minimum(y, a), np.sqrt(np.abs(a)), np.abs(a) + np.sqrt(abs(y))", "np.arange(1,13).reshape(3,4), np.int64(4), np.arange(1,4).reshape(3,1)", "any"],
    ["return (a - x) ** 2, a ** 2.0, abs(a) ** 0.5 + 1, a ** 1.0, a ** 0.0, a ** 1", "np.arange(1,13).reshape(3,4), np.int64(4), np.arange(1,4).reshape(3,1)"],
    ["b = a.copy()\nb += y\nc = b\nb *= x\nb -= a\nreturn b, c, a", "np.arange(1,13).reshape(3,4), np.int64(4), np.arange(1,4).reshape(3,1)", "any"],
    ["b = a\nb += x\nc = a * 2\nb -= y\nreturn b, c, a", "np.arange(1,13).reshape(3,4), np.int64(4), np.arange(1,4).reshape(3,1)", "any"],
    ["return a + y, a - x, x - a, a * y * x, a / y, x / y, -a, abs(a), +a, a + y - x * a", "(np.arange(1., 7.)*1.5), 2, np.arange(1, 7)"],
    ["return a < y, a <= x, x > a, a == y, a != y, (a >= x) & (y < x), (a > y) | (a < x), ~(a > x), (a > x) ^ (y > x)", "(np.arange(1., 7.)*1.5), 2, np.arange(1, 7)"],
    ["return np.where(a > x, a, y), np.where(a > y, x, a), np.where(a < x, 1, 0), np.where(a < x, 1.0, a), np.where(a < y, a > x, y > x)", "(np.arange(1., 7.)*1.5), 2, np.arange(1, 7)"],
    ["return np.maximum(a, x), np.minimum(y, a), np.sqrt(np.abs(a)), np.abs(a) + np.sqrt(abs(y))", "(np.arange(1., 7.)*1.5), 2, np.arange(1, 7)", "any"],
    ["return (a - x) ** 2, a ** 2.0, abs(a) ** 0.5 + 1, a ** 1.0, a ** 0.0, a ** 1", "(np.arange(1., 7.)*1.5), 2, np.arange(1, 7)"],
    ["b = a.copy()\nb += y\nc = b\nb *= x\nb -= a\nreturn b, c, a", "(np.arange(1., 7.)*1.5), 2, np.arange(1, 7)", "any"],
    ["b = a\nb += x\nc = a * 2\nb -= y\nreturn b, c, a", "(np.arange(1., 7.)*1.5), 2, np.arange(1, 7)", "any"],
    ["return a + y, a - x, x - a, a * y * x, a / y, x / y, -a, abs(a), +a, a + y - x * a", "np.arange(1,13).reshape(3,4), 2.5, (np.arange(12.)-5.5).reshape(3,4)"],
    ["return a < y, a <= x, x > a, a == y, a != y, (a >= x) & (y < x), (a > y) | (a < x), ~(a > x), (a > x) ^ (y > x)", "np.arange(1,13).reshape(3,4), 2.5, (np.arange(12.)-5.5).reshape(3,4)"],
    ["return np.where(a > x, a, y), np.where(a > y, x, a), np.where(a < x, 1, 0), np.where(a < x, 1.0, a), np.where(a < y, a > x, y > x)", "np.arange(1,13).reshape(3,4), 2.5, (np.arange(12.)-5.5).reshape(3,4)"],
    ["return np.maximum(a, x), np.minimum(y, a), np.sqrt(np.abs(a)), np.abs(a) + np.sqrt(abs(y))", "np.arange(1,13).reshape(3,4), 2.5, (np.arange(12.)-5.5).reshape(3,4)", "any"],
    ["return (a - x) ** 2, a ** 2.0, abs(a) ** 0.5 + 1, a ** 1.0, a ** 0.0, a ** 1", "np.arange(1,13).reshape(3,4), 2.5, (np.arange(12.)-5.5).reshape(3,4)"],
    ["b = a.copy()\nb += y\nc = b\nb *= x\nb -= a\nreturn b, c, a", "np.arange(1,13).reshape(3,4), 2.5, (np.arange(12.)-5.5).reshape(3,4)", "any"],
    ["b = a\nb += x\nc = a * 2\nb -= y\nreturn b, c, a", "np.arange(1,13).reshape(3,4), 2.5, (np.arange(12.)-5.5).reshape(3,4)", "any"],
    ["return a + y, a - x, x - a, a * y * x, a / y, x / y, -a, abs(a), +a, a + y - x * a", "np.zeros(0), 1.5, np.ones(1)"],
    ["return a < y, a <= x, x > a, a == y, a != y, (a >= x) & (y < x), (a > y) | (a < x), ~(a > x), (a > x) ^ (y > x)", "np.zeros(0), 1.5, np.ones(1)"],
    ["return np.where(a > x, a, y), np.where(a > y, x, a), np.where(a < x, 1, 0), np.where(a < x, 1.0, a), np.where(a < y, a > x, y > x)", "np.zeros(0), 1.5, np.ones(1)"],
    ["return np.maximum(a, x), np.minimum(y, a), np.sqrt(np.abs(a)), np.abs(a) + np.sqrt(abs(y))", "np.zeros(0), 1.5, np.ones(1)", "any"],
    ["return (a - x) ** 2, a ** 2.0, abs(a) ** 0.5 + 1, a ** 1.0, a ** 0.0, a ** 1", "np.zeros(0), 1.5, np.ones(1)"],
    ["b = a.copy()\nb += y\nc = b\nb *= x\nb -= a\nreturn b, c, a", "np.zeros(0), 1.5, np.ones(1)", "any"],
    ["b = a\nb += x\nc = a * 2\nb -= y\nreturn b, c, a", "np.zeros(0), 1.5, np.ones(1)", "any"],
    ["return a + y, a - x, x - a, a * y * x, a / y, x / y, -a, abs(a), +a, a + y - x * a", "np.zeros((0,3)), 1, np.ones(3)"],
    ["return a < y, a <= x, x > a, a == y, a != y, (a >= x) & (y < x), (a > y) | (a < x), ~(a > x), (a > x) ^ (y > x)", "np.zeros((0,3)), 1, np.ones(3)"],
    ["return np.where(a > x, a, y), np.where(a > y, x, a), np.where(a < x, 1, 0), np.where(a < x, 1.0, a), np.where(a < y, a > x, y > x)", "np.zeros((0,3)), 1, np.ones(3)"],
    ["return np.maximum(a, x), np.minimum(y, a), np.sqrt(np.abs(a)), np.abs(a) + np.sqrt(abs(y))", "np.zeros((0,3)), 1, np.ones(3)", "any"],
    ["return (a - x) ** 2, a ** 2.0, abs(a) ** 0.5 + 1, a ** 1.0, a ** 0.0, a ** 1", "np.zeros((0,3)), 1, np.ones(3)"],
    ["b = a.copy()\nb += y\nc = b\nb *= x\nb -= a\nreturn b, c, a", "np.zeros((0,3)), 1, np.ones(3)", "any"],
    ["b = a\nb += x\nc = a * 2\nb -= y\nreturn b, c, a", "np.zeros((0,3)), 1, np.ones(3)", "any"],
    ["return a + y, a - x, x - a, a * y * x, a / y, x / y, -a, abs(a), +a, a + y - x * a", "np.array([-0.0, 0.0, 5e-324, 1e-308]), 2, np.array([1.0, -3.0, 3.0, 7.0])"],
    ["return a < y, a <= x, x > a, a == y, a != y, (a >= x) & (y < x), (a > y) | (a < x), ~(a > x), (a > x) ^ (y > x)", "np.array([-0.0, 0.0, 5e-324, 1e-308]), 2, np.array([1.0, -3.0, 3.0, 7.0])"],
    ["return np.where(a > x, a, y), np.where(a > y, x, a), np.where(a < x, 1, 0), np.where(a < x, 1.0, a), np.where(a < y, a > x, y > x)", "np.array([-0.0, 0.0, 5e-324, 1e-308]), 2, np.array([1.0, -3.0, 3.0, 7.0])"],
    ["return np.maximum(a, x), np.minimum(y, a), np.sqrt(np.abs(a)), np.abs(a) + np.sqrt(abs(y))", "np.array([-0.0, 0.0, 5e-324, 1e-308]), 2, np.array([1.0, -3.0, 3.0, 7.0])", "any"],
    ["return (a - x) ** 2, a ** 2.0, abs(a) ** 0.5 + 1, a ** 1.0, a ** 0.0, a ** 1", "np.array([-0.0, 0.0, 5e-324, 1e-308]), 2, np.array([1.0, -3.0, 3.0, 7.0])"],
    ["b = a.copy()\nb += y\nc = b\nb *= x\nb -= a\nreturn b, c, a", "np.array([-0.0, 0.0, 5e-324, 1e-308]), 2, np.array([1.0, -3.0, 3.0, 7.0])", "any"],
    ["b = a\nb += x\nc = a * 2\nb -= y\nreturn b, c, a", "np.array([-0.0, 0.0, 5e-324, 1e-308]), 2, np.array([1.0, -3.0, 3.0, 7.0])", "any"],
    ["return a // x, a % x, x // (a + 100), x % (a + 100)", "(np.arange(1., 7.)*1.5), 2.5, 0"],
    ["return (a + 20) ** -1.0, (a + 20) ** x, (a + 20) ** -2, a ** 3, a ** 4", "(np.arange(1., 7.)*1.5), 2.5, 0"],
    ["return np.exp(a), np.sin(a), np.cos(a), np.tanh(a), np.floor(a), np.ceil(a), np.isnan(a), np.isfinite(a), np.isinf(a), np.log(a + 20), np.cbrt(a), np.exp(-(a - 1) ** 2 / 2) / np.sqrt(2 * np.pi)", "(np.arange(1., 7.)*1.5), 2.5, 0"],
    ["return a // x, a % x, x // (a + 100), x % (a + 100)", "(np.arange(12.)-5.5).reshape(3,4), 1.5, 0"],
    ["return (a + 20) ** -1.0, (a + 20) ** x, (a + 20) ** -2, a ** 3, a ** 4", "(np.arange(12.)-5.5).reshape(3,4), 1.5, 0"],
    ["return np.exp(a), np.sin(a), np.cos(a), np.tanh(a), np.floor(a), np.ceil(a), np.isnan(a), np.isfinite(a), np.isinf(a), np.log(a + 20), np.cbrt(a), np.exp(-(a - 1) ** 2 / 2) / np.sqrt(2 * np.pi)", "(np.arange(12.)-5.5).reshape(3,4), 1.5, 0"],
    ["return a // x, a % x, x // (a + 100), x % (a + 100)", "(np.arange(1., 7.)*1.5)*-1, np.float64(3), 0"],
    ["return (a + 20) ** -1.0, (a + 20) ** x, (a + 20) ** -2, a ** 3, a ** 4", "(np.arange(1., 7.)*1.5)*-1, np.float64(3), 0"],
    ["return np.exp(a), np.sin(a), np.cos(a), np.tanh(a), np.floor(a), np.ceil(a), np.isnan(a), np.isfinite(a), np.isinf(a), np.log(a + 20), np.cbrt(a), np.exp(-(a - 1) ** 2 / 2) / np.sqrt(2 * np.pi)", "(np.arange(1., 7.)*1.5)*-1, np.float64(3), 0"],
    ["return a // x, a % x, x // (a + 100), x % (a + 100)", "np.array([-0.0,0.0,3.0,-7.5]), -2.0, 0"],
    ["return (a + 20) ** -1.0, (a + 20) ** x, (a + 20) ** -2, a ** 3, a ** 4", "np.array([-0.0,0.0,3.0,-7.5]), -2.0, 0"],
    ["return np.exp(a), np.sin(a), np.cos(a), np.tanh(a), np.floor(a), np.ceil(a), np.isnan(a), np.isfinite(a), np.isinf(a), np.log(a + 20), np.cbrt(a), np.exp(-(a - 1) ** 2 / 2) / np.sqrt(2 * np.pi)", "np.array([-0.0,0.0,3.0,-7.5]), -2.0, 0"],
    ["return a ** 3, a ** 0, a ** 5", "np.arange(1,13).reshape(3,4), 1, 0"],
    ["return x + a, a * True", "np.array([1.5]), 1, 0", "refuse"],
    ["return a / x", "np.array([1., 0.]), 0.0, 1", "any"],
    ["return a * x", "np.array([1., 0.]), 0.0, 1", "any"],
    ["return a + x", "np.array([1., 0.]), 0.0, 1", "any"],
    ["return a - x", "np.array([1., 0.]), 0.0, 1", "any"],
    ["return a // x", "np.array([1., 0.]), 0.0, 1", "any"],
    ["return a % x", "np.array([1., 0.]), 0.0, 1", "any"],
    ["return abs(a) ** 0.5", "np.array([1., 0.]), 0.0, 1", "any"],
    ["return np.sqrt(a - 1)", "np.array([1., 0.]), 0.0, 1", "any"],
    ["return a > x", "np.array([1., 0.]), 0.0, 1", "any"],
    ["return np.where(a > 0, a, x)", "np.array([1., 0.]), 0.0, 1", "any"],
    ["return np.where(a > 0, a, x) + 1", "np.array([1., 0.]), 0.0, 1", "any"],
    ["return np.maximum(a, x)", "np.array([1., 0.]), 0.0, 1", "any"],
    ["return np.log(a - 1)", "np.array([1., 0.]), 0.0, 1", "any"],
    ["return np.exp(a * x)", "np.array([1., 0.]), 0.0, 1", "any"],
    ["return x / a", "np.array([1., 0.]), 0.0, 1", "any"],
    ["return a ** -1", "np.array([1., 0.]), 0.0, 1", "any"],
    ["return a ** x", "np.array([1., 0.]), 0.0, 1", "any"],
    ["return a / x", "np.array([1., np.inf]), 2.0, 1", "any"],
    ["return a * x", "np.array([1., np.inf]), 2.0, 1", "any"],
    ["return a + x", "np.array([1., np.inf]), 2.0, 1", "any"],
    ["return a - x", "np.array([1., np.inf]), 2.0, 1", "any"],
    ["return a // x", "np.array([1., np.inf]), 2.0, 1", "any"],
    ["return a % x", "np.array([1., np.inf]), 2.0, 1", "any"],
    ["return abs(a) ** 0.5", "np.array([1., np.inf]), 2.0, 1", "any"],
    ["return np.sqrt(a - 1)", "np.array([1., np.inf]), 2.0, 1", "any"],
    ["return a > x", "np.array([1., np.inf]), 2.0, 1", "any"],
    ["return np.where(a > 0, a, x)", "np.array([1., np.inf]), 2.0, 1", "any"],
    ["return np.where(a > 0, a, x) + 1", "np.array([1., np.inf]), 2.0, 1", "any"],
    ["return np.maximum(a, x)", "np.array([1., np.inf]), 2.0, 1", "any"],
    ["return np.log(a - 1)", "np.array([1., np.inf]), 2.0, 1", "any"],
    ["return np.exp(a * x)", "np.array([1., np.inf]), 2.0, 1", "any"],
    ["return x / a", "np.array([1., np.inf]), 2.0, 1", "any"],
    ["return a ** -1", "np.array([1., np.inf]), 2.0, 1", "any"],
    ["return a ** x", "np.array([1., np.inf]), 2.0, 1", "any"],
    ["return a / x", "np.array([np.nan, 1.]), 2.0, 1", "any"],
    ["return a * x", "np.array([np.nan, 1.]), 2.0, 1", "any"],
    ["return a + x", "np.array([np.nan, 1.]), 2.0, 1", "any"],
    ["return a - x", "np.array([np.nan, 1.]), 2.0, 1", "any"],
    ["return a // x", "np.array([np.nan, 1.]), 2.0, 1", "any"],
    ["return a % x", "np.array([np.nan, 1.]), 2.0, 1", "any"],
    ["return abs(a) ** 0.5", "np.array([np.nan, 1.]), 2.0, 1", "any"],
    ["return np.sqrt(a - 1)", "np.array([np.nan, 1.]), 2.0, 1", "any"],
    ["return a > x", "np.array([np.nan, 1.]), 2.0, 1", "any"],
    ["return np.where(a > 0, a, x)", "np.array([np.nan, 1.]), 2.0, 1", "any"],
    ["return np.where(a > 0, a, x) + 1", "np.array([np.nan, 1.]), 2.0, 1", "any"],
    ["return np.maximum(a, x)", "np.array([np.nan, 1.]), 2.0, 1", "any"],
    ["return np.log(a - 1)", "np.array([np.nan, 1.]), 2.0, 1", "any"],
    ["return np.exp(a * x)", "np.array([np.nan, 1.]), 2.0, 1", "any"],
    ["return x / a", "np.array([np.nan, 1.]), 2.0, 1", "any"],
    ["return a ** -1", "np.array([np.nan, 1.]), 2.0, 1", "any"],
    ["return a ** x", "np.array([np.nan, 1.]), 2.0, 1", "any"],
    ["return a / x", "np.array([1e308, 1.]), 1e10, 1", "any"],
    ["return a * x", "np.array([1e308, 1.]), 1e10, 1", "any"],
    ["return a + x", "np.array([1e308, 1.]), 1e10, 1", "any"],
    ["return a - x", "np.array([1e308, 1.]), 1e10, 1", "any"],
    ["return a // x", "np.array([1e308, 1.]), 1e10, 1", "any"],
    ["return a % x", "np.array([1e308, 1.]), 1e10, 1", "any"],
    ["return abs(a) ** 0.5", "np.array([1e308, 1.]), 1e10, 1", "any"],
    ["return np.sqrt(a - 1)", "np.array([1e308, 1.]), 1e10, 1", "any"],
    ["return a > x", "np.array([1e308, 1.]), 1e10, 1", "any"],
    ["return np.where(a > 0, a, x)", "np.array([1e308, 1.]), 1e10, 1", "any"],
    ["return np.where(a > 0, a, x) + 1", "np.array([1e308, 1.]), 1e10, 1", "any"],
    ["return np.maximum(a, x)", "np.array([1e308, 1.]), 1e10, 1", "any"],
    ["return np.log(a - 1)", "np.array([1e308, 1.]), 1e10, 1", "any"],
    ["return np.exp(a * x)", "np.array([1e308, 1.]), 1e10, 1", "any"],
    ["return x / a", "np.array([1e308, 1.]), 1e10, 1", "any"],
    ["return a ** -1", "np.array([1e308, 1.]), 1e10, 1", "any"],
    ["return a ** x", "np.array([1e308, 1.]), 1e10, 1", "any"],
    ["return a / x", "np.array([2**53-1, 1]), 5, 1", "any"],
    ["return a * x", "np.array([2**53-1, 1]), 5, 1", "any"],
    ["return a + x", "np.array([2**53-1, 1]), 5, 1", "any"],
    ["return a - x", "np.array([2**53-1, 1]), 5, 1", "any"],
    ["return a // x", "np.array([2**53-1, 1]), 5, 1", "any"],
    ["return a % x", "np.array([2**53-1, 1]), 5, 1", "any"],
    ["return abs(a) ** 0.5", "np.array([2**53-1, 1]), 5, 1", "any"],
    ["return np.sqrt(a - 1)", "np.array([2**53-1, 1]), 5, 1", "any"],
    ["return a > x", "np.array([2**53-1, 1]), 5, 1", "any"],
    ["return np.where(a > 0, a, x)", "np.array([2**53-1, 1]), 5, 1", "any"],
    ["return np.where(a > 0, a, x) + 1", "np.array([2**53-1, 1]), 5, 1", "any"],
    ["return np.maximum(a, x)", "np.array([2**53-1, 1]), 5, 1", "any"],
    ["return np.log(a - 1)", "np.array([2**53-1, 1]), 5, 1", "any"],
    ["return np.exp(a * x)", "np.array([2**53-1, 1]), 5, 1", "any"],
    ["return x / a", "np.array([2**53-1, 1]), 5, 1", "any"],
    ["return a ** -1", "np.array([2**53-1, 1]), 5, 1", "any"],
    ["return a ** x", "np.array([2**53-1, 1]), 5, 1", "any"],
    ["return a / x", "np.array([2**53+2, 1]), 5, 1", "any"],
    ["return a * x", "np.array([2**53+2, 1]), 5, 1", "any"],
    ["return a + x", "np.array([2**53+2, 1]), 5, 1", "any"],
    ["return a - x", "np.array([2**53+2, 1]), 5, 1", "any"],
    ["return a // x", "np.array([2**53+2, 1]), 5, 1", "any"],
    ["return a % x", "np.array([2**53+2, 1]), 5, 1", "any"],
    ["return abs(a) ** 0.5", "np.array([2**53+2, 1]), 5, 1", "any"],
    ["return np.sqrt(a - 1)", "np.array([2**53+2, 1]), 5, 1", "any"],
    ["return a > x", "np.array([2**53+2, 1]), 5, 1", "any"],
    ["return np.where(a > 0, a, x)", "np.array([2**53+2, 1]), 5, 1", "any"],
    ["return np.where(a > 0, a, x) + 1", "np.array([2**53+2, 1]), 5, 1", "any"],
    ["return np.maximum(a, x)", "np.array([2**53+2, 1]), 5, 1", "any"],
    ["return np.log(a - 1)", "np.array([2**53+2, 1]), 5, 1", "any"],
    ["return np.exp(a * x)", "np.array([2**53+2, 1]), 5, 1", "any"],
    ["return x / a", "np.array([2**53+2, 1]), 5, 1", "any"],
    ["return a ** -1", "np.array([2**53+2, 1]), 5, 1", "any"],
    ["return a ** x", "np.array([2**53+2, 1]), 5, 1", "any"],
    ["return a / x", "np.array([-1., 1.]), np.inf, 1", "any"],
    ["return a * x", "np.array([-1., 1.]), np.inf, 1", "any"],
    ["return a + x", "np.array([-1., 1.]), np.inf, 1", "any"],
    ["return a - x", "np.array([-1., 1.]), np.inf, 1", "any"],
    ["return a // x", "np.array([-1., 1.]), np.inf, 1", "any"],
    ["return a % x", "np.array([-1., 1.]), np.inf, 1", "any"],
    ["return abs(a) ** 0.5", "np.array([-1., 1.]), np.inf, 1", "any"],
    ["return np.sqrt(a - 1)", "np.array([-1., 1.]), np.inf, 1", "any"],
    ["return a > x", "np.array([-1., 1.]), np.inf, 1", "any"],
    ["return np.where(a > 0, a, x)", "np.array([-1., 1.]), np.inf, 1", "any"],
    ["return np.where(a > 0, a, x) + 1", "np.array([-1., 1.]), np.inf, 1", "any"],
    ["return np.maximum(a, x)", "np.array([-1., 1.]), np.inf, 1", "any"],
    ["return np.log(a - 1)", "np.array([-1., 1.]), np.inf, 1", "any"],
    ["return np.exp(a * x)", "np.array([-1., 1.]), np.inf, 1", "any"],
    ["return x / a", "np.array([-1., 1.]), np.inf, 1", "any"],
    ["return a ** -1", "np.array([-1., 1.]), np.inf, 1", "any"],
    ["return a ** x", "np.array([-1., 1.]), np.inf, 1", "any"],
    ["return a / x", "np.array([1., 2.]), np.nan, 1", "any"],
    ["return a * x", "np.array([1., 2.]), np.nan, 1", "any"],
    ["return a + x", "np.array([1., 2.]), np.nan, 1", "any"],
    ["return a - x", "np.array([1., 2.]), np.nan, 1", "any"],
    ["return a // x", "np.array([1., 2.]), np.nan, 1", "any"],
    ["return a % x", "np.array([1., 2.]), np.nan, 1", "any"],
    ["return abs(a) ** 0.5", "np.array([1., 2.]), np.nan, 1", "any"],
    ["return np.sqrt(a - 1)", "np.array([1., 2.]), np.nan, 1", "any"],
    ["return a > x", "np.array([1., 2.]), np.nan, 1", "any"],
    ["return np.where(a > 0, a, x)", "np.array([1., 2.]), np.nan, 1", "any"],
    ["return np.where(a > 0, a, x) + 1", "np.array([1., 2.]), np.nan, 1", "any"],
    ["return np.maximum(a, x)", "np.array([1., 2.]), np.nan, 1", "any"],
    ["return np.log(a - 1)", "np.array([1., 2.]), np.nan, 1", "any"],
    ["return np.exp(a * x)", "np.array([1., 2.]), np.nan, 1", "any"],
    ["return x / a", "np.array([1., 2.]), np.nan, 1", "any"],
    ["return a ** -1", "np.array([1., 2.]), np.nan, 1", "any"],
    ["return a ** x", "np.array([1., 2.]), np.nan, 1", "any"],
    ["return a / x", "np.array([1, 2]), 2**60, 1", "any"],
    ["return a * x", "np.array([1, 2]), 2**60, 1", "any"],
    ["return a + x", "np.array([1, 2]), 2**60, 1", "any"],
    ["return a - x", "np.array([1, 2]), 2**60, 1", "any"],
    ["return a // x", "np.array([1, 2]), 2**60, 1", "any"],
    ["return a % x", "np.array([1, 2]), 2**60, 1", "any"],
    ["return abs(a) ** 0.5", "np.array([1, 2]), 2**60, 1", "any"],
    ["return np.sqrt(a - 1)", "np.array([1, 2]), 2**60, 1", "any"],
    ["return a > x", "np.array([1, 2]), 2**60, 1", "any"],
    ["return np.where(a > 0, a, x)", "np.array([1, 2]), 2**60, 1", "any"],
    ["return np.where(a > 0, a, x) + 1", "np.array([1, 2]), 2**60, 1", "any"],
    ["return np.maximum(a, x)", "np.array([1, 2]), 2**60, 1", "any"],
    ["return np.log(a - 1)", "np.array([1, 2]), 2**60, 1", "any"],
    ["return np.exp(a * x)", "np.array([1, 2]), 2**60, 1", "any"],
    ["return x / a", "np.array([1, 2]), 2**60, 1", "any"],
    ["return a ** -1", "np.array([1, 2]), 2**60, 1", "any"],
    ["return a ** x", "np.array([1, 2]), 2**60, 1", "any"],
    ["return np.maximum(a, x), np.minimum(a, x), np.maximum(x, a)", "np.array([0.0, -0.0]), -0.0, 1", "any"],
    ["return a + y", "np.arange(3.), 0, np.arange(4.)", "any"],
    ["a += y\nreturn a", "np.arange(3.), 0, np.arange(6.).reshape(2,3)", "refuse"],
    ["a += y\nreturn a", "np.arange(3).reshape(1,3), 0, np.arange(6).reshape(2,3)", "any"],
    ["a /= 2\nreturn a", "np.arange(3), 0, 0", "refuse"],
    ["a @= y\nreturn a", "np.eye(2), 0, np.ones((2,2))", "refuse"],
    ["return np.maximum(x, y), np.minimum(x, y), np.maximum(y, 1)", "None, 2.5, 3"],
    ["return np.maximum(x, y)", "None, 0.0, -0.0", "any"],
    ["return np.maximum(x, y)", "None, 2**60, 3", "any"],
    ["t = a * 2\na[0] = x\nu = t + a\nreturn u, t", "(np.arange(1., 7.)*1.5), 77.0, 0"],
    ["t = a * 2\nb = a\nb += x\nreturn t + b, t.sum()", "(np.arange(1., 7.)*1.5), 77.0, 0"],
    ["t = a * 2\na[1:3] = x\nreturn t + 1", "(np.arange(1., 7.)*1.5), 77.0, 0"],
    ["t = a + 1\nreturn t * t, (a + x) * (a + x)", "(np.arange(1., 7.)*1.5), 0.5, 0"],
    ["for i in range(3):\n    a = a * 0.5 + x\nreturn a", "(np.arange(1., 7.)*1.5), 0.5, 0"],
    ["for i in range(3):\n    a += x\n    x = x * 2\nreturn a, x", "(np.arange(1., 7.)*1.5), 0.5, 0"],
    ["for r in a:\n    r += x\n    r *= r\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 0.5, 0"],
    ["a[:] = y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7.5"],
    ["a[:] += y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7.5"],
    ["a[1:] = y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7.5"],
    ["a[1:] += y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7.5"],
    ["a[::2] = y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7.5"],
    ["a[::2] += y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7.5"],
    ["a[::-1] = y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7.5"],
    ["a[::-1] += y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7.5"],
    ["a[x] = y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7.5"],
    ["a[x] += y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7.5"],
    ["a[-1] = y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7.5"],
    ["a[-1] += y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7.5"],
    ["a[1:1] = y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7.5"],
    ["a[1:1] += y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7.5"],
    ["a[:-1:2] = y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7.5"],
    ["a[:-1:2] += y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7.5"],
    ["a[:, 1] = y\na[:, 1] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7"],
    ["a[:, 1] = y\na[:, 1] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 7"],
    ["a[:, 1] = y\na[:, 1] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 2.5"],
    ["a[:, 1] = y\na[:, 1] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 2.5"],
    ["a[:, 1] = y\na[:, 1] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, np.float64(1.5)"],
    ["a[:, 1] = y\na[:, 1] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, np.float64(1.5)"],
    ["a[:, x] = y\na[:, x] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7"],
    ["a[:, x] = y\na[:, x] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 7"],
    ["a[:, x] = y\na[:, x] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 2.5"],
    ["a[:, x] = y\na[:, x] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 2.5"],
    ["a[:, x] = y\na[:, x] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, np.float64(1.5)"],
    ["a[:, x] = y\na[:, x] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, np.float64(1.5)"],
    ["a[1:, :2] = y\na[1:, :2] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7"],
    ["a[1:, :2] = y\na[1:, :2] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 7"],
    ["a[1:, :2] = y\na[1:, :2] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 2.5"],
    ["a[1:, :2] = y\na[1:, :2] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 2.5"],
    ["a[1:, :2] = y\na[1:, :2] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, np.float64(1.5)"],
    ["a[1:, :2] = y\na[1:, :2] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, np.float64(1.5)"],
    ["a[x, :] = y\na[x, :] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7"],
    ["a[x, :] = y\na[x, :] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 7"],
    ["a[x, :] = y\na[x, :] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 2.5"],
    ["a[x, :] = y\na[x, :] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 2.5"],
    ["a[x, :] = y\na[x, :] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, np.float64(1.5)"],
    ["a[x, :] = y\na[x, :] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, np.float64(1.5)"],
    ["a[::-1, ::2] = y\na[::-1, ::2] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7"],
    ["a[::-1, ::2] = y\na[::-1, ::2] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 7"],
    ["a[::-1, ::2] = y\na[::-1, ::2] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 2.5"],
    ["a[::-1, ::2] = y\na[::-1, ::2] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 2.5"],
    ["a[::-1, ::2] = y\na[::-1, ::2] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, np.float64(1.5)"],
    ["a[::-1, ::2] = y\na[::-1, ::2] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, np.float64(1.5)"],
    ["a[:, -1] = y\na[:, -1] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7"],
    ["a[:, -1] = y\na[:, -1] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 7"],
    ["a[:, -1] = y\na[:, -1] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 2.5"],
    ["a[:, -1] = y\na[:, -1] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 2.5"],
    ["a[:, -1] = y\na[:, -1] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, np.float64(1.5)"],
    ["a[:, -1] = y\na[:, -1] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, np.float64(1.5)"],
    ["a[x, 1:] = y\na[x, 1:] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7"],
    ["a[x, 1:] = y\na[x, 1:] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 7"],
    ["a[x, 1:] = y\na[x, 1:] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 2.5"],
    ["a[x, 1:] = y\na[x, 1:] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 2.5"],
    ["a[x, 1:] = y\na[x, 1:] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, np.float64(1.5)"],
    ["a[x, 1:] = y\na[x, 1:] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, np.float64(1.5)"],
    ["a[-1, ::-2] = y\na[-1, ::-2] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7"],
    ["a[-1, ::-2] = y\na[-1, ::-2] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 7"],
    ["a[-1, ::-2] = y\na[-1, ::-2] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 2.5"],
    ["a[-1, ::-2] = y\na[-1, ::-2] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 2.5"],
    ["a[-1, ::-2] = y\na[-1, ::-2] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, np.float64(1.5)"],
    ["a[-1, ::-2] = y\na[-1, ::-2] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, np.float64(1.5)"],
    ["a[:, :] = y\na[:, :] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7"],
    ["a[:, :] = y\na[:, :] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 7"],
    ["a[:, :] = y\na[:, :] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 2.5"],
    ["a[:, :] = y\na[:, :] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 2.5"],
    ["a[:, :] = y\na[:, :] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, np.float64(1.5)"],
    ["a[:, :] = y\na[:, :] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, np.float64(1.5)"],
    ["a[1:, x] = y\na[1:, x] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 7"],
    ["a[1:, x] = y\na[1:, x] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 7"],
    ["a[1:, x] = y\na[1:, x] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 2.5"],
    ["a[1:, x] = y\na[1:, x] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, 2.5"],
    ["a[1:, x] = y\na[1:, x] *= y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, np.float64(1.5)"],
    ["a[1:, x] = y\na[1:, x] -= x\nreturn a", "(np.arange(12.)-5.5).reshape(3,4).T.copy(), 1, np.float64(1.5)"],
    ["a[1:4] = a[2:5]\nreturn a", "(np.arange(1., 7.)*1.5), 1, 0"],
    ["a[1:] = a[:-1]\nreturn a", "(np.arange(1., 7.)*1.5), 1, 0"],
    ["a[:-1] += a[1:]\na[::-1] = a\nreturn a", "(np.arange(1., 7.)*1.5), 1, 0"],
    ["a[0], a[1] = a[1], a[0]\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 0"],
    ["a[0] = a[1]\na[:, 0] = a[:, 1] + a[:, 2]\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 0"],
    ["a[:, :2] = y\na[1:] = y[::-1][:1]\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, np.array([[9.,8.]])", "any"],
    ["a[:] = y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, np.arange(4.)"],
    ["a[:] = y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, np.arange(3.)", "any"],
    ["a[:] = y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, np.arange(4)"],
    ["a[:] = y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, np.arange(4) > 1"],
    ["a[:] = y\nreturn a", "np.arange(1,13).reshape(3,4), 1, np.arange(4.)", "refuse"],
    ["a[:] = y\nreturn a", "np.arange(1,13).reshape(3,4), 1, 2.5", "refuse"],
    ["a[:, 1] = y\nreturn a", "np.arange(1,13).reshape(3,4), 1, True"],
    ["a[:, 1] = y\nreturn a", "np.arange(1,13).reshape(3,4), 1, 2**60", "any"],
    ["a[1:] = y\nreturn a", "np.array([True, False, True]), 1, False"],
    ["a[5] = y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 1.0", "any"],
    ["a[:, 9] = y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 1, 1.0", "any"],
    ["a[1:] = np.nan\na[0] = -0.0\nreturn a", "(np.arange(1., 7.)*1.5), 1, 0"],
    ["a[1:] = x\na[7] = 1\nreturn a", "(np.arange(1., 7.)*1.5), 1, 0", "any"],
    ["a[1:] = x\na[:2] = 0\nraise ValueError('no')", "(np.arange(1., 7.)*1.5), 1.0, 0", "any"],
    ["a[1] = 3.0\na[1:] = x\na[0] = 9.\na += 1\nraise ValueError('no')", "(np.arange(1., 7.)*1.5), 1.0, 0", "any"],
    ["b = np.zeros((3, 4))\nfor i in range(3):\n    b[i, :] = a[i, :] / (a[i, :].sum() + 1)\nreturn b", "(np.arange(12.)-5.5).reshape(3,4), 1, 0"],
    ["b = np.zeros((3, 4))\nfor i in range(3):\n    b[i] = a[i] - a[i].mean()\nb[:, 0] = 1\nreturn b", "(np.arange(12.)-5.5).reshape(3,4), 1, 0"],
    ["a[1:3] = x\nraise ValueError('no')", "np.arange(100.), 1.0, 0", "any"],
    ["a[1:3] = x\na[:] = 2\na[4:6] = x\nraise ValueError('no')", "np.arange(100.), 1.0, 0", "any"],
    ["return a[a > x], a[(a > x) & (a < x + 3)].sum(), a[a > 1000]", "(np.arange(1., 7.)*1.5), 4.0, 1"],
    ["a[a > x] = y\nreturn a", "(np.arange(1., 7.)*1.5), 4.0, 1"],
    ["a[a > x] += 1\nreturn a", "(np.arange(1., 7.)*1.5), 4.0, 1"],
    ["a[a > x] = a[a > x] * 2\nreturn a", "(np.arange(1., 7.)*1.5), 4.0, 1"],
    ["m = a > x\nb = a[m]\na[m] = b[::-1]\nreturn a, b, m", "(np.arange(1., 7.)*1.5), 4.0, 1"],
    ["return a[a > x], a[(a > x) & (a < x + 3)].sum(), a[a > 1000]", "(np.arange(12.)-5.5).reshape(3,4), 0.5, 1"],
    ["a[a > x] = y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 0.5, 1"],
    ["a[a > x] += 1\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 0.5, 1"],
    ["a[a > x] = a[a > x] * 2\nreturn a", "(np.arange(12.)-5.5).reshape(3,4), 0.5, 1"],
    ["m = a > x\nb = a[m]\na[m] = b[::-1]\nreturn a, b, m", "(np.arange(12.)-5.5).reshape(3,4), 0.5, 1"],
    ["return a[a > x], a[(a > x) & (a < x + 3)].sum(), a[a > 1000]", "(np.arange(12.)-5.5).reshape(3,4)[:, ::-1], 0.5, 1"],
    ["a[a > x] = y\nreturn a", "(np.arange(12.)-5.5).reshape(3,4)[:, ::-1], 0.5, 1"],
    ["a[a > x] += 1\nreturn a", "(np.arange(12.)-5.5).reshape(3,4)[:, ::-1], 0.5, 1"],
    ["a[a > x] = a[a > x] * 2\nreturn a", "(np.arange(12.)-5.5).reshape(3,4)[:, ::-1], 0.5, 1"],
    ["m = a > x\nb = a[m]\na[m] = b[::-1]\nreturn a, b, m", "(np.arange(12.)-5.5).reshape(3,4)[:, ::-1], 0.5, 1"],
    ["return a[a > x], a[(a > x) & (a < x + 3)].sum(), a[a > 1000]", "np.arange(1,13).reshape(3,4), 5, 1"],
    ["a[a > x] = y\nreturn a", "np.arange(1,13).reshape(3,4), 5, 1"],
    ["a[a > x] += 1\nreturn a", "np.arange(1,13).reshape(3,4), 5, 1"],
    ["a[a > x] = a[a > x] * 2\nreturn a", "np.arange(1,13).reshape(3,4), 5, 1"],
    ["m = a > x\nb = a[m]\na[m] = b[::-1]\nreturn a, b, m", "np.arange(1,13).reshape(3,4), 5, 1"],
    ["a[a > x] = y\nreturn a", "(np.arange(1., 7.)*1.5), 4.0, np.arange(2.)", "any"],
    ["a[a > 1000] = y\nreturn a", "(np.arange(1., 7.)*1.5), 4.0, np.arange(1.)", "any"],
    ["return a[y]", "(np.arange(12.)-5.5).reshape(3,4), 4.0, np.array([True, False, True])", "refuse"],
    ["return a[y]", "(np.arange(1., 7.)*1.5), 4.0, np.array([True, False])", "any"],
    ["a[y] = x\nreturn a", "(np.arange(1., 7.)*1.5), 4.0, np.array([True, False])", "any"],
    ["a[a] = False\nreturn a", "np.array([True, False, True]), 1, 0"],
    ["return a @ x, a @ y, np.dot(a, x), a.dot(y), x @ x, x.dot(x), np.dot(x, x), np.linalg.norm(x), np.linalg.norm(a), (a @ x) @ (a @ x)", "np.arange(6.).reshape(2,3)-1.5, np.arange(3.)+.5, np.arange(6.).reshape(3,2)"],
    ["return a @ x, a @ y, np.dot(a, x), a.dot(y), x @ x, x.dot(x), np.dot(x, x), np.linalg.norm(x), np.linalg.norm(a), (a @ x) @ (a @ x)", "np.arange(12.).reshape(3,4)[:, ::-2], np.array([.1,.7]), np.arange(6.).reshape(3,2).T"],
    ["return a @ x", "np.ones((2,3)), np.ones(2), 0", "any"],
    ["return a @ x", "np.arange(6).reshape(2,3), np.arange(3), 0", "refuse"],
    ["return a @ x, np.linalg.norm(a)", "np.full((2,2), 1e200), np.array([1e200, 1.]), 0", "any"],
    ["return a @ x", "np.array([[1., np.nan]]), np.ones(2), 0", "any"],
    ["return a @ x", "np.zeros((0,3)), np.ones(3), 0", "any"],
    ["return np.sum(a, axis=0), a.sum(axis=1), a.mean(axis=-1), a.max(0), np.min(a, axis=1), np.amax(a, axis=0), np.mean(a, axis=0) - 1, a.sum(1)", "(np.arange(12.)-5.5).reshape(3,4), 0, 0"],
    ["return np.sum(a, axis=0), a.sum(axis=1), a.mean(axis=-1), a.max(0), np.min(a, axis=1), np.amax(a, axis=0), np.mean(a, axis=0) - 1, a.sum(1)", "(np.arange(12.)-5.5).reshape(3,4).T, 0, 0"],
    ["return np.sum(a, axis=0), a.sum(axis=1), a.mean(axis=-1), a.max(0), np.min(a, axis=1), np.amax(a, axis=0), np.mean(a, axis=0) - 1, a.sum(1)", "np.arange(1,13).reshape(3,4), 0, 0"],
    ["return a.sum(axis=0), a.mean(axis=0), a.max(axis=-1)", "(np.arange(1., 7.)*1.5), 0, 0"],
    ["return a.sum(axis=1)", "(np.arange(1., 7.)*1.5), 0, 0", "refuse"],
    ["return a.sum(axis=y)", "(np.arange(12.)-5.5).reshape(3,4), 0, 0", "refuse"],
    ["return a.max(axis=0), a.sum(axis=0)", "np.array([[1., np.nan], [2., 3.]]), 0, 0", "any"],
    ["return a.sum(axis=0)", "np.full((2,2), 1.7e308), 0, 0", "any"],
    ["return a.max(axis=0)", "np.zeros((0,2)), 0, 0", "any"],
    ["return a.std(axis=0)", "(np.arange(12.)-5.5).reshape(3,4), 0, 0", "refuse"],
  );
  rows.push(
    ["i = 0\nv = 0.0\nfor i, v in enumerate(a):\n    x += i * v\nreturn x, i, v", "np.arange(1., 7.)*1.5, 0, 0"],
    ["i = v = None\nfor i, v in enumerate(a, y):\n    x += i * v\nreturn x", "np.arange(1., 7.)*1.5, 0, 3", "refuse"],
    ["for i, v in enumerate(a, start=y):\n    x += i * v\nreturn x", "np.arange(1., 7.)*1.5, 0, 3"],
    ["for i, (v, w) in enumerate(zip(a, a[::-1])):\n    x += i * v - w\n    if v > 5: break\nelse:\n    x = -1.0\nreturn x", "np.arange(1., 7.)*1.5, 0.0, 3"],
    ["for p in zip(a, a[2:]):\n    x += p[0] * p[1]\nreturn x", "np.arange(1., 7.)*1.5, 0.0, 3"],
    ["for i, v in zip(range(10, 0, -3), a):\n    x += i * v\nreturn x", "np.arange(1., 7.)*1.5, 0.0, 3"],
    ["for i, v in zip(range(2, y), a):\n    x += i * v\nreturn x", "np.arange(1., 7.)*1.5, 0.0, 4"],
    ["for i, v in zip(range(2, y), a):\n    x += i * v\nreturn x", "np.arange(1., 7.)*1.5, 0.0, -4"],
    ["for i in reversed(range(1, y, 2)):\n    x = 3 * x + i\nreturn x", "None, 1, 9"],
    ["for v in reversed(a):\n    x = 3 * x + v\nreturn x", "np.arange(1., 7.)*1.5, 1.0, 9"],
    ["for i, r in enumerate(a):\n    for v in r:\n        x += i * v\nreturn x", "(np.arange(12.)-5).reshape(3,4), 1.0, 9"],
    ["for v in a.flat:\n    x = 2 * x + v\nreturn x", "(np.arange(12.)-5).reshape(3,4)[::2, ::-1], 1.0, 9"],
    ["for v in a.T.flat:\n    x = 2 * x + v\nreturn x", "(np.arange(12.)-5).reshape(3,4), 1.0, 9"],
    ["for v in a.ravel():\n    x = 2 * x + v\nreturn x", "(np.arange(12.)-5).reshape(3,4).T, 1.0, 9"],
    ["b = a.ravel()\nb[1] = x\nc = a.flatten()\nc[2] = x\nreturn b, c, a", "(np.arange(12.)-5).reshape(3,4), 77.0, 9"],
    ["b = a.T\nb[1, 2] = x\nreturn b, a", "(np.arange(12.)-5).reshape(3,4), 77.0, 9"],
    ["for i in (1, 2.5, y):\n    x += i\nreturn x, i", "None, 1.0, 9"],
    ["for i in [3, 1, 2]:\n    if i == y: continue\n    x = 10 * x + i\nelse:\n    x += 0.5\nreturn x", "None, 1.0, 1"],
    ["for i in (3, 1, 2):\n    if i == y: break\n    x = 10 * x + i\nelse:\n    x += 0.5\nreturn x", "None, 1.0, 1"],
    ["for i in (3, 1, 2):\n    if i == y: break\n    x = 10 * x + i\nelse:\n    x += 0.5\nreturn x", "None, 1.0, 7"],
    ["for i in (3, 1):\n    return i\nreturn x", "None, 1.0, 7"],
    ["moves = ((0, 1), (1, 0), (-1, 2))\nfor k in range(4):\n    for p, q in moves:\n        if p == k: continue\n        x += p * k + q\nreturn x", "None, 1, 7"],
    ["for v in a:\n    y += v\nreturn y", "(1, 2.5, np.float64(2)), 1, 7", "any"],
    ["for v in ():\n    y += v\nreturn y", "None, 1, 7"],
    ["assert x > 0, 'no'\nassert a.ndim == 1\nreturn x", "np.arange(1., 7.)*1.5, 1, 7"],
    ["a[0] = 9.\nassert x > 5, 'no'\nreturn x", "np.arange(1., 7.)*1.5, 1, 7", "undo"],
    ["return a.max(), a.min(), np.max(a), np.amin(a), a.argmax(), np.argmin(a), bool(a.any()), bool(np.all(a)), a.prod(), a.std(), np.var(a)", "np.arange(1., 7.)*1.5, 1, 7"],
    ["return a.max(), a.min(), a.argmax(), a.argmin(), bool(a.any()), bool(a.all()), a.prod(), a.std(), a.var()", "(np.arange(12.)-5).reshape(3,4)[:, ::-1], 1, 7"],
    ["return a.max(), a.min(), a.argmax(), a.argmin(), bool(a.any()), bool(a.all()), a.prod(), a.std(), a.var()", "np.array([3, -7, 5, 5, -7]), 1, 7"],
    ["return bool(a.any()), bool(a.all())", "np.array([False, True]), 1, 7"],
    ["return bool(a.any()), bool(a.all()), a.prod()", "np.zeros(0), 1, 7"],
    ["return bool(a.any()), bool(a.all())", "np.array([np.nan, 0.]), 1, 7"],
    ["return a.max(), a.min()", "np.array([-0., 0., -1.]), 1, 7"],
    ["return a.max(), a.min()", "np.array([-0., 0., 1.]), 1, 7"],
    ["return a.max()", "np.array([1., np.nan]), 1, 7", "undo"],
    ["return a.max()", "np.zeros(0), 1, 7", "undo"],
    ["return a.std()", "np.array([1e200, -1e200]), 1, 7"],
    ["return a.max(axis=0)", "(np.arange(12.)-5).reshape(3,4), 1, 7"],
    ["s = 0.0\nfor i in range(3):\n    s += a[i:i + 2].sum() + a[i:].max() * (a + 1).mean()\nreturn s", "np.arange(1., 7.)*1.5, 1, 7"],
    ["b = np.zeros_like(a)\nc = np.ones_like(a)\nd = np.empty_like(a)\nd[0, 0] = c[1, 1] = x\nd[1:] \nreturn b, c, d.shape", "(np.arange(12.)-5).reshape(3,4).T, 5.0, 7"],
    ["b = np.zeros_like(a)\nb[1] = x\nreturn b", "np.arange(4), 5, 7"],
    ["return np.arange(y), np.arange(1, y), np.arange(y, 0, -2), np.arange(0, 1, 0.25), np.linspace(0, 1, y), np.linspace(x, 2), np.eye(3), np.identity(2)", "None, 0.5, 7"],
    ["b = np.arange(y)\nb[0] = 5\nreturn b", "None, 0.5, 7"],
    ["return np.full(3, 2.5), np.full((2, y), 1), np.full(2, True), np.full(2, 7, dtype=np.float64)", "None, 0.5, 4"],
    ["return np.array([1, 2, y]), np.array([1, x]), np.array([True, False]), np.array([1, 2], dtype=float), np.array((x, x))", "None, 0.5, 4"],
    ["return np.array([1, y])", "None, 0.5, 2**60", "undo"],
    ["return np.float64(x), np.int64(x), np.int64(-x), np.float64(y), np.int64(y), float(np.int64(y)), int(np.float64(x))", "None, 2.5, 17"],
    ["z = x if y else 7\nreturn int(z), float(z), bool(z), np.float64(z), np.int64(z)", "None, 2.5, 17"],
    ["z = x if y else 7\nreturn int(z), float(z), bool(z)", "None, 2.5, 0"],
    ["z = 0.5\nfor i in range(y):\n    z = x\nreturn int(z), float(z)", "None, 2**60, 1"],
    ["return np.int64(x)", "None, 2**60, 1", "undo"],
    ["return np.int64(x)", "None, 1e300, 1", "undo"],
    ["for i in range(y):\n    z = i * x\nreturn z, i", "None, 2.5, 4"],
    ["for i in range(y):\n    z = i * x\nreturn z, i", "None, 2.5, 0", "undo"],
    ["for i in range(y):\n    if i == 2:\n        w = i\n    elif i > 2:\n        x += w\nreturn x", "None, 2.5, 5"],
    ["for i in range(y):\n    if i == 2:\n        w = i\n    elif i > 1 or i < 1:\n        x += w\nreturn x", "None, 2.5, 5", "undo"],
    ["if y: r = a[0]\nfor i in range(3):\n    if y: r = a[i]\nif y: x += r[1]\nreturn x", "np.arange(12.).reshape(3,4), 2.5, 1"],
    ["if y: r = a[0]\nif y: x += r[1]\nreturn x", "np.arange(12.).reshape(3,4), 2.5, 0"],
    ["for i in range(y):\n    for j in range(i):\n        t = i * j\n    x += j\nreturn x, t", "None, 2, 5", "undo"],
    ["return round(x), round(-x), round(x, 1), round(y), round(y, -1)", "None, 2.5, 17"],
    ["return divmod(x, y), divmod(-x, 2.5), pow(x, 2), pow(2, y % 2 + 0.5)", "None, 17, 5"],
    ["s = 0\nfor i in range(a[0], a[3]):\n    s += i\nfor i in range(a[1]):\n    s += i\nreturn s, np.zeros(a[2]), np.zeros((a[1], 2))", "np.array([1, 3, 2, 9]), 17, 5"],
    ["return a[y:a[1]], a[a[0]:]", "np.array([1, 3, 2, 9]), 17, 0"],
    ["return np.random.normal(), np.random.normal(x), np.random.normal(x, 2.0), np.random.standard_normal(), np.random.uniform(), np.random.uniform(x, 3), np.random.exponential(x), np.random.randn(), np.random.standard_exponential()", "None, 0.5, 4"],
    ["return np.random.normal(size=y), np.random.normal(x, 2, size=3), np.random.uniform(0, 1, size=2), np.random.exponential(size=2), np.random.uniform(np.float64(1), 2)", "None, 0.5, 4"],
    ["np.random.seed(y)\nx += np.random.random()\nreturn x, np.random.randint(100)", "None, 0.5, 4"],
    ["np.random.random()\nnp.random.seed(y)\nx += np.random.random()\nreturn x + a[9]", "np.ones(2), 0.5, 4", "undo"],
    ["np.random.seed(y)\nreturn np.random.random(3)", "None, 0.5, -4", "undo"],
    ["return np.random.normal(0, -1)", "None, 0.5, 4", "undo"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, -9/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, -8/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, -7/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, -6/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, -5/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, -4/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, -3/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, -2/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, -1/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, 0/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, 1/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, 2/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, 3/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, 4/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, 5/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, 6/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, 7/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, 8/2, 0"],
    ["return round(x), round(x / 2), round(x * 1e15)", "None, 9/2, 0"],
  );
  const bits = ["0", "1", "-1", "5", "-6", "2**31-1", "2**31", "-2**31", "-2**31-1", "2**32", "2**40+12345", "-2**45-777", "2**53-1", "-2**53+1", "2**53", "2**70+3", "-2**70-1"];
  for (const x of bits) for (const y of bits) rows.push(["return x & y, x | y, x ^ y", `None, ${x}, ${y}`]);
  for (const x of bits) rows.push([`return x >> 0, x >> 3, x >> 40, x >> y, x << 5${x === "2**53-1" ? "" : ", ~x"}`, `None, ${x}, 80`]);
  for (const x of bits) for (const y of ["3", "-7", "2**52+1", "2**70+9"]) rows.push(
    ["return (x * y + 12345) & 0xffffffff, (x * y - x) & 0x7fff, (-x * x) % 2**32, (x ^ (x << 13) ^ y) & 0xffffffff, x & 0, x % 1, 255 & y", `None, ${x}, ${y}`],
    ["return ((x + y) * (x - y) | (x << 40)) % 1024, (x * x) & 2**33, x & 2**32 - 1, (x << 3) % 2**31, -x % 8", `None, ${x}, ${y}`],
    // an overflow between the parts goes on with integers: nothing it needs may be missing
    ["return (x * y + (x * x * y // 7)) & 0xffff, (x * 5 + float(x) * 0) , ((x * 3) & 255) + x * y", `None, ${x}, ${y}`]);
  // Compiled code calls the module's own kernels: the same bits for every ordinary argument, and its errors.
  const points = ["0.0", "-0.0", "5e-324", "1e-300", "0.1", "-0.3", "0.5", "1.0", "-1.0", "1.5", "-2.5", "3.0", "-3.0", "20.25", "171.7", "710.0", "-746.0", "1e22", "1e300", "-1e300",
    "float('inf')", "-float('inf')", "float('nan')", "2", "-1", "0", "True", "2**53+1"];
  for (const f of ["exp", "expm1", "exp2", "log", "log2", "log10", "log1p", "sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh",
    "asinh", "acosh", "atanh", "erf", "erfc", "gamma", "lgamma", "cbrt", "degrees", "radians", "sqrt", "fabs", "floor", "ceil", "trunc", "isnan", "isinf", "isfinite", "ulp"])
    for (const x of points) rows.push([`return math.${f}(x)`, `None, ${x}, 0`, "any"]);
  for (const f of ["atan2", "hypot", "pow", "fmod", "copysign", "log", "remainder", "nextafter"])
    for (const x of points) for (const y of ["0.0", "-0.0", "1", "2.5", "-3.0", "0.1", "1e300", "float('inf')", "float('nan')"])
      rows.push([`return math.${f}(x, y)`, `None, ${x}, ${y}`, "any"]);
  for (const f of ["sqrt", "abs", "exp", "log", "sin", "cos", "tan", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "log2", "log10", "log1p", "expm1",
    "exp2", "cbrt", "floor", "ceil", "isnan", "isinf", "isfinite"])
    for (const x of [...points, ...["0.0", "-0.7", "3.75", "-746.0", "1e-310"].map(p => `np.float64(${p})`), "np.int64(7)", ...(f.startsWith("is") ? [] : ["np.True_"])])
      rows.push([`return np.${f}(x)`, `None, ${x}, 0`, "any"]);
  rows.push(
    ["return math.gcd(x, y), math.gcd(-x, y), math.isqrt(x), math.factorial(y)", "None, 84, 18"],
    ["return math.gcd(x, y)", "None, 2**70, 2**40*3"],
    ["return math.factorial(x), math.comb(x, 12) + 1, math.lcm(x, y)", "None, 60, 7"],
    ["return math.frexp(x)", "None, 1.5, 0", "refuse"],
    ["s = 0.0\nfor i in range(3):\n    s += np.float64(i + 1) if i > x else 1.5\nreturn np.sqrt(s), math.exp(s), np.sin(s)", "None, 0, 0"],
    ["s = 0.0\nfor v in a:\n    s += v\nreturn np.sqrt(s), math.exp(s), np.sin(s), math.isfinite(s)", "np.array([.5, .25]), 0, 0"],
    ["s = 0.0\nfor v in a:\n    s += v\nreturn np.sqrt(s)", "np.zeros(0), 0, 0"],
    ["return np.sum(x), np.mean(x)", "None, np.arange(1000.)[::3]**0.5, 0"],
    ["return np.mean(x)", "None, np.arange(1000)[::3], 0"],
    ["return np.mean(x)", "None, (np.arange(1000) % 3 == 0)[::7], 0"],
    ["return np.sum(x), np.mean(x)", "None, (np.arange(3000.).reshape(300, 10)**0.5)[:, 3], 0"],
  );
  // Every failing operation follows a visible store and a draw. Compare
  // exceptions too, including the argument state at the point of failure.
  const prefix = "a[0] += 1.0\nr = np.random.random()\n";
  const risks = [
    ["return x + y", "np.arange(2.), np.arange(3.)"],
    ["return x[np.random.randint(2, 2, 3)]", "np.arange(2.), 0"],
    ["return x[np.random.randint(0, 2, -1)]", "np.arange(2.), 0"],
    ["return np.median(x[np.random.randint(0,1,3)])", "np.array([np.nan]), 0"],
    ["return float(x)", "2**1100, 0"],
    ["return x == y", "2**53+1, np.float64(2**53)"],
    ["return x == y", "10**400, float('inf')"],
    ["return x.sum()", "np.frombuffer(bytearray([2,4]),dtype=bool), 0"],
    ["return x + y", "np.int64(2**52), 2**52"],
    ["return np.abs(x)", "True, 0"],
    ["return a[x]", "9, 0"], ["raise ValueError('bad')", "0, 0"],
    ["for i in range(0, 5, y):\n    pass\nreturn x", "1, 0"],
    ["return np.zeros(x)", "-1, 3"], ["return np.random.randint(x, y)", "4, 2"],
    ["return np.median(x)", "np.array([]), 0"], ["return np.median(x)", "np.array([np.nan]), 0"],
    ["return np.median(x)", "np.array([0.]), 0"], ["return np.median(x)", "np.array([0.,1.]), 0"],
    ["return np.mean(x)", "np.array([]), 0"], ["return np.mean(x)", "np.arange(0), 0"],
    ["return np.sum(x)", "np.arange(5.)[::-2], 0"], ["return np.sum(x)", "np.arange(5)[::2], 0"],
    ["return np.sum(x)", "np.array([2**52, 2**52]), 0"], ["return x[0]", "np.array([2**53]), 0"],
    ["return math.sqrt(x)", "-1., 0"], ["return int(x)", "float('inf'), 0"],
    ["return int(x)", "1e40, 0"],
    ["return x << y", "1, -1"], ["return x >> y", "1, -1"],
    ["return x ** y", "float('inf'), 2."], ["return x ** y", "0., -1."],
    ["return x ** y", "-1., 0.5"], ["return x ** y", "1e200, 2."],
    ["return x ** y", "np.float64(-1.), 0.5"], ["return x ** y", "np.float64(0.), -1."],
    ["return x * y", "np.float64(1e300), 1e300"], ["return np.log(x)", "-1., 0"],
  ];
  for (const op of ["/", "//", "%"]) for (const x of ["5", "2**54", "5.", "np.float64(5.)"])
    risks.push([`return x ${op} y`, `${x}, 0`]);
  for (const [body, xy] of risks) rows.push([prefix + body, "np.ones(2), " + xy, "undo"]);
  for (const k of ["False", "True", "1.0", "np.bool_(True)", "np.int64(1)"]) rows.push(["b = a.copy()\nb[x] = 7\nreturn b", `np.arange(3.), ${k}, 0`, "any"]);
  for (const v of ["[1e308, 1e308]", "[np.inf, -np.inf]", "[0., -1.]", "[1000., 1.]"]) for (const f of ["np.sum(a, axis=0)", "np.mean(a, axis=0)", "np.log(a)", "np.exp(a)", "np.std(a)", "np.prod(a)", "np.linalg.norm(a)", "a @ a", "np.arcsin(a)"])
    rows.push([`return ${f} + 1`, `np.array(${v}), 0, 0`, "any"]);
  rows.push(["return a.sum(1, axis=0)", "np.ones((3, 2)), 0, 0", "refuse"], ["return np.maximum(a, 0, dtype=np.float32)", "np.ones(3), 0, 0", "refuse"]);
  // operands in every order in memory: the result's order is NumPy's, and with it the last digit of a sum of it
  const layouts = ["m", "m.T", "m.T[::-1]", "m[::2]", "m.T[:, ::2]", "m[:1]", "m.T[:1]", "m[:, :1]", "m.T[:, :1]", "m[0]", "m[:0]", "q", "q.T"];
  const other = (s: string) => s.replace("m", "(m * 0.7)").replace("q", "(q + 0.3)");
  const wide = layouts.filter(s => s !== "m[0]");
  for (const u of wide) {
    const at = (args: string) => args.replace(/\bm\b/g, "(np.arange(1., 36.).reshape(5, 7) / 7)").replace(/\bq\b/g, "(np.arange(1., 26.).reshape(5, 5) / 9)");
    rows.push(["b = a * 1.1\nreturn b", at(`${u}, 0, 0`), "any"], ["b = a * 1.1\nreturn np.sum(b), np.mean(b), np.sum(a)", at(`${u}, 0, 0`), "any"],
      ["return np.sqrt(a), a > 0.5, np.sqrt(a) + a", at(`${u}, 0, 0`), "any"]);
    for (const v of layouts) rows.push(["b = a + x\nreturn b, b < x", at(`${u}, ${other(v)}, 0`), "any"],
      ["b = (a + x) * y\nreturn b, np.sum(b)", at(`${u}, ${other(v)}, ${u}`), "any"], ["b = (a + x) * y\nreturn b", at(`${other(v)}, ${u}, ${v}`), "any"]);
  }
  return rows;
}

// Every function the compiler knows by name: math's (all of them), NumPy's and the builtins.
function functions(): string[] {
  const math = C.R.importModule("math");
  C.R.importModule("numpy");
  return [...Object.keys(math).filter(k => typeof math[k] === "function").map(k => "math." + k),
    ...Object.entries(NUMPY).flatMap(([prefix, names]) => names.map(k => `${prefix}.${k}`)),
    "abs", "len", "min", "max", "int", "float", "bool", "round", "divmod", "pow"];
}
// Each with no to four arguments: every legal number, and one too many. A kernel written for two ignores a third.
function counts(): Row[] {
  const rows: Row[] = [];
  for (const f of functions()) {
    for (const args of ["None, 3.0, 4.0", "None, 12, 5", "None, np.float64(0.5), np.int64(2)"])
      // (np.random.seed() takes its seed from the system: another one each time)
      for (let n = f === "np.random.seed" ? 1 : 0; n <= 4; n++) rows.push([`return ${f}(${["x", "y", "12.0", "2"].slice(0, n).join(", ")})`, args, "any"]);
    if (!f.startsWith("math.")) for (const rest of ["", ", x", ", x, y", ", x, y, 2"]) rows.push([`return ${f}(a${rest})`, "np.arange(1., 7.)*1.5, 0, 2", "any"]);
  }
  return rows;
}
function generate(n: number): Row[] {
  const names = functions().filter(f => f !== "np.random.seed");
  let seed = 0x1a51;
  const pick = <T>(xs: T[]) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return xs[Math.floor(seed * xs.length / 2 ** 32)];
  };
  return Array.from({ length: n }, (_, k) => {
    // Cycle through the boundary cases even in the short tier. Randomize
    // values, branch, operator and shape independently of the loop programs.
    const family = k % 24;
    const wide = pick(["2**53+1", "-2**53-1", "2**54+1"]);
    if (family < 4) {
      const op = ["/", "//", "%", "**"][family];
      return [`return (x if a else 1.0) ${op} ${op === "**" ? "2" : "y"}`,
        `${pick(["True", "False"])}, ${wide}, ${pick([3, -3, 7])}`, op === "/" ? "compile" : "refuse"];
    }
    if (family === 4) return [
      "for i in range(2):\n    z = x**y\n    if i: return z\n    y = 0.5\nreturn 0",
      `None, ${pick([-1, -4, 4, 9])}, ${pick([1, 2, 3])}`, "refuse"];
    if (family === 5) {
      const op = pick(["==", "!=", "<", "<=", ">", ">="]);
      return [`return x ${op} y, y ${op} x`, `None, ${wide}, np.float64(${wide})`, "undo"];
    }
    if (family < 10) {
      const rank = family - 6;
      const offset = pick([1, 2, 7, 11]);
      const shape = ["", "8", "2,4", "2,2,2"][rank];
      const a = rank ? `np.arange(${offset}.,${offset+8}.).reshape(${shape})${pick(["", "[::-1]"])}` : `np.array(${offset}.)`;
      return ["return np.median(a[0])", `(${a},), 0, 0`, rank === 1 || rank === 2 ? "compile" : "refuse"];
    }
    if (family === 11 || family === 12) {
      // Any function with any number of arguments, in a loop.
      const args = Array.from({ length: pick([0, 1, 1, 1, 2, 2, 2, 3, 3, 4]) }, () => pick(["x", "y", "i", "x+i", "2.5", "3", "0.25*i", "a[i]"]));
      return [`s = None\nfor i in range(3):\n    s = ${pick(names)}(${args.join(", ")})\nreturn s, i`,
        `np.arange(1., 5.)/4, ${pick(["2.5", "3", "0.75", "np.float64(1.5)", "True"])}, ${pick(["2", "-1.5", "np.int64(4)", "0.5"])}`, "any"];
    }
    if (family === 10) return ["return a, a", `(${wide}, (${pick([1,2,3])},)), 0, 0`];
    const start = pick(["1", "-7", "2**52", "-2**53 + 1", "2**53", "10**30"]);
    const size = pick([1, 2, 5, 7, 12]);
    const operand = () => pick(["i", "x", "y", "i+3", "7", "-2", "17"]);
    let term = operand();
    for (let j = 0, depth = pick([1, 2, 3, 4]); j < depth; j++) {
      const op = pick(["+", "-", "*", "//", "%"]);
      term = `(${term}) ${op} (${op === "//" || op === "%" ? pick(["3", "-11", "y"]) : operand()})`;
    }
    const idx = pick(["i", "-i-1", "(i+1)%len(a)"]);
    const step = pick(["+=", "-=", "*="]);
    const body = [
      "s = 0.0", `for i in range(${pick(["len(a)", "1, len(a)", "len(a)-1, -1, -1"])}):`,
      `    if (i + ${k}) % ${pick([2, 3, 5])} == 0:`, `        x ${step} ${term}`,
      "    else:", `        x = x * ${pick([2, -3, 5])} - i`,
      `    a[${idx}] += float(x % 103) * ${pick(["0.5", "-0.25", "1.125"])}`,
      `    s += a[${idx}] ${pick(["+", "-", "*"])} ${pick(["i", "0.1", "y"])}`,
      "return x, s, x // y, x % y, a[::2]",
    ].join("\n");
    return [body, `np.arange(${size}.), ${start}, ${pick([-13, 3, -2, 5])}`];
  });
}

/**
 * Functions that call compiled helpers which return tuples: of 1, 2 or 3 members, the same number several times among
 * them, from a branch or a loop, through a second helper; unpacked, swapped, kept from one round to the next.
 */
function helperPrograms(n: number, first = 0): string {
  let seed = 0x7e1 + first;
  const pick = <T>(xs: T[]) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return xs[Math.floor(seed * xs.length / 2 ** 32)];
  };
  const list = (k: number, from: string[]) => Array.from({ length: k }, () => pick(from));
  const tuple = (xs: string[]) => `(${xs.join(", ")}${xs.length === 1 ? "," : ""})`;
  const names = (k: number, p: string) => Array.from({ length: k }, (_, j) => p + j);
  const expr = (of: string[]) => pick([
    () => `${pick(of)} * ${pick(["2.0", "0.5", "1.25"])}`, () => `${pick(of)} + ${pick(of)}`, () => `${pick(of)} - ${pick(["1", "0.25", "2.0"])}`,
    () => `+${pick(of)}`, () => pick(of), () => `float(${pick(of)})`, () => `math.sqrt(abs(${pick(of)}))`, () => `a[${pick(["0", "-1", "1"])}]`, () => `+a[${pick(["0", "-1"])}]`,
  ])();
  const out: string[] = [];
  for (let k = first; k < first + n; k++) {
    const m = pick([1, 2, 2, 2, 3, 3]), lines: string[] = [];
    // The first helper: one value, returned m times or beside others.
    const values = pick([["v"], ["v"], ["v", "u"], ["v", "w"], ["v", "+v", "float(v)"], ["u"]]);
    lines.push("@njit", `def p${k}(a, u, w):`, `    v = ${expr(["u", "w"])}`);
    const shape = pick(["plain", "branch", "loop", "loop"]);
    if (shape === "branch") lines.push(`    if u > ${pick(["1", "2.5", "w"])}:`, `        return ${tuple(list(m, values))}`);
    if (shape === "loop") lines.push(`    for j in range(${pick(["2", "3", "len(a)"])}):`, `        ${pick(["v = v + j", "v, u = u, v", "v = +v", "u = v", "v = a[j % len(a)]"])}`);
    lines.push(`    return ${tuple(list(m, values))}`);
    // The second helper hands on what the first returned.
    const q = names(m, "q"), deep = pick([true, false]), called = deep ? "g" + k : "p" + k;
    if (deep) {
      lines.push("@njit", `def g${k}(a, u, w):`, `    ${q.join(", ")}, = p${k}(a, u, w)`);
      if (pick([true, false])) lines.push(`    for j in range(${pick(["1", "2"])}):`, `        ${q.join(", ")}, = ${pick([[...q].reverse().join(", ") + ",", `p${k}(a, ${q[0]}, w)`])}`);
      if (pick([true, false])) lines.push(`    if u < w: return ${tuple(list(m, q))}`);
      lines.push(`    return ${pick([tuple(q), tuple(list(m, q)), `p${k}(a, u, ${q[0]})`])}`);
    }
    // The function: what came back, in a loop.
    const b = names(m, "b");
    lines.push("@njit", `def f${k}(a, x, y):`, `    s = ${pick(["0.0", "0.0", "x"])}`, "    lo = hi = x", `    ${b.join(" = ")} = x`,
      `    for i in range(${pick(["y", "len(a)", "3", "5"])}):`, `        ${b.join(", ")}, = ${called}(a, ${pick(["x", "s", "0.5*i", "0.5*i", "lo", "i"])}, ${pick(["x", "hi", "2.0", "2.0", "i"])})`,
      `        ${pick(["lo, hi = b0, b0", "lo, hi = hi, b0", `if i % 2: lo, hi = b0, ${b[m - 1]}`, "v = +a[i % len(a)]; lo, hi = v, v", `v = b0; lo, hi = v, v`, `lo = ${b[m - 1]}`])}`,
      `        s ${pick(["+=", "-="])} ${b.join(" + ")}`);
    if (pick([true, false, false])) lines.push(`        if s > ${pick(["20", "3"])}: ${pick(["break", "return lo, hi, s"])}`);
    lines.push(`    return ${pick(["s", "lo, hi, s", "lo, hi, s", `${b.join(", ")}, s`, "(lo, hi), (hi, s), s", `${called}(a, lo, hi), s, lo`, "s, s, lo"])}`);
    out.push(lines.join("\n"), `cases.append((f${k}, (${pick(["np.arange(4.)", "np.arange(4.)", "np.arange(1, 5)", "np.array([0.5, -0.0, 1.5])"])}, ${pick(["1.0", "1.0", "2.5", "2.5", "3", "-0.0", "np.float64(1.5)", "float('nan')"])}, ${pick(["0", "1", "4", "5"])})))`);
  }
  return out.join("\n") + "\n";
}

/**
 * What ordinary programs seldom have: arrays at odd addresses, reversed, with steps or in column order, NaNs whose bits
 * tell them apart, sums that cancel or overflow, NumPy's bools and numbers as arguments, steps of ranges past 2**53, all
 * modes of np.errstate, and an error at the end that undoes everything.
 */
function hostile(n: number, seed: number): Row[] {
  const pick = <T>(xs: T[]) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return xs[Math.floor(seed * xs.length / 2 ** 32)];
  };
  const kinds = ["f8", "f8", "f8", "f4", "f4", "i8", "i4", "?"];
  let extreme = false;
  const array = (kind: string, size: number): string => {
    const v = extreme && kind[0] === "f" ? kind === "f8" ? pick([`np.full(${size}, 1e308)`, `np.resize([1e308, -1e308, 1., np.inf], ${size})`, `np.full(${size}, 1e-200)`]) : `np.full(${size}, 3e38, dtype=np.float32)` : kind === "f8" ? pick([`bits(${size}, [0x7ff8000000000001, 0xfff8000000000042, 0xfff8000000000000, 0x3ff0000000000000], "f8")`, `np.arange(${size}.) - 2`,
        `np.resize([2.**54, 1., -2.**54, 0.1], ${size})`, `np.full(${size}, 1e308)`, `np.full(${size}, -0.0)`, `np.resize([1., np.inf, 2.], ${size})`, `np.resize([0.1, 0.7, -0.3], ${size})`]) :
      kind === "f4" ? pick([`bits(${size}, [0x7f800001, 0x7fc00042, 0xffc00000, 0x3f800000], "f4")`, `np.arange(${size}, dtype=np.float32) - 2`, `np.full(${size}, 3e38, dtype=np.float32)`,
        `np.resize(np.array([0.1, 0.7, -0.3], dtype=np.float32), ${size})`]) :
      kind === "?" ? `np.arange(${size}) % 3 == ${pick([0, 1])}` : `np.resize(np.array([3, -4, 0, ${pick(["7", "2**31-1", "-2**31"])}], dtype=np.${kind === "i4" ? "int32" : "int64"}), ${size})`;
    const w = kind === "?" ? 1 : +kind[1];
    // (an array that is not aligned is the interpreter's: one of them now and then)
    return pick([v, v, `moved(${v}, ${pick([1, 3])})`, `moved(${v}, ${w})`, `(${v})[1:]`, `(${v})[::-1]`, `np.repeat(${v}, 2)[::2]`,
      ...size % 4 ? [] : [`(${v}).reshape(-1, 4)`, `(${v}).reshape(4, -1).T`, `np.asfortranarray((${v}).reshape(-1, 4))`, `moved(${v}, 1).reshape(-1, 4)`]]);
  };
  const number = () => pick(["np.True_", "np.False_", "True", "np.float64(1.5)", "np.float64('nan')", "np.int64(3)", "np.int64(0)", "np.float32(0.5)", "np.int32(-2)", "2", "0", "0.5", "-0.0", "float('nan')", "2**53 + 1", "(1, 2.5)", "None"]);
  const step = () => pick([1n, -1n, 3n, 2n ** 52n, -(2n ** 52n), 2n ** 53n - 1n, 2n ** 53n + 1n, -(2n ** 53n) - 1n, 2n ** 63n, 7n * 2n ** 60n]);
  const end = () => pick(["0", "1", "5", "-3", "len(a)", "2**53", "-2**54", "2**64"]);
  const range = () => `range(${end()}, ${end()}, ${step()})`;
  // (no arrays or numbers without a bound)
  const names = functions().filter(f => !/^np\.(random|zeros$|ones$|empty$|full$|eye|identity|arange|linspace)|factorial|perm|pow$/.test(f));
  const reduce = () => `v = a.${pick(["sum", "mean", "std", "var", "prod"])}()`;
  /** A store into a part of an array from a part of it that overlaps. */
  const overlap = (truth = false): string => {
    const by = pick([1, 1, 2, 3]), [to, from] = pick([[`b[${by}:]`, `b[:-${by}]`], [`b[:-${by}]`, `b[${by}:]`], [`b[${by}:]`, `b[:-${by}]`], ["b[2:19]", "b[1:18]"], ["b[:]", "b[::-1]"]]);
    return pick(truth ? [() => `${to} = ${from}`, () => `${to} = ${from}`, () => `${to} = ${from}[::-1]`, () => `${to} = np.where(${to}, ${from}, ${to})`] :
      [() => `${to} = ${from}`, () => `${to} = ${from}`, () => `${to} ${pick(["+=", "-=", "*="])} ${from}`, () => `${to} = ${from} ${pick(["+", "*", ">"])} ${pick(["x", "2", to])}`,
      () => `${to} = np.where(${pick([to, from])} > 0, ${from}, ${to})`, () => `${to} = ${from}[::-1]`])();
  };
  const line = () => pick([
    reduce, reduce, () => `v = a.${pick(["sum", "mean", "max", "min", "std", "var", "prod", "any", "all", "argmax", "copy", "ravel"])}()`,
    () => `v = np.${pick(["sum", "mean", "median", "std", "var", "max", "sort", "copy", "abs", "sqrt", "isnan"])}(${pick(["a", "b"])})`,
    () => `v = ${pick(names)}(${pick(["x", "a[i]", "b[i]", "i"])})`,
    () => `v = ${pick(names)}(${pick(["x", "a[i]", "b[i]"])}, ${pick(["x", "2", "a[i]", "0.5"])})`,
    () => `v = math.${pick(["gcd", "lcm", "ldexp", "isqrt", "hypot"])}(${pick(["x", "a[i]", "a[i], 2", "x, 2", "5, a[i]"])})`,
    () => `b[${pick(["i", "-1", "x"])}] = ${pick(["a[i]", "a[-1]", "x", "v", "b[0]", "i"])}`,
    () => `b[${pick([":", "1:", "::2", "::-1", ":2"])}] = ${pick(["a", "a[:]", "a[1:]", "a[::2]", "a[:2]", "b[::-1]", "b", "x", "a[0]"])}`,
    () => overlap(),
    () => `v = np.where(${pick(["a > 0", "a == a", "a != a", "b > 1"])}, ${pick(["a", "b", "x"])}, ${pick(["a", "b", "0.5", "1"])})`,
    () => `v = a[${pick(["a > 0", "a != a", "a == a", "::2", "::-1", "1:", "np.arange(3)", "np.arange(-1, -4, -1)"])}]`,
    () => `b[${pick(["b > 0", "b != b", "a > 0"])}] = ${pick(["x", "2", "0.5", "b[0]"])}`,
    () => `v = ${pick(["a", "b"])} ${pick(["+", "-", "*", "/", ">", "=="])} ${pick(["a", "b", "x", "2", "0.5"])}`,
    () => `${pick(["a", "b"])} ${pick(["+=", "-=", "*=", "/="])} ${pick(["a", "b", "x", "2", "0.5"])}`,
    () => `v = ${pick(["a", "b"])}.astype(${pick(["np.float64", "np.float32", "np.int64", "np.int32", "float", "bool"])})`,
    () => `v = ${pick(["x", "a[i]", "b[0]"])} ${pick(["+", "*", "//", "%", "**", "<", "=="])} ${pick(["x", "2", "a[0]", "0.5"])}`,
    () => `for k, u in ${pick(["enumerate", "enumerate"])}(${range()}):\n        s += k\n        if k > 3: break`,
    // (counted in a variable of their own: s can be NaN)
    () => `c = 0\n    for k, u in zip(${range()}, reversed(${range()})):\n        s += 1\n        c += 1\n        v = (k, u)\n        if c > 9: break`,
    () => `c = 0\n    for u in ${range()}:\n        s += 1\n        c += 1\n        v = u\n        if c > 9: break`,
    () => `for k, u in enumerate(${pick(["a", "b", "zip(a, b)", "reversed(a)"])}):\n        v = u\n        if k > 0: break`,
    () => `for u in ${pick(["a", "a.flat", "b"])}:\n        v = u\n        break`,
    () => "s += a[i]", () => "s += a.sum()", () => "v = x", () => "v = a[i]", () => "v = (x, a[i])", () => "x = v",
  ])();
  return Array.from({ length: n }, (_, k) => {
    if (k % 8 === 0) {
      const kind = pick(["f8", "f4", "i8", "i4", "?", "?"]), size = pick([18, 20, 40]), truth = kind === "?";
      const v = pick([array(kind, size), truth ? `np.arange(${size}) % 5 < 2` : `(np.arange(${size}) % 7).astype("${kind}")`]), lines = Array.from({ length: pick([1, 1, 2]) }, () => pick(["", "", `if ${pick(["i == 0", "b[1]", "len(a) > 5"])}: `]) + overlap(truth));
      return [["b = a", `for i in range(${pick([1, 2])}):`, ...lines.map(l => "    " + l), ...pick([true, false, false]) ? ["a[len(a)]"] : [], "return a"].join("\n"), `${v}, ${pick(["1.5", "2", "np.float64(-0.5)"])}, 0`, "nans"];
    }
    const size = pick([4, 4, 8, 20, 21, 5]), large = pick([0, 0, 0, 0, 0, 8196]), kind = pick(kinds);
    extreme = pick([true, false, false]);
    const lines = Array.from({ length: pick([1, 1, 2, 2, 3]) }, line);
    // (each result in a variable of its own, as one of two types is refused)
    let v = "x";
    lines.forEach((l, k) => {
      const uses = l.replace(/= v$/, "= " + v), makes = /\bv = /.test(uses);
      lines[k] = uses.replace(/\bv = /g, `v${k} = `);
      if (makes) v = "v" + k;
    });
    const body = ["b, x = x, y", pick(["s = 0", "s = 0.0"]), `for i in range(${pick([1, 1, 2, 3])}):`, ...lines.map(l => "    " + l),
      ...pick([true, extreme, false]) ? ["a[len(a)]"] : [], `return ${pick([v, v + ", s", "b, " + v, `${v}, ${v}, x`, "x", "a, b, s"])}`].join("\n");
    const same = pick([true, true, false]);
    // (arithmetic on NaNs: which of their bits stay depends on the order of the operands in the processor's instruction)
    const copies = lines.every(l => COPIES.test(l));
    return [body, `${array(kind, large || size)}, ${array(same ? kind : pick(kinds), large || size)}, ${number()}`, copies ? "bits" : "nans",
      pick(["", "", "", ...extreme ? ["over='print', divide='print'", "over='print'"] : [], "all='raise', under='ignore'", "over='print', divide='print'", "over='raise'", "all='ignore'", "divide='print', under='print'"])];
  });
}
const COPIES = /^(v = a\.copy\(\)|v = np\.copy|v = np\.where|v = a\[|b\[[^\]]*\] = (a|b|x|v|i|2)|for |v = x|x = v|v = \(x)/;
/** What reviewers found: each once wrong in compiled code. */
const FOUND: Row[] = [
  // (shifted in place, more than 16 elements)
  ...["bool", "float", "np.int64"].flatMap((t): Row[] => [
    ["for i in range(1): a[1:] = a[:-1]\nreturn a", `np.arange(20).astype(${t}) == 0, 0, 0`, "bits"],
    ["for i in range(1): a[1:] = a[:-1]\nreturn a", `(np.arange(20) < 3).astype(${t}), 0, 0`, "bits"],
    ["a[2:] = a[:-2]\nreturn a.sum()", `(np.arange(30) < 1).astype(${t}), 0, 0`, "bits"],
    ["for i in range(1): a[3:20] = x[1:18]\nreturn a", `*(lambda v: (v, v))((np.arange(24) % 5 < 2).astype(${t})), 0`, "bits"],
    ["for i in range(2): a[i][1:] = a[i][:-1]\nreturn a", `(np.arange(60) % 7 < 1).astype(${t}).reshape(2, 30), 0, 0`, "bits"],
  ]),
  ["for i in range(1): v = math.gcd(a[i], 5)\nreturn v", "np.ones(1001, dtype=bool), 0, 0", "any"],
  ...["a.sum()", "a.mean()", "np.sum(a)"].map((e): Row => [`for i in range(1): v = ${e}\nreturn v`, "moved([2.**54] + [0.]*4095 + [-2.**54] + [0.]*4095 + [1.], 1), 0, 0", "any"]),
  ...["enumerate(range(0, 1, 9007199254740993))", "zip(range(5, -1, -9007199254740993), a)", "enumerate(reversed(range(0, 2**60, 9007199254740993)))"].map((e): Row =>
    [`n = 0\nfor i, v in ${e}: n += 1\nreturn n`, "np.zeros(1001), 0, 0", "any"]),
  ["for i in range(1): x[i] = a[i]\nreturn x", "bits(1001, [0x7f800001], 'f4'), np.zeros(1, dtype=np.float32), 0", "bits"],
  ["for i in range(1): x[::2] = 1.0\nreturn a[len(a)]", "np.zeros(1), bits(8192, [0x7f800001, 0xffc00042], 'f4'), 0", "bits"],
  ["for i in range(1): x[i] = 1.0\nreturn a[len(a)]", "np.zeros(1), bits(8192, [0x7f800001], 'f4'), 0", "bits"],
  ...["np.var(a)", "a.std()", "a.prod()"].map((e): Row => [`for i in range(1): v = ${e}\nreturn a[len(a)]`, "np.full(1002, 1e308), 0, 0", "any", "over='print'"]),
  ["for i in range(1): v = np.median(a)\nreturn v", "np.full(1002, 1e308), 0, 0", "any"],
  ["for i in range(1): v = np.median(a)\nreturn v", "np.array([-np.inf, np.inf]), 0, 0", "any"],
];
async function hostileTest() {
  await C.initParser();
  C.R.importModule("sys").path.push(C.libDir());
  const total = +(process.env.JIT_HOSTILE ?? 0) || (process.env.JIT_LONG ? 12000 : 600), was = [compiled, deopts, refused];
  batch(FOUND);
  const rows = hostile(total, +(process.env.JIT_SEED ?? 0x5eed));
  for (let i = 0; i < total; i += 100) batch(rows.slice(i, i + 100));
  if (process.env.JIT_WHY) for (const [why, n] of [...refusals].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(n, why);
  console.log(`hostile arguments: ${total} programs, ${compiled - was[0]} compiled, ${deopts - was[1]} deopts, ${refused - was[2]} refused`);
  assert.ok(compiled - was[0] > total * MOST, "many of the calls ran compiled");
}
const MOST = 0.1;
test("Python differential gate", async () => {
  await C.initParser();
  C.R.importModule("sys").path.push(C.libDir());
  const hits = compiled, undos = deopts, skips = refused;
  const source = readFileSync("numpy-tests/test_njit.py", "utf8");
  const corpus = moduleOf(source.slice(0, source.indexOf("def run(f, args)")) +
    "def same(f, *args): cases.append((f, args))\n" + source.slice(source.indexOf("np.random.seed(12345)")));
  for (const [f, args] of corpus.cases) compare(corpus, f, args, "corpus");
  console.log(`corpus ${corpus.cases.length}: compiled ${compiled - hits}, deopts ${deopts - undos}, fallbacks ${refused - skips}`);
  assert.equal(corpus.cases.length, 69);
  assert.equal(compiled - hits, 67);
  assert.equal(deopts - undos, 1);
  assert.equal(refused - skips, 1);
  const rows = edges();
  batch(rows);
  console.log(`edges ${rows.length}, cumulative deopts ${deopts}, fallbacks ${refused}`);
  const every = counts(), sofar = compiled;
  for (let i = 0; i < every.length; i += 500) batch(every.slice(i, i + 500));
  console.log(`argument counts ${every.length}: compiled ${compiled - sofar}`);
  const nested = moduleOf(`
@njit
def touch(a):
    for i in range(len(a)):
        a[i] += 1.0
    return np.random.randint(10)
@njit
def outer(a):
    v = touch(a)
    return a[len(a)] + v
@njit
def cover(a):
    a[1:] = 7.0
@njit
def covered(a):
    cover(a)
    return a[len(a)]
@njit
def scaled_in(a):
    a *= 2.0
    return a
@njit
def scaled_out(a):
    scaled_in(a)
    a[0] = 5.0
    scaled_in(a)
    return a[len(a)]
@njit
def identity(x):
    return x
@njit
def other_stream(a):
    a[0] += 1
    return np.random.random()
big = np.int64(2**53)
short = np.ones(1)
a = np.arange(65538.)
`);
  compare(nested, nested.outer, [nested.a], "undo");
  compare(nested, nested.other_stream, [nested.short], "undo");
  // a store that ends its function is undone when a caller rolls back
  compare(nested, nested.covered, [nested.a], "undo");
  compare(nested, nested.scaled_out, [nested.a], "undo");
  compare(nested, nested.identity, [nested.big], "undo");
  const nan = new Obj.FloatBox(NaN, 0x7ff8000000000042n);
  compare(nested, nested.identity, [nan], "undo");
  const scalar = Obj.callObj(nested.np.float64, [1.5]);
  scalar.$v = nan;
  compare(nested, nested.identity, [scalar], "undo");
  const changed = moduleOf(`
scale = 2.0
@njit
def scaled(a):
    a[0] += np.random.random()
    return scale * a[0]
a = np.ones(1)
`);
  compare(changed, changed.scaled, [changed.a]);
  changed.scale = 3;
  compare(changed, changed.scaled, [changed.a]);
  const reasons = new Set([...String(changed._njit.report()).matchAll(/undone .+ as ordinary Python: (.+)/g)].map(m => m[1]));
  assert.deepEqual([...reasons].sort(), [
    "NaN in a median",
    "a NaN in a reduction",
    "a NaN, or two zeros, in np.maximum or np.minimum",
    "a complex power",
    "a failed assertion",
    "a float NaN with a payload",
    "a float power out of range",
    "a mask of another shape",
    "a mean of integers whose sum is past 2**53",
    "a negative shift count",
    "a non-finite float power",
    "a reduction of an empty array",
    "a strided sum",
    "a sum that overflows, or of both infinities",
    "a variable without a value", "a warning",
    "an element that is not finite, or an integer past 2**53",
    "an int past 2**53",
    "an np.float64 NaN with a payload",
    "an np.float64 power that is NaN",
    "an np.float64 power the interpreter answers",
    "an np.int64 past 2**53",
    "an operation of no elements",
    "as many values as the mask selects",
    "empty or boolean median",
    "exception: IndexError",
    "exception: OverflowError",
    "exception: TypeError",
    "exception: ValueError",
    "exception: ZeroDivisionError",
    "expected MT19937",
    "float division by zero",
    "float floor division by zero",
    "float modulo by zero",
    "index out of range",
    "int past 2**53",
    "int too large for float",
    "int() of a non-finite float",
    "int64 sum past 2**53",
    "int64 value past 2**53",
    "integer division by zero",
    "integer modulo by zero",
    "mean of an empty array",
    "negative dimensions",
    "noncanonical boolean sum",
    "np.float64 division by zero",
    "np.float64 floor division by zero",
    "np.float64 modulo by zero",
    "np.float64 result not finite",
    "possible ufunc warning",
    "raise",
    "randint bounds",
    "shapes that do not broadcast",
    "sqrt of a negative number or NaN",
    "wide integer comparison",
    "zero median element",
    "zero range step",
    "zero to a negative power",
  ]);
  console.log(`rollback reasons reached and checked: ${reasons.size}`);
  const total = process.env.JIT_LONG ? 10000 : 300;
  const programs = generate(total), before = deopts, firstWide = wide, ran = compiled, skipped = refused;
  for (let i = 0; i < total; i += 100) batch(programs.slice(i, i + 100));
  console.log(`seed 0x1a51, ${total}/${total} identical, ${compiled - ran} compiled, ${refused - skipped} refused, ${wide - firstWide} used BigInt, ${deopts - before} deopts`);
});

test("Python arguments that ordinary programs seldom have", hostileTest);

test("helpers that return tuples: always compiled, and as an ordinary call", async () => {
  await C.initParser();
  C.R.importModule("sys").path.push(C.libDir());
  const total = process.env.JIT_LONG ? 6000 : 300;
  for (const mode of ["True", "False"]) {
    const was = [compiled, deopts, refused];
    for (let k = 0; k < total; k += 100) {
      const source = `_njit.always(${mode})\n` + helperPrograms(100, k);
      const m = moduleOf(source);
      for (const [f, args] of m.cases) for (let again = 0; again < 3; again++) {
        try { compare(m, f, args, "any"); }
        catch (e) { console.error(mode, args.map((x: any) => snapshot(x)), source.split("@njit\n").filter(x => new RegExp(`^def [pgf]${f.__name__.slice(1)}\\(`).test(x)).join("\n")); throw e; }
      }
    }
    const [ran, undone, not] = [compiled - was[0], deopts - was[1], refused - was[2]];
    console.log(`helpers with tuples, always(${mode}): ${total} functions, 3 calls each, ${ran} compiled, ${undone} deopts, ${not} interpreted`);
    if (mode === "True") assert.ok(ran > total * 1.5, "most of the calls ran compiled");
  }
  C.R.importModule("_njit").always(true);
});
