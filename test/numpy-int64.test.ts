import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// numpy int64 and uint64 arithmetic: overflow wrapped as NumPy's where the
// result is exactly representable in Sagebrush's int64 arrays (doubles),
// compared with CPython's NumPy (test/numpy_int64_cases.py); every value
// they cannot hold exactly refused, never rounded.
const TEST = __dirname + "/../../test/";
test("numpy int64 arithmetic wraps as NumPy's, exactly", () => {
  const name = "numpy_int64_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${name} line ${i + 1}`);
});

test("wide NumPy integer scalar operators and ufuncs match NumPy 2.5.1", () => {
  const name = "numpy_wide_scalar_cases";
  const want = readFileSync(TEST + name + ".out", "utf8").trimEnd().split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name + ".py"], { encoding: "utf8" }).trimEnd().split("\n");
  assert.equal(got.length, want.length);
  for (let i = 0; i < want.length; i++) assert.equal(got[i], want[i], `wide scalar row ${i + 1}`);
});

test("sums in dtypes of 32 bits or fewer wrap at each step, as NumPy 2.5.1's", () => {
  const name = "numpy_narrow_sums_cases";
  const want = readFileSync(TEST + name + ".out", "utf8").trimEnd().split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name + ".py"], { encoding: "utf8" }).trimEnd().split("\n");
  assert.equal(got.length, want.length);
  for (let i = 0; i < want.length; i++) assert.equal(got[i], want[i], `narrow sum row ${i + 1}`);
});

test("sums of products in dtypes of 32 bits or fewer wrap where the total passes 2**53, as NumPy 2.5.1's", () => {
  const name = "numpy_narrow_products_cases";
  const want = readFileSync(TEST + name + ".out", "utf8").trimEnd().split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name + ".py"], { encoding: "utf8" }).trimEnd().split("\n");
  assert.equal(got.length, want.length);
  for (let i = 0; i < want.length; i++) assert.equal(got[i], want[i], `narrow product row ${i + 1}`);
});

test("a total of int64 or uint64 values that is one number is exact in 64 bits, as NumPy 2.5.1's", () => {
  const name = "numpy_int64_totals_cases";
  const want = readFileSync(TEST + name + ".out", "utf8").trimEnd().split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name + ".py"], { encoding: "utf8" }).trimEnd().split("\n");
  assert.equal(got.length, want.length);
  for (let i = 0; i < want.length; i++) assert.equal(got[i], want[i], `total row ${i + 1}`);
});

// (against Python's integers: what an array of doubles can't hold is refused, never rounded)
test("numbers out of int64 and uint64 arrays past 2**53 are right or refused", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + "numpy_int64_right_or_refused.py"], { encoding: "utf8" }).trimEnd().split("\n");
  assert.equal(out[0], "wrong 0", out[0]);
  assert.ok(Number(out[1].split(" ")[1]) >= 168, out[1]);
});

// (the correctness review CORR-76A-1/2: the protocols a Python object is converted
// through, counted, and the float64 products' order)
test("a Python object into int64 or uint64 converts through NumPy's protocol, once", () => {
  const name = "numpy_int64_protocol_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${name} line ${i + 1}`);
});

