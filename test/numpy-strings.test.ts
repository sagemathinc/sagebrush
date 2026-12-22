import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// String arrays (src/runtime/numpy.ts, StrArray): numpy-tests/test_strings.py checks what they do
// against NumPy itself, and numpy-tests/test_string_walk.py that every other ndarray member and
// numpy function is NumPy's or raises; here, that what isn't there yet is refused in words, the
// same words everywhere, never a wrong array.
const CLI = __dirname + "/../src/cli.js";
const run = (code: string) => execFileSync(process.execPath, [CLI, "-c", code], { encoding: "utf8" }).trim().split("\n");
const REFUSED = "this operation on string arrays is not supported by sagebrush's numpy yet (string arrays have creation, astype, shape and indexing, comparisons, sort, unique, where, isin and printing)";

test("string arrays refuse, in words, the operations they don't have", () => {
  const got = run([
    "import numpy as np",
    "u = np.array(['a', 'bc'])",
    "for k, f in enumerate([",
    "    lambda: u + u, lambda: u * 2, lambda: -u, lambda: u.sum(), lambda: np.mean(u), lambda: u.max(),",
    "    lambda: np.add(u, 'x'), lambda: np.cumsum(u), lambda: np.result_type(u), lambda: np.zeros(2) + u,",
    "    lambda: np.ones(2, dtype='>U3'), lambda: np.arange(3, dtype='U3'), lambda: np.clip(u, None, None),",
    "    lambda: float(np.array('1.5')), lambda: np.cov(np.array(['1', '2'])), lambda: np.sinc(np.array(['1'])),",
    "    lambda: np.median(u), lambda: u.conj(), lambda: u.imag,",
    "    lambda: np.array([['a'], ['b']]) @ u, lambda: u.tobytes(), lambda: np.linspace(0, 1, 3, dtype='U3'),",
    "]):",
    "    try:",
    "        r = f(); print(k, 'no error', repr(r))",
    "    except NotImplementedError as e:",
    "        print(k, e)",
  ].join("\n"));
  assert.equal(got.length, 22);
  for (const [k, line] of got.entries()) assert.equal(line, `${k} ${REFUSED}`, `call ${k}`);
});

// (np.nextafter refuses a string operand as NumPy 2.5.1 does, by its TypeError (B1410), not as an unsupported operation)
test("np.nextafter refuses a string array with NumPy's TypeError", () => {
  const got = run([
    "import numpy as np",
    "try:",
    "    np.nextafter(np.array(['a', 'bc']), 'b')",
    "except TypeError as e:",
    "    print(type(e).__name__, e)",
  ].join("\n"));
  assert.deepEqual(got, ["TypeError ufunc 'nextafter' not supported for the input types, and the inputs could not be safely coerced to any supported types according to the casting rule ''safe''"]);
});

test("a string dtype reaches no numeric operation: a typed array is never made of one", () => {
  const got = run([
    "import numpy as np",
    "d = np.dtype('U2')",
    // (each dtype has its own class, as NumPy 2's: numpy.dtypes.StrDType, a subclass of np.dtype)
    "print(isinstance(d, np.dtype) and type(d) is not type(np.dtype('f8')), isinstance(np.array(['a']), np.ndarray), type(np.array(['a'])) is np.ndarray)",
    "for f in [lambda: np.eye(2, dtype=d), lambda: np.frombuffer(b'abcd', dtype=d), lambda: np.array([1.5]).view() + np.zeros(1, d)]:",
    "    try:",
    "        f(); print('no error')",
    "    except NotImplementedError as e:",
    "        print('refused')",
  ].join("\n"));
  assert.deepEqual(got, ["True True True", "refused", "refused", "refused"]);
});

// Each dtype's class lives in numpy.dtypes (lib/numpy/dtypes.py), so pickle finds it by its __module__; the
// expected lines are NumPy 2.5.1's (python3 -I)
test("a dtype's class pickles by reference, from numpy.dtypes, as NumPy's", () => {
  const got = run([
    "import pickle, numpy as np, numpy.dtypes",
    "ds = ['f8', 'f4', 'i8', 'i4', 'i2', 'i1', 'u8', 'u4', 'u2', 'u1', '?', 'c16', 'c8', 'O', 'U3']",
    "print(all(pickle.loads(pickle.dumps(type(np.dtype(c)))) is type(np.dtype(c)) for c in ds))",
    "print(' '.join(type(np.dtype(c)).__name__ for c in ds))",
    "print(numpy.dtypes.Float64DType is type(np.dtype('f8')), numpy.dtypes.StrDType is type(np.dtype('U1')), issubclass(numpy.dtypes.StrDType, np.dtype))",
  ].join("\n"));
  assert.deepEqual(got, [
    "True",
    "Float64DType Float32DType Int64DType Int32DType Int16DType Int8DType UInt64DType UInt32DType UInt16DType UInt8DType BoolDType Complex128DType Complex64DType ObjectDType StrDType",
    "True True True",
  ]);
});

// numpy.dtypes is an attribute of numpy after only `import numpy`, as NumPy 2.5.1's (python3 -I): a fresh process
test("np.dtypes is reachable after only `import numpy as np`", () => {
  const got = run("import numpy as np\nprint(np.dtypes.Float64DType is type(np.dtype('f8')))");
  assert.deepEqual(got, ["True"]);
});

// A write to a noncontiguous array's .flat reaches the array, in C order, as NumPy's flatiter writes it (#14643;
// the test review's U30)
test("a write to a noncontiguous string array's flat writes the array's element in C order", () => {
  const got = run([
    "import numpy as np",
    "a = np.array([['a', 'b'], ['c', 'd']])",
    "try:",
    "    a.T.flat[1] = 'z'; print('wrote')",
    "except ValueError as e:",
    "    print('ValueError', e)",
    "print(a.tolist())",
  ].join("\n"));
  assert.deepEqual(got, ["wrote", "[['a', 'b'], ['z', 'd']]"]);
});

test("flat reads and writes follow the transposed string array", () => {
  const got = run([
    "import numpy as np",
    "a = np.array([['a', 'b'], ['c', 'd']])",
    "f = a.T.flat",
    "a[1, 0] = 'x'",
    "print(f[1])",
    "f[1] = 'z'",
    "print(f[1], a.tolist())",
  ].join("\n"));
  assert.deepEqual(got, ["x", "z [['a', 'b'], ['z', 'd']]"]);
});
