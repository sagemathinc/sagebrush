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

// (a number array and a text one have no sum: NumPy 2.5.1's UFuncTypeError)
const NO_ADD = "ufunc 'add' did not contain a loop with signature matching types (dtype('float64'), dtype('<U2')) -> None";
test("string arrays refuse, in words, the operations they don't have", () => {
  const got = run([
    "import numpy as np",
    "u = np.array(['a', 'bc'])",
    "for k, f in enumerate([",
    "    lambda: u * 2, lambda: -u, lambda: u.sum(), lambda: np.mean(u), lambda: u.max(),",
    "    lambda: np.cumsum(u), lambda: np.zeros(2) + u,",
    "    lambda: np.ones(2, dtype='>U3'), lambda: np.arange(3, dtype='U3'), lambda: np.clip(u, None, None),",
    "    lambda: float(np.array('1.5')), lambda: np.cov(np.array(['1', '2'])), lambda: np.sinc(np.array(['1'])),",
    "    lambda: np.median(u), lambda: u.imag,",
    "    lambda: np.array([['a'], ['b']]) @ u, lambda: np.linspace(0, 1, 3, dtype='U3'),",
    "]):",
    "    try:",
    "        r = f(); print(k, 'no error', repr(r))",
    "    except (NotImplementedError, TypeError) as e:",
    "        print(k, e)",
  ].join("\n"));
  assert.equal(got.length, 17);
  for (const [k, line] of got.entries()) assert.equal(line, `${k} ${k === 6 ? NO_ADD : REFUSED}`, `call ${k}`);
});

