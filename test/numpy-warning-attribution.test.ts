import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// A warning issued in one of NumPy's C functions (a scalar's or an ndarray's method, a multiarray function, a cast)
// belongs to the Python code that called it, as CPython's PyErr_WarnEx with stacklevel 1: lib/numpy writes those
// functions in Python, and their frames (with the helpers they call) are not counted. Each row: the warnings recorded
// (category, filename, lineno), then the call under an "error" filter for module ^__main__$ and for ^numpy$.
// The reductions' and partial(singledispatch)'s rows are the other way: CPython attributes their warnings to
// numpy._core._methods and functools, Python code, so the caller's error filter must not match.
// lru_cache's wrapper is C in CPython (_functools._lru_cache_wrapper), so its rows go to the caller again.
// The rows were recorded with CPython 3.14.10 and NumPy 2.5.1 (python3 -c "$(cat test/numpy_warning_attribution_cases.py)").
const cli = join(__dirname, "../src/cli.js");
const code = readFileSync(join(__dirname, "../../test/numpy_warning_attribution_cases.py"), "utf8");
const CPYTHON = [
  "['round(float64)', [('DeprecationWarning', '<string>', 65)], '^__main__$ raised DeprecationWarning, 0 recorded', '^numpy$ returned np.float64(1.24), 1 recorded']",
  "['round(float32)', [('DeprecationWarning', '<string>', 66)], '^__main__$ raised DeprecationWarning, 0 recorded', '^numpy$ returned np.float32(1.5), 1 recorded']",
  "['round(int64)', [('DeprecationWarning', '<string>', 67)], '^__main__$ raised DeprecationWarning, 0 recorded', '^numpy$ returned np.int64(5), 1 recorded']",
  "['float64.__round__', [('DeprecationWarning', '<string>', 68)], '^__main__$ raised DeprecationWarning, 0 recorded', '^numpy$ returned np.float64(1.24), 1 recorded']",
  "['ndarray.round', [('DeprecationWarning', '<string>', 69)], '^__main__$ raised DeprecationWarning, 0 recorded', '^numpy$ returned array([1.24]), 1 recorded']",
  "['ndarray.item', [('DeprecationWarning', '<string>', 70)], '^__main__$ raised DeprecationWarning, 0 recorded', '^numpy$ returned 2, 1 recorded']",
  "['ndarray.reshape', [('DeprecationWarning', '<string>', 71)], '^__main__$ raised DeprecationWarning, 0 recorded', '^numpy$ returned (4,), 1 recorded']",
  "['zeros', [('DeprecationWarning', '<string>', 72)], '^__main__$ raised DeprecationWarning, 0 recorded', '^numpy$ returned (2,), 1 recorded']",
  "['float64(__float__)', [('DeprecationWarning', '<string>', 73)], '^__main__$ raised DeprecationWarning, 0 recorded', '^numpy$ returned np.float64(1.5), 1 recorded']",
  "['int64(__int__)', [('DeprecationWarning', '<string>', 74)], '^__main__$ raised DeprecationWarning, 0 recorded', '^numpy$ returned np.int64(3), 1 recorded']",
  "['__index__ warns', [('UserWarning', '<string>', 75)], '^__main__$ raised UserWarning, 0 recorded', '^numpy$ returned np.float64(1.24), 1 recorded']",
  "['cast', [('RuntimeWarning', '<string>', 76)], '^__main__$ raised RuntimeWarning, 0 recorded', '^numpy$ returned array([-9223372036854775808]), 1 recorded']",
  "['complex cast', [('ComplexWarning', '<string>', 77)], '^__main__$ raised ComplexWarning, 0 recorded', '^numpy$ returned array([0.]), 1 recorded']",
  "['legacy __array__', [('DeprecationWarning', '<string>', 78)], '^__main__$ raised DeprecationWarning, 0 recorded', '^numpy$ returned array([1.]), 1 recorded']",
  "['ufunc out cast', [('RuntimeWarning', '<string>', 79)], '^__main__$ raised RuntimeWarning, 0 recorded', '^numpy$ returned array([-9223372036854775808]), 1 recorded']",
  "['ufunc dtype cast', [('RuntimeWarning', '<string>', 80)], '^__main__$ raised RuntimeWarning, 0 recorded', '^numpy$ returned array([-9223372036854775808]), 1 recorded']",
  "['ufunc complex out', [('ComplexWarning', '<string>', 81)], '^__main__$ raised ComplexWarning, 0 recorded', '^numpy$ returned array([0.70710678]), 1 recorded']",
  "['float64.astype', [('RuntimeWarning', '<string>', 82)], '^__main__$ raised RuntimeWarning, 0 recorded', '^numpy$ returned np.int64(-9223372036854775808), 1 recorded']",
  "['ndarray.sum', ['ComplexWarning'], '^__main__$ returned np.float64(0.0), 1 recorded']",
  "['ndarray.prod', ['ComplexWarning'], '^__main__$ returned np.float64(0.0), 1 recorded']",
  "['ndarray.mean', ['ComplexWarning'], '^__main__$ returned np.float64(0.0), 1 recorded']",
  "['ndarray.var', ['ComplexWarning'], '^__main__$ returned np.float64(2.5), 1 recorded']",
  "['ndarray.std', ['ComplexWarning'], '^__main__$ returned np.float64(1.5811388300841898), 1 recorded']",
  "['ndarray.max', ['RuntimeWarning', 'RuntimeWarning'], '^__main__$ returned array(-9223372036854775808), 2 recorded']",
  "['ndarray.min', ['RuntimeWarning', 'RuntimeWarning'], '^__main__$ returned array(-9223372036854775808), 2 recorded']",
  "['partial(singledispatch)', ['UserWarning'], '^__main__$ returned 7, 1 recorded', '^functools$ raised UserWarning, 0 recorded']",
  "['lru_cache(0)', ['UserWarning'], '^__main__$ raised UserWarning, 0 recorded', '^functools$ returned 7, 1 recorded']",
  "['partial(lru_cache(0))', ['UserWarning'], '^__main__$ raised UserWarning, 0 recorded', '^functools$ returned 7, 1 recorded']",
  "['lru_cache(None)', ['UserWarning'], '^__main__$ raised UserWarning, 0 recorded', '^functools$ returned 7, 1 recorded']",
  "['partial(lru_cache(None))', ['UserWarning'], '^__main__$ raised UserWarning, 0 recorded', '^functools$ returned 7, 1 recorded']",
  "['lru_cache(128)', ['UserWarning'], '^__main__$ raised UserWarning, 0 recorded', '^functools$ returned 7, 1 recorded']",
  "['partial(lru_cache(128))', ['UserWarning'], '^__main__$ raised UserWarning, 0 recorded', '^functools$ returned 7, 1 recorded']",
];

test("numpy: warnings in NumPy's C functions are attributed to their caller, as CPython's", () => {
  const got = spawnSync(process.execPath, [cli, "-c", code], { encoding: "utf8", env: { ...process.env, PYTHONWARNINGS: "" } });
  assert.ifError(got.error);
  assert.equal(got.status, 0, got.stderr);
  assert.deepEqual(got.stdout.replace(/\r\n/g, "\n").split("\n"), [...CPYTHON, ""]);
});
