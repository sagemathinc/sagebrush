import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// NumPy scalars had none of the ndarray methods (np.int64(10).sum() was an
// AttributeError, so a course helper's table.sum(axis=0).sum() failed, #4153):
// a 0-d array's, a 0-d result the scalar, as NumPy's. Compared with CPython's
// NumPy (test/numpy_scalar_methods_cases.py).
const TEST = __dirname + "/../../test/";
test("NumPy scalars' ndarray methods are NumPy's", () => {
  const name = "numpy_scalar_methods_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" }).split("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});

// (the TESTS review of #4210: the refusals pinned, each by its exact error. NumPy
// answers all of these (initial=, where=, out=, positional out, a complex
// dtype, keepdims=1, np.bool_'s round in float16, a complex prod, a value or
// handler call under errstate 'call'); Sagebrush refuses by name instead of
// answering differently. Under over='call' a silent inf would be wrong:
// NumPy calls the handler, or raises NameError with none registered)
const REFUSALS = `
import numpy as np
z = np.zeros(())
rows = [
    ("sum initial", lambda: np.int64(5).sum(initial=1)),
    ("sum where", lambda: np.int64(5).sum(where=False)),
    ("sum out", lambda: np.float64(5).sum(out=z)),
    ("sum positional out", lambda: np.int64(5).sum(None, None, z)),
    ("prod initial", lambda: np.int64(5).prod(initial=2)),
    ("max initial", lambda: np.int64(5).max(initial=7)),
    ("max where initial", lambda: np.int64(5).max(where=True, initial=1)),
    ("min out", lambda: np.int64(5).min(out=z)),
    ("mean where", lambda: np.float64(5).mean(where=True)),
    ("mean out", lambda: np.float64(5).mean(out=z)),
    ("std where", lambda: np.float64(5).std(where=True)),
    ("var out", lambda: np.float64(5).var(out=z)),
    ("round out", lambda: np.float64(2.5).round(out=z)),
    ("round positional out", lambda: np.float64(2.5).round(0, z)),
    ("all where", lambda: np.bool_(True).all(where=True)),
    ("any out", lambda: np.bool_(True).any(out=z)),
    ("argmax out", lambda: np.int64(3).argmax(out=z)),
    ("unknown keyword", lambda: np.int64(5).sum(bogus=1)),
    ("keepdims None", lambda: np.int64(5).sum(keepdims=None)),
    ("keepdims np.bool_", lambda: np.int64(5).sum(keepdims=np.bool_(True))),
    ("keepdims 1", lambda: np.int64(5).sum(keepdims=1)),
    ("complex dtype", lambda: np.float64(2).sum(dtype=np.complex128)),
    ("complex dtype positional", lambda: np.float32(2).mean(None, "complex64")),
    ("bool round", lambda: np.bool_(True).round()),
    ("complex128 prod", lambda: np.complex128(1 + 2j).prod()),
    ("complex64 prod", lambda: np.complex64(1 + 2j).prod()),
]
for label, f in rows:
    try:
        print(label, "->", repr(f()))
    except Exception as e:
        print(label, "-> %s: %s" % (type(e).__name__, e))
for mode in ["raise", "call"]:
    for label, f in [("sum f32 overflow", lambda: np.float64(1e300).sum(dtype=np.float32)),
                     ("ordinary sum", lambda: np.int64(10).sum()),
                     ("round", lambda: np.float64(2.5).round())]:
        try:
            with np.errstate(over=mode):
                print(mode, label, "->", repr(f()))
        except Exception as e:
            print(mode, label, "-> %s: %s" % (type(e).__name__, e))
`;
const NIE = (s: string) => "NotImplementedError: numpy: " + s;
const UNDER = (s: string) => NIE(s + " under np.errstate(...='raise') or 'call' is not supported yet");
const ABSENT = (t: string, m: string) => `AttributeError: '${t}' object has no attribute '${m}': numpy.${t}.${m} is not in Sagebrush yet (to find what is: sagebrush --search ${m} --mode python, or the search box)`;
test("NumPy scalars' methods refuse initial=, where=, out= and the rest by name", () => {
  const want = [
    ["sum initial", NIE("int64.sum() with initial= is not supported yet")],
    ["sum where", NIE("int64.sum() with where= is not supported yet")],
    ["sum out", NIE("float64.sum() with out= is not supported yet")],
    ["sum positional out", NIE("int64.sum() with these arguments is not supported yet")],
    ["prod initial", NIE("int64.prod() with initial= is not supported yet")],
    ["max initial", NIE("int64.max() with initial= is not supported yet")],
    ["max where initial", NIE("int64.max() with where=, initial= is not supported yet")],
    ["min out", NIE("int64.min() with out= is not supported yet")],
    ["mean where", NIE("float64.mean() with where= is not supported yet")],
    ["mean out", NIE("float64.mean() with out= is not supported yet")],
    ["std where", NIE("float64.std() with where= is not supported yet")],
    ["var out", NIE("float64.var() with out= is not supported yet")],
    ["round out", NIE("float64.round() with out= is not supported yet")],
    ["round positional out", NIE("float64.round() with these arguments is not supported yet")],
    ["all where", NIE("bool.all() with where= is not supported yet")],
    ["any out", NIE("bool.any() with out= is not supported yet")],
    ["argmax out", NIE("int64.argmax() with out= is not supported yet")],
    ["unknown keyword", NIE("int64.sum() with bogus= is not supported yet")],
    ["keepdims None", NIE("int64.sum(keepdims=) other than True or False is not supported yet")],
    ["keepdims np.bool_", NIE("int64.sum(keepdims=) other than True or False is not supported yet")],
    ["keepdims 1", NIE("int64.sum(keepdims=) other than True or False is not supported yet")],
    ["complex dtype", NIE("float64.sum() with a complex dtype is not supported yet")],
    ["complex dtype positional", NIE("float32.mean() with a complex dtype is not supported yet")],
    ["bool round", ABSENT("bool", "round")],
    ["complex128 prod", ABSENT("complex128", "prod")],
    ["complex64 prod", ABSENT("complex64", "prod")],
    ["raise sum f32 overflow", UNDER("float64.sum()")],
    ["raise ordinary sum", UNDER("int64.sum()")],
    ["raise round", UNDER("float64.round()")],
    ["call sum f32 overflow", UNDER("float64.sum()")],
    ["call ordinary sum", UNDER("int64.sum()")],
    ["call round", UNDER("float64.round()")],
  ].map(([label, err]) => `${label} -> ${err}`);
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", REFUSALS], { encoding: "utf8" }).trimEnd().split("\n");
  assert.deepEqual(got, want);
});
