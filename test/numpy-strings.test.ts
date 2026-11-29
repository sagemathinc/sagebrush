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
    "    lambda: np.add(u, 'x'), lambda: np.cumsum(u), lambda: np.zeros(2) + u,",
    "    lambda: np.ones(2, dtype='>U3'), lambda: np.arange(3, dtype='U3'), lambda: np.clip(u, None, None),",
    "    lambda: float(np.array('1.5')), lambda: np.cov(np.array(['1', '2'])), lambda: np.sinc(np.array(['1'])),",
    "    lambda: np.median(u), lambda: np.nextafter(u, 'b'), lambda: u.conj(), lambda: u.imag,",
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

test("a string dtype reaches no numeric operation: a typed array is never made of one", () => {
  const got = run([
    "import numpy as np",
    "d = np.dtype('U2')",
    "print(type(d) is type(np.dtype('f8')), isinstance(np.array(['a']), np.ndarray), type(np.array(['a'])) is np.ndarray)",
    "for f in [lambda: np.eye(2, dtype=d), lambda: np.frombuffer(b'abcd', dtype=d), lambda: np.array([1.5]).view() + np.zeros(1, d)]:",
    "    try:",
    "        f(); print('no error')",
    "    except NotImplementedError as e:",
    "        print('refused')",
  ].join("\n"));
  assert.deepEqual(got, ["True True True", "refused", "refused", "refused"]);
});

// A noncontiguous array's .flat is a read-only copy whose own item writes go through to the
// array, as NumPy's flatiter's; any other write to the copy raises instead of being lost
test("a write to a noncontiguous string array's flat writes the array; other writes to it raise", () => {
  const got = run([
    "import numpy as np",
    "a = np.array([['a', 'b'], ['c', 'd']])",
    "f = a.T.flat",
    "f[1] = 'z'; print(f[1], a.tolist())",
    "try:",
    "    f.fill('y'); print('wrote')",
    "except ValueError as e:",
    "    print('ValueError', e)",
    "print(a.tolist())",
  ].join("\n"));
  assert.deepEqual(got, ["z [['a', 'b'], ['z', 'd']]", "ValueError assignment destination is read-only", "[['a', 'b'], ['z', 'd']]"]);
});

// A known difference (NUMPY.md): with no S dtype yet, bytes data makes an object array, where NumPy's is
// '|S1', and an explicit S dtype is refused; pinned here so a change to it is deliberate
test("bytes data is an object array and an S dtype is refused (no S dtype yet)", () => {
  const got = run([
    "import numpy as np",
    "print(repr(np.array([b'a', b'bc'])))",
    "for f in [lambda: np.array([b'a'], dtype='S1'), lambda: np.dtype('S2')]:",
    "    try:",
    "        f(); print('no error')",
    "    except TypeError as e:",
    "        print('TypeError', e)",
  ].join("\n"));
  assert.deepEqual(got, ["array([b'a', b'bc'], dtype=object)", "TypeError data type 'S1' not understood", "TypeError data type 'S2' not understood"]);
});

// NumPy 2's StringDType and numpy.strings: refused in words naming them; np.strings's refusal is an
// AttributeError too, so hasattr(np, 'strings') is False for feature detection
test("StringDType and numpy.strings are refused by name", () => {
  const got = run([
    "import numpy as np",
    "for f in [lambda: np.dtype('T'), lambda: np.dtypes.StringDType(), lambda: np.strings.upper(['a']), lambda: __import__('numpy.strings')]:",
    "    try:",
    "        f(); print('no error')",
    "    except NotImplementedError as e:",
    "        print(str(e).split(' ')[0])",
    "print(hasattr(np, 'strings'), isinstance(getattr(np, 'strings', None), type(None)))",
  ].join("\n"));
  assert.deepEqual(got, ["StringDType", "StringDType", "numpy.strings", "numpy.strings", "False True"]);
});