// (the correctness review CORR-3D5-1: float64 and complex128 products in NumPy's
// reduction order over transposed, reversed and Fortran layouts, axes
// and initial=, her 384-case grids)
// (CORR-948-1: broadcast axes' zero strides, and her 648-case probe of
// broadcasts, reversals, steps, transposes, axis tuples and initial=)
for (const name of ["numpy_prod_order_cases.py", "numpy_prod3d64_cases.py", "numpy_prod3d128_cases.py", "numpy_prod_broadcast_cases.py", "numpy_prod_stride_cases.py"]) {
  test(`numpy prod in NumPy's order: ${name}`, () => {
    const want = execFileSync("python3", [TEST + name], { encoding: "utf8" });
    const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
    const w = want.split("\n"), g = got.split("\n");
    for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${name} line ${i + 1}`);
  });
}

// (each repro from the int64 report, and the paths that produce int64
// values: creation, arithmetic, reductions, matmul, astype, and scalar floor division that uses the array kernel)
test("an int64 or uint64 value Sagebrush cannot hold exactly is refused, never rounded", () => {
  const cases = [
    "np.array([2**53 + 1])", "np.array([3]) ** 50", "np.array([3]) ** 40", "np.array([1]) + 2**60", "np.array([1]) + (2**60 + 1)",
    "np.prod(np.array([[3**20, 3**20, 3]]), axis=1)", "np.cumprod(np.array([3**20, 3**20, 3]))",
    "np.array([-1]).astype(np.uint64)", "np.array([3], np.uint64) - np.array([5], np.uint64)",
    "np.square(np.array([2**31 + 1]))", "np.array([1]) & (2**60 + 1)", "np.array([2**62 + 1])",
    "np.sum(np.array([[2**62, 2**62, 1]]), axis=1)", "~np.array([2**62])", "np.array([2**62]) // np.array([3])",
    "np.array([2**53], np.uint64) + np.array([1], np.uint64)", "(lambda a: a.__setitem__(0, 2**53 + 1))(np.zeros(3, dtype=np.int64))",
    "(lambda a: a.__setitem__(slice(None), 2**53 + 1))(np.zeros(3, dtype=np.int64))", "np.full(2, 2**53 + 1)", "np.full(2, 2**53 + 1, dtype=np.int64)",
    "np.arange(2**53, 2**53 + 4)", "np.array([0]) + np.int64(2**53 + 1)",
    "np.array([np.int64(2**53 + 1)])", "np.maximum(np.array([0], np.uint64), 2**63 - 1)",
    "-np.array([1], np.uint64)", "np.array([type('B', (), {'__int__': lambda s: 2**53 + 1, '__index__': lambda s: 7})()], dtype=np.int64)", "np.array([type('I', (), {'__int__': lambda s: 2**53 + 1, '__float__': lambda s: 2.0**53})()], dtype=np.int64)",
  ];
  const src = "import numpy as np\n" + cases.map((c) => `try:\n    print(repr(${c}))\nexcept NotImplementedError as e:\n    print(type(e).__name__, e)`).join("\n");
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" }).trimEnd().split("\n");
  assert.equal(out.length, cases.length);
  out.forEach((l, i) => assert.match(l, /^NotImplementedError u?int64 values beyond 2\*\*53 are not supported yet$/, cases[i]));
});

test("comparisons with a wide integer are exact (Python's integers give the expected values)", () => {
  const src = `import numpy as np, operator as op
for a in (2**53, 2**53 + 2, -2**53, 2**62):
    for b in (2**53 + 1, 2**53, 2**62 + 1, -2**53 - 1):
        for f in (op.eq, op.ne, op.lt, op.le, op.gt, op.ge):
            for g in (int, np.int64):
                assert (f(np.array([a]), g(b)).tolist(), f(g(b), np.array([a])).tolist()) == ([f(a, b)], [f(b, a)]), (a, b, f, g)
print("ok")`;
  assert.equal(execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" }), "ok\n");
});

test("wide scalar arithmetic bypasses double-backed array storage", () => {
  const src = [
    "import numpy as np",
    "print(repr(np.int64(2**53) + np.int64(1)))",
    "print(repr(np.add(np.int64(2**53), np.int64(1))))",
    "print(repr(np.int64(2**53 + 1) + 1))",
    "print(repr(np.sum(np.array([2**53]), initial=1)))",
  ].join("\n");
  assert.equal(execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" }),
    "np.int64(9007199254740993)\nnp.int64(9007199254740993)\nnp.int64(9007199254740994)\nnp.int64(9007199254740993)\n");
});

// (#2283: a float out of int64's or uint64's range, NaN or infinite converts as NumPy's x86-64 cast does, to values
// Sagebrush's 64-bit stores hold exactly: INT64_MIN for int64; 2**63, or 0 at 2**64 and past, for uint64; with the
// cast's warning; compared with the runner's NumPy, which must be an x86-64 build: other machines' casts differ)
test("a float out of int64's or uint64's range converts to NumPy's value, which these stores hold exactly", () => {
  const src = `import numpy as np, warnings
for v in (1e20, -1e20, float("nan"), float("inf"), -float("inf"), 2.0**63, 2.0**64, -2.0**63, -3e18, 1.8e19):
    for d in (np.int64, np.uint64):
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            r = np.array([v]).astype(d)
        print(v, d.__name__, r.tolist(), [str(m.message) for m in w])`;
  const want = execFileSync("python3", ["-c", src], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" });
  assert.equal(got, want);
});

// (the correctness review CORR-1B4-2: a float32 product over several axes of a view whose
// order NumPy's iterator chooses (reordered axes, flipped strides) is
// refused, never a product in another order)
test("a float32 product NumPy orders by its iterator is refused", () => {
  const src = `import numpy as np
c = np.array([1e-30, 1e30, 1e30, 1e-30, 1, 1e-30, 1e30, 1, 1e-30, 1e30, 1, 1], np.float32).reshape(2, 3, 2)
for f in (lambda: np.prod(c[::-1]), lambda: np.prod(c[::-1], axis=(0, 1)), lambda: np.prod(c[:, ::-1], keepdims=True), lambda: np.prod(c[:, ::-1], initial=1e30), lambda: np.prod(c.T), lambda: np.prod(c, axis=(0, 2)), lambda: np.prod(np.asfortranarray(c))):
    try:
        print(f())
    except NotImplementedError as e:
        print(type(e).__name__, "several axes" in str(e))`;
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" }).trimEnd().split("\n");
  assert.deepEqual(out, Array(7).fill("NotImplementedError True"));
});

// A list operand where= computes in no lane takes the array path: its cast still raises under errstate(invalid='raise')
// and warns once under 'warn', as NumPy's and master's (whose message names the add, master's the cast), never silent
// (the scalar-only quiet path of #3281 had caught lists too)
test("a masked-out list operand still casts under the error modes in force", () => {
  const src = `import numpy as np, warnings
f = lambda: np.add([float('nan')], [1.], dtype=np.int32, casting='unsafe', where=[False, False], out=np.array([7, 7]))
with np.errstate(invalid='raise'):
    try:
        f(); print('silent')
    except FloatingPointError:
        print('raised')
with warnings.catch_warnings(record=True) as w, np.errstate(invalid='warn'):
    warnings.simplefilter('always')
    print(f().tolist(), [type(x.message).__name__ for x in w])`;
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" }).trimEnd().split("\n");
  assert.deepEqual(out, ["raised", "[7, 7] ['RuntimeWarning']"]);
});
