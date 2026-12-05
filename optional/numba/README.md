# @sagebrush/numba

Sagebrush's numba 0.x: numba's decorators as no-ops, so that a program written for numba runs unchanged as plain Python over Sagebrush's numpy. Sagebrush has no JIT compiler, so nothing is compiled and nothing runs in parallel; the results are the ones the Python code gives. The API followed is numba 0.68.1's (numba.readthedocs.io). `numba.__version__` and `importlib.metadata.version("numba")` give the package's own version, 0.1.0.

## The subset

- **`jit` and `njit`:** bare (`@njit`), with options (`@njit(parallel=True, cache=True, fastmath=True)`), with a signature (`@njit("f8(f8)")`, `@jit(float64(float64, int64))`, a list of them, or a tuple of argument types) and called directly (`njit(f)`). Each returns the function itself, as numba does with its JIT disabled (`NUMBA_DISABLE_JIT=1`), with numba's `.py_func` (the function again). The options are checked as numba 0.68.1 checks them: an unknown option is numba's `KeyError`, `nopython` and `forceobj` together its `ValueError`, `argtypes`/`restype` its `DeprecationError`, a non-function its `TypeError`; `njit(nopython=...)` and `njit(forceobj=...)` give numba's `RuntimeWarning`, `jit(nopython=False)` its `NumbaDeprecationWarning`. `jit_module(**options)` checks its options and leaves the module's functions as they are.
- **Loops:** `prange` is `range`; `pndindex(*shape)` gives the index tuples in C order.
- **`vectorize`:** bare or with signatures, the Python function applied elementwise with broadcasting (`np.vectorize`), a NumPy scalar for scalar arguments, the result's dtype that of the first signature's return type. `target="parallel"` runs the same way. The ufunc methods (`reduce`, `accumulate`, `outer`, `at`) aren't provided.
- **Types:** the scalar names of `numba.types.__all__` (`float64`, `int64`, `f8`, `i8`, `boolean`, `intp`, `void`, ...) and `unicode_type`, at the top level too; `float64[:]`, `float64[:, ::1]` are array types and `float64(float64, int64)` a signature, printed as numba prints them.
- **`config`** (`DISABLE_JIT` is 1, one thread), `get_num_threads()` (1), `set_num_threads(n)` (only 1), `get_thread_id()` (0), `objmode(...)` (a block that does nothing more), `literal_unroll` (its argument).
- **`numba.typed`:** `List` and `Dict` as Python's list and dict, with `List.empty_list(item_type)` and `Dict.empty(key_type, value_type)`; the item types aren't checked.
- **`numba.experimental.jitclass`:** the class itself; the spec is not checked.
- **`numba.core.errors`** (also `numba.errors` and the top level): numba's warning classes and the main error classes, with numba's bases, so that `warnings.simplefilter("ignore", NumbaDeprecationWarning)` works.
- **`numba.cuda`:** `is_available()` is False.

## Differences and refusals

- A signature neither checks nor converts arguments or results (numba would convert `3` to `3.0` for `"f8(f8)"`), except vectorize's result dtype.
- What can't be a no-op raises `NotImplementedError` naming it: `cfunc`, `guvectorize`, `stencil`, `target="cuda"` (or any target but the CPU), and every `numba.cuda` name but `is_available`. numba's other top-level names (`typeof`, `from_dtype`, `carray`, `farray`, `gdb`, `literally`, `threading_layer`, the parallel chunk size functions, `version_info`, `extending`) raise `NotImplementedError` too; a name numba doesn't have raises `AttributeError`, as there.
- A loop that relied on numba's speed runs at Python's speed: the work is the program's, unchanged.

## Tests

`tests/test_*.py` run under the built CLI with the package set (`node scripts/optional-packages.mjs test --pkgset ...`), each compared with its `.out`:

- `test_simulation.py`, a simulation program written for numba (an `@njit(parallel=True)` statistic with a branch on a boolean, a `prange` loop over `np.random.randint`-indexed samples, `np.median` and `np.mean`), seeded: its `.out` is CPython + NumPy's output for the same program with the decorators removed and `prange` as `range` (`cd tests && python3 -I oracle.py test_simulation.py | diff - test_simulation.out`).
- `test_api.py`, the API above and its refusals: Sagebrush's output (numba isn't installed for an oracle), checked by hand against numba 0.68.1's documentation and messages.

After changing a file under `py/`, run `python3 -I optional/numba/tests/gen-manifest.py optional/numba` to update `sagebrush.json`.
