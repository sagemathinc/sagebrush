import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// np.interp of real values without a period goes to _numpy.interp_f64, which reads xp and fp in place (a call
// O(log n), not the O(n) of their lists): its values are pinned bit for bit against the Python loop it replaces (kept
// for complex fp and a period), on a grid with NaN, infinities, duplicate and unsorted knots, exact knots, slopes
// that overflow, left and right, int, bool, float32 and strided arrays, scalar and n-d x.
const CLI = __dirname + "/../src/cli.js";
const run = (code: string) => execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8" }).trim();

const REF = `
import bisect, random
import numpy as np

def ref(x, xp, fp, left=None, right=None):
    # (the Python loop np.interp had for every case before the kernel)
    xp_l = np.asarray(xp, dtype=float).tolist()
    fp_l = np.asarray(fp).tolist()
    xs = np.asarray(x, dtype=float)
    lo_v = fp_l[0] if left is None else left
    hi_v = fp_l[-1] if right is None else right
    res, n = [], len(xp_l)
    for v in xs.ravel().tolist():
        if v != v:
            res.append(float("nan"))
        elif v < xp_l[0]:
            res.append(lo_v)
        elif v > xp_l[-1]:
            res.append(hi_v)
        else:
            j = bisect.bisect_right(xp_l, v) - 1
            if j >= n - 1 or v == xp_l[j]:
                res.append(fp_l[j])
            else:
                res.append(np._interp_part(v, xp_l[j], xp_l[j + 1], fp_l[j], fp_l[j + 1]))
    return np.array(res, dtype=np.float64).reshape(xs.shape)
`;

test("np.interp: the native kernel's values are the Python loop's, bit for bit, on a grid", () => {
  const code = `${REF}
rng = random.Random(4823)
inf, nan = float("inf"), float("nan")
special = [0.0, -0.0, 1.0, 0.5, 1e308, -1e308, 1.7e308, -1.7e308, 5e-324, inf, -inf, nan]
def val():
    k = rng.random()
    return rng.choice(special) if k < 0.2 else float(rng.randint(-4, 4)) if k < 0.4 else rng.uniform(-10, 10)
bad = 0
cases = 0
for case in range(600):
    n = rng.choice([1, 2, 3, 5, 9, 30])
    m = rng.random()
    xp = sorted(float(rng.randint(-5, 5)) for _ in range(n)) if m < 0.4 else [val() for _ in range(n)]
    if 0.4 <= m < 0.7:
        xp = sorted(xp, key=lambda t: (t != t, t if t == t else 0))
    fp = [val() for _ in range(n)]
    xs = [rng.choice(xp) if rng.random() < 0.3 else val() for _ in range(rng.choice([1, 4, 12]))] + [nan, inf, -inf]
    kw = {}
    if rng.random() < 0.3:
        kw["left"] = rng.choice([-99.5, 7, True, nan, np.float32(0.1)])
    if rng.random() < 0.3:
        kw["right"] = rng.choice([99.25, -3, inf, np.int64(2)])
    k = rng.random()
    xpa, fpa = xp, fp
    if k < 0.15:
        fpa = np.array([t != 0 for t in fp])
    elif k < 0.3:
        xpa, fpa = np.array(xp, dtype=np.float32), np.array(fp, dtype=np.float32)
    elif k < 0.45:
        xpa, fpa = np.array(xp + xp)[::2], np.array(fp + fp)[::2]
    elif k < 0.55 and all(t == t and abs(t) < 1e9 for t in fp):
        fpa = np.array([int(t) for t in fp], dtype=np.int64)
    xv = np.array(xs).reshape(3, -1) if len(xs) == 15 else np.array(xs)
    got = [np.interp(xv, xpa, fpa, **kw)] + [np.interp(s, xpa, fpa, **kw) for s in xs]
    want = [ref(xv, xpa, fpa, **kw)] + [ref(s, xpa, fpa, **kw) for s in xs]
    for g, w in zip(got, want):
        cases += 1
        if type(g) is not type(w[()] if w.ndim == 0 else w) or np.asarray(g).shape != w.shape or np.asarray(g).tobytes() != w.tobytes():
            bad += 1
            if bad < 5:
                print("differs:", xpa, fpa, kw, g, w)
print(cases, bad)
`;
  const out = run(code).split("\n");
  assert.match(out[out.length - 1], /^\d+ 0$/, out.join("\n"));
});

