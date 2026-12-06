import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// (fromPy's fast path, flatFromPy: a list or tuple of exact Python floats
// into float64, or of exact Python ints a double holds into int64, with no
// dtype or one naming that dtype. Every array it makes is compared here with
// the general path's for the same data, which a list subclass takes (it is
// no list exactly): dtype, shape, strides, flags and bytes. The inputs it
// leaves to the general path (bools, subclasses, NumPy scalars, ints past
// int64 or a double, ints and floats mixed, nested, empty) are pinned with
// what that path gave before the fast path was added)
const run = (src: string): string[] =>
  execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" }).trimEnd().split("\n");

test("np.array, asarray and asanyarray of a flat list of exact floats or ints: the general path's array, bit for bit", () => {
  const out = run(`import numpy as np, struct, random
class Sub(list): pass
def desc(a):
    f = a.flags
    return (str(a.dtype), a.shape, a.strides, f.writeable, f.c_contiguous, f.f_contiguous, f.owndata, a.tobytes().hex())
def conv(fn, data, dt):
    return getattr(np, fn)(data) if dt == "-" else getattr(np, fn)(data, dtype=dt)
R = random.Random(7)
bits = lambda u: struct.unpack("<d", struct.pack("<Q", u))[0]
floats = [0.5, -0.0, 0.0, 1.0, -2.0, 2.0 ** 53, 2.0 ** 63, 1e308, 5e-324, -5e-324, bits(0x000fffffffffffff), float("inf"),
          float("-inf"), float("nan"), -float("nan"), bits(0x7ff8000000000001), bits(0xfff0000000000abc), 0.1, 1 / 3]
ints = [0, 1, -1, 7, 2 ** 31, -2 ** 31 - 1, 2 ** 53 - 1, -(2 ** 53 - 1), 10 ** 15, -10 ** 15]
lists = [[v] for v in floats + ints] + [floats, ints, floats[::-1], ints[::-1]]
lists += [[R.uniform(-1e6, 1e6) for _ in range(R.randrange(1, 50))] for _ in range(40)]
lists += [[R.randrange(-2 ** 53 + 1, 2 ** 53) for _ in range(R.randrange(1, 50))] for _ in range(40)]
n = bad = 0
for data in lists:
    dts = ["-", None, float, "float64", "f8", np.float64, np.dtype("float64")] if type(data[0]) is float else \\
          ["-", None, int, "int64", "i8", np.int64, np.dtype("int64")]
    for dt in dts:
        for fn in ("array", "asarray", "asanyarray"):
            want = desc(conv(fn, Sub(data), dt))
            for got in (conv(fn, data, dt), conv(fn, tuple(data), dt)):
                n += 1
                if desc(got) != want:
                    bad += 1
                    print("differs:", fn, dt, data[:3], desc(got)[:7], want[:7])
a = np.array(floats)
a[0] = 9.0
print(n, bad, floats[0], type(np.array(ints)[0]).__name__)`);
  assert.deepEqual(out, ["4746 0 0.5 int64"]);
});

test("np.array of lists the fast path leaves to the general path: as before", () => {
  const cases: [string, string][] = [
    ["[1.5, True]", "float64 (2,) [1.5, 1.0] 000000000000f83f000000000000f03f"],
    ["[True, 2.5], dtype=float", "float64 (2,) [1.0, 2.5] 000000000000f03f0000000000000440"],
    ["[1, True]", "int64 (2,) [1, 1] 01000000000000000100000000000000"],
    ["[True, False]", "bool (2,) [True, False] 0100"],
    ["[True, False], dtype=float", "float64 (2,) [1.0, 0.0] 000000000000f03f0000000000000000"],
    ["[F(1.5), 2.5]", "float64 (2,) [1.5, 2.5] 000000000000f83f0000000000000440"],
    ["[2.5, F(1.5)], dtype=float", "float64 (2,) [2.5, 1.5] 0000000000000440000000000000f83f"],
    ["[I(3), 4]", "int64 (2,) [3, 4] 03000000000000000400000000000000"],
    ["[4, I(3)], dtype=np.int64", "int64 (2,) [4, 3] 04000000000000000300000000000000"],
    ["[np.float64(1.5), 2.5]", "float64 (2,) [1.5, 2.5] 000000000000f83f0000000000000440"],
    ["[2.5, np.int64(3)]", "float64 (2,) [2.5, 3.0] 00000000000004400000000000000840"],
    ["[1, 2**63]", "float64 (2,) [1.0, 9.223372036854776e+18] 000000000000f03f000000000000e043"],
    ["[1, 2**63], dtype=np.int64", "OverflowError: Python int too large to convert to C long"],
    ["[1, 2**64]", "object (2,) [1, 18446744073709551616] "],
    ["[1, -2**63 - 1]", "object (2,) [1, -9223372036854775809] "],
    ["[1, -2**63 - 1], dtype=float", "float64 (2,) [1.0, -9.223372036854776e+18] 000000000000f03f000000000000e0c3"],
    ["[1, 2**70], dtype=np.int64", "OverflowError: Python int too large to convert to C long"],
    ["[1, 2**53 + 1]", "NotImplementedError: int64 values beyond 2**53 are not supported yet"],
    ["[1, 2**53 + 1], dtype=float", "float64 (2,) [1.0, 9007199254740992.0] 000000000000f03f0000000000004043"],
    ["[1, 2.5]", "float64 (2,) [1.0, 2.5] 000000000000f03f0000000000000440"],
    ["[2.5, 1]", "float64 (2,) [2.5, 1.0] 0000000000000440000000000000f03f"],
    ["[2.5, 1], dtype=np.int64", "int64 (2,) [2, 1] 02000000000000000100000000000000"],
    ["(0.5, 2)", "float64 (2,) [0.5, 2.0] 000000000000e03f0000000000000040"],
    ["[2**53 + 1, 0.5]", "float64 (2,) [9007199254740992.0, 0.5] 0000000000004043000000000000e03f"],
    ["[1.5, 2.5], dtype=np.int64", "int64 (2,) [1, 2] 01000000000000000200000000000000"],
    ["[1, 2], dtype=float", "float64 (2,) [1.0, 2.0] 000000000000f03f0000000000000040"],
    ["[1.5, 2.5], dtype=np.float32", "float32 (2,) [1.5, 2.5] 0000c03f00002040"],
    ["[1.5, 2.5], dtype=object", "object (2,) [1.5, 2.5] "],
    ["[]", "float64 (0,) [] "],
    ["[], dtype=np.int64", "int64 (0,) [] "],
    ["[[1.5, 2.5]]", "float64 (1, 2) [[1.5, 2.5]] 000000000000f83f0000000000000440"],
    ["[1.5, [2.5]]", "ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part."],
  ];
  const out = run(`import numpy as np
class F(float): pass
class I(int): pass
class Sub(list): pass
def show(f):
    try:
        a = f()
        return f"{a.dtype} {a.shape} {a.tolist()!r} {a.tobytes().hex() if a.dtype != object else ''}"
    except Exception as e:
        return f"{type(e).__name__}: {e}"
for src in ${JSON.stringify(cases.map((c) => c[0]))}:
    data, _, kw = src.partition("]," if src.startswith("[") else "),")
    data = data + ("]" if src.startswith("[") else ")") if kw else src
    a, b = show(lambda: eval(f"np.array({src})")), show(lambda: eval(f"np.array(Sub({data}){',' + kw if kw else ''})"))
    print(a if a == b or "inhomogeneous" in a else f"{a} | {b}")`);
  assert.deepEqual(out, cases.map((c) => c[1]));
});