test("string conjugation raises NumPy 2.5.1's TypeError", () => {
  const got = run([
    "import numpy as np",
    "u = np.array(['a', 'bc'])",
    "for f in (u.conj, u.conjugate):",
    "    try:",
    "        f()",
    "    except TypeError as e:",
    "        print(type(e).__name__, e)",
  ].join("\n"));
  assert.deepEqual(got, Array(2).fill("TypeError cannot conjugate non-numeric dtype"));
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
    "    except (NotImplementedError, TypeError) as e:",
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

// NumPy 2.5.1: an override sees the original inputs before string coercion. Without
// an override, a direct add writes only the loop width into a wider Unicode out.
test("Unicode operations respect ufunc overrides, output width and masked truth values", () => {
  const got = run([
    "import numpy as np",
    "class Override:",
    "    def __array_ufunc__(self, ufunc, method, *args, **kw):",
    "        return ufunc.__name__, method, args[0] is self, 'out' in kw",
    "u = np.array(['a', ''])",
    "o = Override()",
    "out = np.array(['123', '456'])",
    "print(o + u)",
    "print(u == o)",
    "print(np.add(u, o))",
    "print(np.add(u, o, out=out))",
    "print(out.tolist())",
    "print(np.add(u, '!', out=out).tolist())",
    "print(np.all(u, where=[True, False]), np.any(u, where=[False, True]))",
    "print(('!' + u).tolist(), (u == ['a', 'b']).tolist())",
  ].join("\n"));
  assert.deepEqual(got, [
    "('add', '__call__', True, False)",
    "('equal', '__call__', False, False)",
    "('add', '__call__', False, False)",
    "('add', '__call__', False, True)",
    "['123', '456']",
    "['a!3', '!\\x006']",
    "True False",
    "['!a', '!'] [True, False]",
  ]);
});

// NumPy 2.5.1. A dtype change keeps the source axis order, and only the
// sort path of isin and non-object concatenation promote numbers to text.
test("Unicode promotion across ordered casts, membership and protocol inputs", () => {
  const got = run([
    "import numpy as np",
    "a = np.arange(12).reshape(2, 2, 3).transpose(1, 2, 0)[:, ::-1]",
    "for x, dtype in ((a, 'U3'), (a.astype(object), float)):",
    "    b = np.asarray(x, dtype=dtype, order='A', copy=True)",
    "    print(b.strides, b.flags.owndata, b[0, :, 0].tolist())",
    "print(np.asarray(a, order='A', copy=True).strides)",
    "for n in (9, 10):",
    "    print(np.isin(['1'], np.arange(n), kind='sort', invert=True).tolist())",
    "calls = []",
    "class Row(list):",
    "    def __array__(self, dtype=None, copy=None):",
    "        calls.append(1)",
    "        return np.array([42], dtype=dtype)",
    "for tail in (([b'y'],), ([b'y'], [None])):",
    "    print(np.concatenate((Row(), ['x']) + tail).tolist(), len(calls))",
  ].join("\n"));
  assert.deepEqual(got, [
    "(36, 12, 72) True ['2', '1', '0']",
    "(24, 8, 48) True [2.0, 1.0, 0.0]",
    "(48, 16, 8)",
    "[True]",
    "[False]",
    "['42', 'x', 'y'] 1",
    "[42, 'x', b'y', None] 2",
  ]);
});

// NumPy 2.5.1 returns [b'42', b'a'] with dtype S21. Until byte strings
// are supported, refuse that result instead of silently returning objects.
test("concatenation distinguishes byte-string output from explicit object output", () => {
  const got = run([
    "import numpy as np",
    "try:",
    "    print(np.concatenate(([42], [b'a'])).tolist())",
    "except NotImplementedError as e:",
    "    print(type(e).__name__, e)",
    "print(np.concatenate(([42], [b'a']), dtype=object).tolist())",
  ].join("\n"));
  assert.deepEqual(got, [
    "NotImplementedError dtype 'S': bytes arrays are not supported by sagebrush's numpy yet",
    "[42, b'a']",
  ]);
});

// NumPy 2.5.1
test("ordered constructors preserve singleton and permuted strides across dtypes", () => {
  const got = run([
    "import numpy as np",
    "for dtype in ('U2', 'float32', object):",
    "    a = np.array([[1], [2], [3]], dtype=dtype, order='F')",
    "    b = np.array(a, ndmin=3, order='F')",
    "    print(a.strides, b.strides, b.flags.owndata)",
    "    x = np.arange(12).reshape(2, 2, 3).transpose(1, 2, 0)",
    "    y = np.asarray(x, dtype=dtype, order='A', copy=True)",
    "    print(np.array(y, ndmin=4, order='K').strides)",
    "v = np.arange(5)[::-1]",
    "print(np.array(v, copy=None, ndmin=3).strides, np.array([], ndmin=2).strides)",
  ].join("\n"));
  assert.deepEqual(got, [
    "(8, 24) (8, 8, 24) False",
    "(48, 24, 8, 48)",
    "(4, 12) (4, 4, 12) False",
    "(24, 12, 4, 24)",
    "(8, 24) (8, 8, 24) False",
    "(48, 24, 8, 48)",
    "(-40, -40, -8) (0, 0)",
  ]);
});

// NumPy 2.5.1
test("explicit order controls both direct Unicode output and numeric ufunc layout", () => {
  const got = run([
    "import numpy as np",
    "for o in ('C', 'F'):",
    "    s = np.array([['a', 'b'], ['c', 'd']], order='F')",
    "    out = np.array([['1234', 'abcd'], ['WXYZ', '0000']], order='F')",
    "    t = np.add(s, '!', order=o, out=out)",
    "    n = np.array([[1, 2], [3, 4]], order='F')",
    "    print(t is out, t.tolist(), np.add(n, 2, order=o).strides, (5 - n).strides, (n >= 2).strides)",
  ].join("\n"));
  assert.deepEqual(got, [
    "True [['a!', 'b!'], ['c!', 'd!']] (16, 8) (8, 16) (1, 2)",
    "True [['a!34', 'b!cd'], ['c!YZ', 'd!00']] (8, 16) (8, 16) (1, 2)",
  ]);
});