test("np.interp: scalar and array results, the ends, exact knots and the cases left to the Python loop", () => {
  const code = `
import numpy as np
xp = np.arange(3000.0)
fp = xp * 0.5
for r in [np.interp(10.25, xp, fp), np.interp(-1, xp, fp), np.interp(5000, xp, fp, right=-7), np.interp(float("nan"), xp, fp)]:
    print(type(r).__name__, r)
print(repr(np.interp([[0.5, 2.0]], [0, 1, 1, 2], [0, 10, 20, 30])))
# (a slope that overflows: as the loop computes it)
print(np.interp(5e-301, [0, 1e-300], [1e308, -1e308]))
print(repr(np.interp(1.5, [1, 2], [1 + 2j, 3])), np.interp(0.5, [1, 2], [3, 4], period=3))
# (no knots, or fp shorter than xp: left to the loop, which raises)
for f in [lambda: np.interp(1.0, [], []), lambda: np.interp(2.5, [1, 2, 3], [3, 4])]:
    try:
        f()
        print("computed")
    except Exception:
        print("raises")
`;
  assert.equal(
    run(code),
    [
      "float64 5.125",
      "float64 0.0",
      "float64 -7.0",
      "float64 nan",
      "array([[ 5., 30.]])",
      "-inf",
      "np.complex128(2+1j) 3.25",
      "raises",
      "raises",
    ].join("\n"),
  );
});

test("what stays on the loop: a bool or integer fp, an xp of 2**31 values or more, a bool, wide or subclassed endpoint", () => {
  // (each as the loop gives it: a bool buffer's raw byte 2 read as True; 2**32 broadcast values the loop's lists refuse
  // with a MemoryError, promptly; np.bool_ and an int subclass that refuses ordering as endpoints, unused; an int64
  // endpoint beyond 2**53 refused as the loop refuses it)
  const code = `
import numpy as np
def show(f):
    try:
        r = np.asarray(f())
        print(r.dtype, r.tolist())
    except Exception as e:
        print(type(e).__name__)
class UnorderedInt(int):
    def __lt__(self, o):
        raise TypeError("UnorderedInt disallows ordering")
    __le__ = __gt__ = __ge__ = __lt__
show(lambda: np.interp([-1., 0., .5, 1., 2.], [0., 1.], np.frombuffer(b"\\x02\\x00", dtype=np.bool_)))
show(lambda: np.interp(0., np.broadcast_to(0., (2 ** 32,)), np.broadcast_to(4., (2 ** 32,))))
show(lambda: np.interp(.5, [0., 1.], [0., 1.], left=np.bool_(True), right=np.bool_(False)))
show(lambda: np.interp(.5, [0., 1.], [0., 1.], left=UnorderedInt(2)))
show(lambda: np.interp(-1, [0, 1], [0, 1], left=np.int64(2 ** 53 + 1)))
show(lambda: np.interp(-1, [0., 1.], [0., 1.], left=2 ** 60))
`;
  assert.equal(
    run(code),
    [
      "float64 [1.0, 1.0, 0.5, 0.0, 0.0]",
      "MemoryError",
      "float64 0.5",
      "float64 0.5",
      "NotImplementedError",
      "float64 1.152921504606847e+18",
    ].join("\n"),
  );
});

test("an endpoint of a NumPy type's subclass, or a wide NumPy int with float samples, stays on the loop", () => {
  // (only exact int, float and NumPy number types are the kernel's: a subclass's own __int__ or __float__ is never
  // called where the loop wouldn't call it; np.int64(2**53 + 1) with float samples is the loop's NotImplementedError)
  const code = `
import numpy as np
class Endpoint(np.int64):
    def __new__(cls, value):
        if issubclass(np.int64, int):
            return int.__new__(cls, value)
        return np.int64.__new__(cls, value)
    def __int__(self):
        raise TypeError("integer conversion disabled")
print(np.interp(0.5, [0., 1.], [0., 1.], left=Endpoint(2)), np.interp(0.5, [0., 1.], [0., 1.], right=Endpoint(2)))
try:
    np.interp(-1.0, [0., 1.], [0., 1.], left=np.int64(2 ** 53 + 1))
    print("computed")
except NotImplementedError:
    print("NotImplementedError")
`;
  assert.equal(run(code), ["0.5 0.5", "NotImplementedError"].join("\n"));
});

test("np.interp of one float in one runtime call: the type, bits and errors of the general path", () => {
  // (np.interp(x, xp, fp) with a Python float x and no left, right or period takes _numpy.interp_float; each answer is
  // compared with the reference loop (type and bits), and the calls it refuses (a list xp, an int xp, a complex or int
  // fp, lengths that differ, an empty xp, an int or float64 x) give the general path's answer or error)
  const out = run(`${REF}
import struct
hx = lambda v: struct.pack("<d", float(v)).hex()
nan, inf = float("nan"), float("inf")
pay = struct.unpack(">d", bytes.fromhex("fff8000000000042"))[0]
xp = np.array([-1.0, 0.0, 0.0, 2.0, 5.0])
fp = np.array([3.0, -0.0, 1e308, -1e308, pay])
bad = 0
for v in [-2.0, -1.0, -0.5, 0.0, -0.0, 1.0, 2.0, 3.5, 5.0, 9.0, nan, pay, inf, -inf, 5e-324]:
    for f in (fp, fp.astype(np.float32), fp[::-1].copy()):
        r = np.interp(v, xp, f)
        e = ref(v, xp, f)[()]
        # (a NaN as NaN: its payload passes through JS arrays, whose doubles V8 may canonicalize, here or in the loop)
        if type(r) is not np.float64 or (hx(r) != hx(e) and not (r != r and e != e)):
            bad += 1
            print("differs", v, f.dtype, r, e)
print(bad, type(np.interp(0.5, xp, fp)).__name__, hx(np.interp(1.0, [0.0, 2.0], [-inf, 4.0])))
for args in [(0.5, [0.0, 1.0], [1.0, 2.0]), (0.5, np.array([0, 1]), np.array([1.0, 2.0])),
             (0.5, xp, fp.astype(complex)), (0.5, xp, np.arange(5)), (0.5, xp, fp[:3]),
             (0.5, np.array([]), np.array([])), (1, xp, fp), (np.float64(0.5), xp, fp)]:
    try:
        r = np.interp(*args)
        print(type(r).__name__, r)
    except Exception as e:
        print(type(e).__name__, e)
`);
  assert.equal(out, [
    "0 float64 000000000000f0ff",
    "float64 1.5",
    "float64 1.5",
    "complex128 (-inf+0j)",
    "float64 2.25",
    "IndexError list index out of range",
    "IndexError list index out of range",
    "float64 -inf",
    "float64 -inf",
  ].join("\n"));
});

test("np.interp of one float takes _numpy.interp_float exactly where it may, and only there", () => {
  // (each call's runtime calls recorded: a float x without left, right or period on float64 xp and real-float fp
  // takes it and gets its value; a left, an int x, a list xp or a complex fp either do not call it or get None)
  const out = run(`
import numpy as np, _numpy
orig = _numpy.interp_float
seen = []
def spy(*a):
    r = orig(*a)
    seen.append(r is not None)
    return r
_numpy.interp_float = spy
xp = np.array([0.0, 1.0, 2.0]); fp = np.array([1.0, 2.0, 3.0])
for args, kw in [((0.25, xp, fp), {}), ((0.25, xp, fp.astype(np.float32)), {}), ((0.25, xp, fp), {"left": 0.0}),
                 ((1, xp, fp), {}), ((0.25, [0.0, 1.0], [1.0, 2.0]), {}), ((0.25, xp, fp.astype(complex)), {})]:
    seen.clear()
    r = np.interp(*args, **kw)
    print(type(r).__name__, r, seen)
`);
  assert.equal(out, [
    "float64 1.25 [True]",
    "float64 1.25 [True]",
    "float64 1.25 []",
    "float64 2.0 []",
    "float64 1.25 [False]",
    "complex128 (1.25+0j) [False]",
  ].join("\n"));
});
